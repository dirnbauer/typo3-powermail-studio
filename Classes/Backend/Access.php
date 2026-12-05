<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Backend;

use TYPO3\CMS\Backend\Utility\BackendUtility;
use TYPO3\CMS\Core\Authentication\BackendUserAuthentication;
use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Type\Bitmask\Permission;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * What the current backend user may do with forms, and who holds a form's record lock.
 *
 * The checks are the list module's: write access to the tables, and the page permission on the
 * page the records live on. DataHandler checks again when it writes.
 */
class Access
{
    private const array FORM_TABLES = [FormRepository::FORM, FormRepository::PAGE, FormRepository::FIELD];
    private const array RULE_TABLES = [FormRepository::CONTAINER, FormRepository::CONDITION, FormRepository::RULE];

    public function __construct(
        private readonly ConnectionPool $connectionPool,
        private readonly FormRepository $forms,
    ) {}

    public function user(): ?BackendUserAuthentication
    {
        $user = $GLOBALS['BE_USER'] ?? null;

        return $user instanceof BackendUserAuthentication && is_array($user->user) ? $user : null;
    }

    public function isLive(): bool
    {
        $user = $this->user();

        return $user === null || $user->workspace === 0;
    }

    public function isAdmin(): bool
    {
        return $this->user()?->isAdmin() ?? false;
    }

    /** Write the form tables, and change content on the page they live on. */
    public function canWriteIn(int $pid): bool
    {
        $user = $this->user();
        if ($user === null || $pid <= 0) {
            return false;
        }
        foreach (self::FORM_TABLES as $table) {
            if (!$user->check('tables_modify', $table)) {
                return false;
            }
        }
        $page = BackendUtility::getRecord('pages', $pid);

        return is_array($page) && $user->doesUserHaveAccess($page, Permission::CONTENT_EDIT);
    }

    /**
     * @param array<string, mixed> $form
     */
    public function canEdit(array $form): bool
    {
        return $this->canWriteIn(Cast::int($form['pid'] ?? 0));
    }

    /**
     * @param array<string, mixed> $form
     */
    public function canDelete(array $form): bool
    {
        return $this->canEdit($form);
    }

    /**
     * May the user read the form at all (show it in the overview, load it)?
     *
     * @param array<string, mixed> $form
     */
    public function canRead(array $form): bool
    {
        $user = $this->user();
        if ($user === null || !$user->check('tables_select', FormRepository::FORM)) {
            return false;
        }
        $page = BackendUtility::getRecord('pages', Cast::int($form['pid'] ?? 0));

        return is_array($page) && $user->doesUserHaveAccess($page, Permission::PAGE_SHOW);
    }

    /**
     * Whether the user may open this page of the site (page module, view): in a web mount, and
     * allowed to show it.
     *
     * @param array<string, mixed> $page a pages row of the default language
     */
    public function canShowPage(array $page): bool
    {
        $user = $this->user();
        if ($user === null) {
            return false;
        }
        if ($user->isAdmin()) {
            return true;
        }

        return $user->isInWebMount(Cast::int($page['uid'] ?? 0)) !== null && $user->doesUserHaveAccess($page, Permission::PAGE_SHOW);
    }

    public function canEditRules(): bool
    {
        $user = $this->user();
        if ($user === null || !$this->forms->conditionsAvailable()) {
            return false;
        }
        foreach (self::RULE_TABLES as $table) {
            if (!$user->check('tables_modify', $table)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Someone else's lock on the form record (FormEngine's record locking), or null.
     *
     * @return array{user: string}|null
     */
    public function lockedBy(int $formUid): ?array
    {
        $user = $this->user();
        if ($user === null) {
            return null;
        }
        $query = $this->connectionPool->getQueryBuilderForTable('sys_lockedrecords');
        $row = $query->select('l.userid', 'l.username', 'u.realName', 'u.username AS login')
            ->from('sys_lockedrecords', 'l')
            ->leftJoin('l', 'be_users', 'u', $query->expr()->eq('u.uid', $query->quoteIdentifier('l.userid')))
            ->where(
                $query->expr()->eq('l.record_table', $query->createNamedParameter(FormRepository::FORM)),
                $query->expr()->eq('l.record_uid', $query->createNamedParameter($formUid, Connection::PARAM_INT)),
                $query->expr()->neq('l.userid', $query->createNamedParameter(Cast::int($user->user['uid'] ?? 0), Connection::PARAM_INT)),
                $query->expr()->gt('l.tstamp', $query->createNamedParameter(time() - 2 * 3600, Connection::PARAM_INT)),
            )
            ->setMaxResults(1)
            ->executeQuery()->fetchAssociative();
        if (!is_array($row)) {
            return null;
        }
        $name = trim(Cast::string($row['realName'] ?? ''));
        if ($name === '') {
            $name = Cast::string($row['login'] ?? $row['username'] ?? '');
        }

        return ['user' => $name === '' ? '?' : $name];
    }

    /** Lock the form record for the current user, as FormEngine does when a record is opened. */
    public function lock(int $formUid, int $pid): void
    {
        $user = $this->user();
        if ($user === null || $formUid <= 0) {
            return;
        }
        $userId = Cast::int($user->user['uid'] ?? 0);
        $connection = $this->connectionPool->getConnectionForTable('sys_lockedrecords');
        // One lock per user and record, refreshed: FormEngine adds a row per opening and removes
        // them all when the user closes the record; the editor has no such moment, so it keeps one.
        $connection->delete('sys_lockedrecords', ['userid' => $userId, 'record_table' => FormRepository::FORM, 'record_uid' => $formUid]);
        $connection->insert('sys_lockedrecords', [
            'userid' => $userId,
            'feuserid' => 0,
            'tstamp' => time(),
            'record_table' => FormRepository::FORM,
            'record_uid' => $formUid,
            'username' => Cast::string($user->user['username'] ?? ''),
            'record_pid' => $pid,
        ]);
    }

    /**
     * Release the current user's lock on the form: after it was deleted, or when the editor is left.
     * Only the user's own rows are deleted; another user's lock stays. Returns how many rows went.
     */
    public function unlock(int $formUid): int
    {
        $user = $this->user();
        if ($user === null || $formUid <= 0) {
            return 0;
        }

        return (int)$this->connectionPool->getConnectionForTable('sys_lockedrecords')->delete('sys_lockedrecords', [
            'userid' => Cast::int($user->user['uid'] ?? 0),
            'record_table' => FormRepository::FORM,
            'record_uid' => $formUid,
        ]);
    }
}
