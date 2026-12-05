<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Database\Query\QueryBuilder;
use TYPO3\CMS\Core\Database\Query\Restriction\DeletedRestriction;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * Reads the records a form is made of. Hidden records are included (an editor edits them too),
 * deleted ones are not. Default language unless a method says otherwise.
 */
final readonly class FormRepository
{
    public const string FORM = 'tx_powermail_domain_model_form';
    public const string PAGE = 'tx_powermail_domain_model_page';
    public const string FIELD = 'tx_powermail_domain_model_field';
    public const string MAIL = 'tx_powermail_domain_model_mail';
    public const string CONTAINER = 'tx_powermailcond_domain_model_conditioncontainer';
    public const string CONDITION = 'tx_powermailcond_domain_model_condition';
    public const string RULE = 'tx_powermailcond_domain_model_rule';

    public function __construct(private ConnectionPool $connectionPool) {}

    public function conditionsAvailable(): bool
    {
        // The tables exist in TCA exactly when powermail_cond is loaded.
        return isset($GLOBALS['TCA'][self::CONDITION], $GLOBALS['TCA'][self::RULE], $GLOBALS['TCA'][self::CONTAINER]);
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findForm(int $uid): ?array
    {
        if ($uid <= 0) {
            return null;
        }
        $query = $this->query(self::FORM);
        $row = $query->select('*')->from(self::FORM)
            ->where($query->expr()->eq('uid', $query->createNamedParameter($uid, Connection::PARAM_INT)))
            ->executeQuery()->fetchAssociative();

        return is_array($row) ? Cast::map($row) : null;
    }

    /**
     * Every form in the default language (or "all languages"), newest change first.
     *
     * @return list<array<string, mixed>>
     */
    public function findDefaultForms(): array
    {
        $query = $this->query(self::FORM);
        $rows = $query->select('*')->from(self::FORM)
            ->where($query->expr()->in('sys_language_uid', [0, -1]))
            ->orderBy('tstamp', 'DESC')
            ->executeQuery()->fetchAllAssociative();

        return array_values(array_map(Cast::map(...), $rows));
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function findPages(int $formUid): array
    {
        $query = $this->query(self::PAGE);
        $rows = $query->select('*')->from(self::PAGE)
            ->where(
                $query->expr()->eq('form', $query->createNamedParameter($formUid, Connection::PARAM_INT)),
                $query->expr()->in('sys_language_uid', [0, -1]),
            )
            ->orderBy('sorting')->addOrderBy('uid')
            ->executeQuery()->fetchAllAssociative();

        return array_values(array_map(Cast::map(...), $rows));
    }

    /**
     * @param list<int> $pageUids
     *
     * @return list<array<string, mixed>>
     */
    public function findFields(array $pageUids): array
    {
        if ($pageUids === []) {
            return [];
        }
        $query = $this->query(self::FIELD);
        $rows = $query->select('*')->from(self::FIELD)
            ->where(
                $query->expr()->in('page', $query->createNamedParameter($pageUids, Connection::PARAM_INT_ARRAY)),
                $query->expr()->in('sys_language_uid', [0, -1]),
            )
            ->orderBy('sorting')->addOrderBy('uid')
            ->executeQuery()->fetchAllAssociative();

        return array_values(array_map(Cast::map(...), $rows));
    }

    /**
     * The form's condition container (powermail_cond keeps one per form).
     *
     * @return array<string, mixed>|null
     */
    public function findContainer(int $formUid): ?array
    {
        if (!$this->conditionsAvailable()) {
            return null;
        }
        $query = $this->query(self::CONTAINER);
        $row = $query->select('*')->from(self::CONTAINER)
            ->where(
                $query->expr()->eq('form', $query->createNamedParameter($formUid, Connection::PARAM_INT)),
                $query->expr()->in('sys_language_uid', [0, -1]),
            )
            ->orderBy('uid')->setMaxResults(1)
            ->executeQuery()->fetchAssociative();

        return is_array($row) ? Cast::map($row) : null;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function findConditions(int $containerUid): array
    {
        $query = $this->query(self::CONDITION);
        $rows = $query->select('*')->from(self::CONDITION)
            ->where(
                $query->expr()->eq('conditioncontainer', $query->createNamedParameter($containerUid, Connection::PARAM_INT)),
                $query->expr()->in('sys_language_uid', [0, -1]),
            )
            ->orderBy('sorting')->addOrderBy('uid')
            ->executeQuery()->fetchAllAssociative();

        return array_values(array_map(Cast::map(...), $rows));
    }

    /**
     * @param list<int> $conditionUids
     *
     * @return list<array<string, mixed>>
     */
    public function findRules(array $conditionUids): array
    {
        if ($conditionUids === []) {
            return [];
        }
        $query = $this->query(self::RULE);
        $rows = $query->select('*')->from(self::RULE)
            ->where(
                $query->expr()->in('conditions', $query->createNamedParameter($conditionUids, Connection::PARAM_INT_ARRAY)),
                $query->expr()->in('sys_language_uid', [0, -1]),
            )
            ->orderBy('sorting')->addOrderBy('uid')
            ->executeQuery()->fetchAllAssociative();

        return array_values(array_map(Cast::map(...), $rows));
    }

    /**
     * Translated records of a table whose originals are given, keyed by language and original uid.
     *
     * @param list<int> $originalUids
     *
     * @return array<int, array<int, array<string, mixed>>>
     */
    public function findTranslations(string $table, array $originalUids): array
    {
        if ($originalUids === []) {
            return [];
        }
        $query = $this->query($table);
        $rows = $query->select('*')->from($table)
            ->where(
                $query->expr()->in('l10n_parent', $query->createNamedParameter($originalUids, Connection::PARAM_INT_ARRAY)),
                $query->expr()->gt('sys_language_uid', 0),
            )
            ->orderBy('uid')
            ->executeQuery()->fetchAllAssociative();

        $translations = [];
        foreach ($rows as $row) {
            $row = Cast::map($row);
            $translations[Cast::int($row['sys_language_uid'])][Cast::int($row['l10n_parent'])] = $row;
        }

        return $translations;
    }

    /**
     * @param list<int> $formUids the form and its translations
     *
     * @return array{count: int, last: int}
     */
    public function mailStatistics(array $formUids): array
    {
        if ($formUids === [] || !isset($GLOBALS['TCA'][self::MAIL])) {
            return ['count' => 0, 'last' => 0];
        }
        $query = $this->query(self::MAIL);
        $row = $query->selectLiteral('COUNT(*) AS mails', 'MAX(crdate) AS last')->from(self::MAIL)
            ->where($query->expr()->in('form', $query->createNamedParameter($formUids, Connection::PARAM_INT_ARRAY)))
            ->executeQuery()->fetchAssociative();

        return ['count' => Cast::int($row['mails'] ?? 0), 'last' => Cast::int($row['last'] ?? 0)];
    }

    /**
     * Powermail plugins (tt_content) with the form uid each names in its FlexForm, and whether the
     * plugin shows the form step by step (`settings.flexform.main.moresteps`, tab "Main Settings":
     * "Do you want to split each page (step by step)?").
     *
     * @return list<array{content: int, page: int, form: int, language: int, hidden: bool, steps: bool}>
     */
    public function findPlugins(): array
    {
        $query = $this->query('tt_content');
        $rows = $query->select('uid', 'pid', 'pi_flexform', 'sys_language_uid', 'hidden')->from('tt_content')
            ->where(
                $query->expr()->eq('CType', $query->createNamedParameter('powermail_pi1')),
                $query->expr()->like('pi_flexform', $query->createNamedParameter('%settings.flexform.main.form%')),
            )
            ->executeQuery()->fetchAllAssociative();

        $plugins = [];
        foreach ($rows as $row) {
            $form = self::formFromFlexForm(Cast::string($row['pi_flexform'] ?? ''));
            if ($form <= 0) {
                continue;
            }
            $plugins[] = [
                'content' => Cast::int($row['uid']),
                'page' => Cast::int($row['pid']),
                'form' => $form,
                'language' => Cast::int($row['sys_language_uid']),
                'hidden' => Cast::bool($row['hidden']),
                'steps' => self::stepsFromFlexForm(Cast::string($row['pi_flexform'] ?? '')),
            ];
        }

        return $plugins;
    }

    /** Whether a plugin's FlexForm switches Powermail's multi-step display on. */
    public static function stepsFromFlexForm(string $flexForm): bool
    {
        return preg_match('#<field index="settings\.flexform\.main\.moresteps">\s*<value index="vDEF">\s*1\s*<#', $flexForm) === 1;
    }

    /**
     * The folder that holds most of the form's received mails (where Powermail's mail list shows them).
     *
     * @param list<int> $formUids the form and its translations
     */
    public function mailFolder(array $formUids): int
    {
        if ($formUids === [] || !isset($GLOBALS['TCA'][self::MAIL])) {
            return 0;
        }
        $query = $this->query(self::MAIL);
        $row = $query->select('pid')->addSelectLiteral('COUNT(*) AS mails')->from(self::MAIL)
            ->where($query->expr()->in('form', $query->createNamedParameter($formUids, Connection::PARAM_INT_ARRAY)))
            ->groupBy('pid')->orderBy('mails', 'DESC')->setMaxResults(1)
            ->executeQuery()->fetchAssociative();

        return is_array($row) ? Cast::int($row['pid'] ?? 0) : 0;
    }

    public static function formFromFlexForm(string $flexForm): int
    {
        if (preg_match('#<field index="settings\.flexform\.main\.form">\s*<value index="vDEF">\s*(\d+)#', $flexForm, $match) === 1) {
            return (int)$match[1];
        }

        return 0;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findPage(int $uid): ?array
    {
        if ($uid <= 0) {
            return null;
        }
        $query = $this->query('pages');
        $row = $query->select('*')->from('pages')
            ->where($query->expr()->eq('uid', $query->createNamedParameter($uid, Connection::PARAM_INT)))
            ->executeQuery()->fetchAssociative();

        return is_array($row) ? Cast::map($row) : null;
    }

    /**
     * @return array<string, mixed>|null
     */
    public function findPageTranslation(int $uid, int $languageId): ?array
    {
        $query = $this->query('pages');
        $row = $query->select('*')->from('pages')
            ->where(
                $query->expr()->eq('l10n_parent', $query->createNamedParameter($uid, Connection::PARAM_INT)),
                $query->expr()->eq('sys_language_uid', $query->createNamedParameter($languageId, Connection::PARAM_INT)),
            )
            ->setMaxResults(1)
            ->executeQuery()->fetchAssociative();

        return is_array($row) ? Cast::map($row) : null;
    }

    private function query(string $table): QueryBuilder
    {
        $query = $this->connectionPool->getQueryBuilderForTable($table);
        $query->getRestrictions()->removeAll()->add(new DeletedRestriction());

        return $query;
    }
}
