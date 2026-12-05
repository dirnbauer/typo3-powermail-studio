<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Testing;

use TYPO3\CMS\Core\Core\ApplicationContext;
use TYPO3\CMS\Core\Core\Environment;
use TYPO3\CMS\Core\Crypto\PasswordHashing\PasswordHashFactory;
use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Session\SessionManager;
use Webconsulting\PowermailStudio\Exception\EndToEndUserException;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * A backend admin for one end-to-end run (Tests/Acceptance/backend.e2e.mjs): created with a random
 * password that only a file the caller names receives, and removed again without a trace in
 * be_users. Never in the Production context.
 *
 * The users it creates carry MARKER at the start of their description; remove() touches no other
 * user, except one legacy user adopted by uid and name (be_users 78 of 2026-12-04).
 *
 * What a run of the journey leaves that names the user, and what remove() deletes with it:
 * be_sessions (through the session backend), sys_lockedrecords (the editor's form locks),
 * be_dashboards (the dashboard the first login creates), sys_be_shortcuts and
 * sys_be_shortcuts_group. sys_log and sys_history keep their rows: they are the record of what the
 * run changed, as for any other user.
 */
final class EndToEndUser
{
    public const DEFAULT_USERNAME = 'powermail-studio-e2e';

    public const MARKER = 'Powermail Studio end-to-end test admin, created by powermail-studio:e2e-user';

    /** Bytes of randomness in a password; base64url makes 44 characters of them. */
    public const PASSWORD_BYTES = 33;

    /** Tables (and the column naming the user) a login or the journey fills, removed with the user. */
    public const TRACES = [
        'sys_lockedrecords' => 'userid',
        'be_dashboards' => 'cruser_id',
        'sys_be_shortcuts' => 'userid',
        'sys_be_shortcuts_group' => 'userid',
    ];

    public function __construct(
        private readonly ConnectionPool $connectionPool,
        private readonly PasswordHashFactory $passwordHashFactory,
        private readonly SessionManager $sessionManager,
    ) {}

    /**
     * Create the user, or give the marked user of that name a new password.
     *
     * @return array{uid: int, created: bool}
     *
     * @throws EndToEndUserException
     */
    public function create(string $username, string $passwordFile, ?\DateTimeImmutable $now = null, string $language = 'en'): array
    {
        self::assertNotProduction(Environment::getContext());
        self::assertUsername($username);
        self::assertLanguage($language);
        $now ??= new \DateTimeImmutable();
        $rows = $this->rows($username);
        foreach ($rows as $row) {
            if (!self::isMarked($row['description'] ?? null)) {
                throw new EndToEndUserException(sprintf('The backend user "%s" (uid %d) exists and was not created by powermail-studio:e2e-user; it is left alone.', $username, Cast::int($row['uid'] ?? 0)));
            }
        }

        $password = self::password();
        $hash = $this->passwordHashFactory->getDefaultHashInstance('BE')->getHashedPassword($password);
        if (!is_string($hash) || $hash === '') {
            throw new EndToEndUserException('The backend password hashing returned no hash.');
        }
        self::writeSecretFile($passwordFile, $password);
        unset($password);

        $connection = $this->connectionPool->getConnectionForTable('be_users');
        try {
            if ($rows !== []) {
                $uid = Cast::int($rows[0]['uid'] ?? 0);
                $connection->update('be_users', [
                    'password' => $hash,
                    'tstamp' => $now->getTimestamp(),
                    'deleted' => 0,
                    'disable' => 0,
                    'admin' => 1,
                    'lang' => $language,
                ], ['uid' => $uid]);

                return ['uid' => $uid, 'created' => false];
            }
            $connection->insert('be_users', [
                'pid' => 0,
                'username' => $username,
                'password' => $hash,
                'admin' => 1,
                'lang' => $language,
                'description' => self::description($now),
                'crdate' => $now->getTimestamp(),
                'tstamp' => $now->getTimestamp(),
            ]);

            return ['uid' => (int)$connection->lastInsertId(), 'created' => true];
        } catch (\Throwable $exception) {
            @unlink($passwordFile);

            throw new EndToEndUserException(sprintf('The backend user "%s" could not be written: %s', $username, $exception->getMessage()), 0, $exception);
        }
    }

    /**
     * Remove every marked user of that name (deleted rows included) and what names it; with
     * $adoptUid, also the unmarked legacy user of that uid if it carries that name.
     *
     * @return list<array{uid: int, sessions: int, traces: array<string, int>}>
     *
     * @throws EndToEndUserException
     */
    public function remove(string $username, int $adoptUid = 0): array
    {
        self::assertNotProduction(Environment::getContext());
        self::assertUsername($username);
        $rows = $this->rows($username);
        foreach ($rows as $row) {
            $uid = Cast::int($row['uid'] ?? 0);
            if (!self::isMarked($row['description'] ?? null) && $uid !== $adoptUid) {
                throw new EndToEndUserException(sprintf('The backend user "%s" (uid %d) was not created by powermail-studio:e2e-user; nothing removed.', $username, $uid));
            }
        }
        if ($adoptUid > 0 && !in_array($adoptUid, array_map(static fn(array $row): int => Cast::int($row['uid'] ?? 0), $rows), true)) {
            throw new EndToEndUserException(sprintf('There is no backend user with uid %d and the name "%s" to adopt; nothing removed.', $adoptUid, $username));
        }

        $removed = [];
        foreach ($rows as $row) {
            $removed[] = $this->purge(Cast::int($row['uid'] ?? 0));
        }

        return $removed;
    }

    /**
     * @return array{uid: int, sessions: int, traces: array<string, int>}
     */
    private function purge(int $uid): array
    {
        $sessions = $this->count('be_sessions', 'ses_userid', $uid);
        $this->sessionManager->invalidateAllSessionsByUserId($this->sessionManager->getSessionBackend('BE'), $uid);
        if ($this->tableExists('be_sessions')) {
            // The session backend may be another store; the table is emptied of the user either way.
            $this->connectionPool->getConnectionForTable('be_sessions')->delete('be_sessions', ['ses_userid' => $uid], [Connection::PARAM_INT]);
        }
        $traces = [];
        foreach (self::TRACES as $table => $column) {
            if (!$this->tableExists($table)) {
                continue;
            }
            $traces[$table] = $this->connectionPool->getConnectionForTable($table)
                ->delete($table, [$column => $uid], [Connection::PARAM_INT]);
        }
        $deleted = $this->connectionPool->getConnectionForTable('be_users')->delete('be_users', ['uid' => $uid], [Connection::PARAM_INT]);
        if ($deleted !== 1) {
            throw new EndToEndUserException(sprintf('The backend user %d could not be deleted.', $uid));
        }

        return ['uid' => $uid, 'sessions' => $sessions, 'traces' => $traces];
    }

    /**
     * Every row of that name, deleted and disabled ones included.
     *
     * @return list<array<string, mixed>>
     */
    private function rows(string $username): array
    {
        $query = $this->connectionPool->getQueryBuilderForTable('be_users');
        $query->getRestrictions()->removeAll();

        return array_values(array_map(Cast::map(...), $query->select('uid', 'username', 'description')->from('be_users')
            ->where($query->expr()->eq('username', $query->createNamedParameter($username)))
            ->orderBy('uid')
            ->executeQuery()->fetchAllAssociative()));
    }

    private function count(string $table, string $column, int $uid): int
    {
        if (!$this->tableExists($table)) {
            return 0;
        }

        return $this->connectionPool->getConnectionForTable($table)->count('*', $table, [$column => $uid]);
    }

    private function tableExists(string $table): bool
    {
        return $this->connectionPool->getConnectionForTable($table)->createSchemaManager()->tablesExist([$table]);
    }

    /** A random password: PASSWORD_BYTES from random_bytes, base64url without padding (44 characters). */
    public static function password(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(self::PASSWORD_BYTES)), '+/', '-_'), '=');
    }

    public static function description(\DateTimeImmutable $created): string
    {
        return sprintf(
            '%s on %s for one test run of Tests/Acceptance/backend.e2e.mjs; "powermail-studio:e2e-user remove" deletes it.',
            self::MARKER,
            $created->format(\DateTimeInterface::ATOM),
        );
    }

    public static function isMarked(mixed $description): bool
    {
        return is_string($description) && str_starts_with($description, self::MARKER);
    }

    /** @throws EndToEndUserException in the Production context and every sub-context of it */
    public static function assertNotProduction(ApplicationContext $context): void
    {
        if ($context->isProduction()) {
            throw new EndToEndUserException(sprintf('The application context is "%s": end-to-end users are never created or removed in Production.', (string)$context));
        }
    }

    /** @throws EndToEndUserException */
    public static function assertUsername(string $username): void
    {
        if (preg_match('/^[a-z0-9][a-z0-9._-]{2,49}$/', $username) !== 1) {
            throw new EndToEndUserException(sprintf('"%s" is not a user name this command uses: 3 to 50 characters, a-z, 0-9, ".", "_" and "-".', $username));
        }
    }

    /**
     * The backend language of the user: "en" (TYPO3's "default"), or a two-letter code of a language
     * pack ("de").
     *
     * @throws EndToEndUserException
     */
    public static function assertLanguage(string $language): void
    {
        if (preg_match('/^[a-z]{2}$/', $language) !== 1) {
            throw new EndToEndUserException(sprintf('"%s" is no language code: use two lowercase letters, like "en" or "de".', $language));
        }
    }

    /**
     * Write the secret to $path, readable by the owner only: created with mode 0600 under a
     * temporary name in the same folder, then renamed over $path. The folder must exist.
     *
     * @throws EndToEndUserException
     */
    public static function writeSecretFile(string $path, string $secret): void
    {
        if ($path === '') {
            throw new EndToEndUserException('A password file is needed: --password-file=<path in a private temporary folder>.');
        }
        $folder = dirname($path);
        if (!is_dir($folder)) {
            throw new EndToEndUserException(sprintf('The folder of the password file, %s, does not exist.', $folder));
        }
        if (is_dir($path)) {
            throw new EndToEndUserException(sprintf('The password file %s is a folder.', $path));
        }
        $temporary = sprintf('%s/.%s.%s', $folder, basename($path), bin2hex(random_bytes(6)));
        $umask = umask(0o077);
        try {
            $handle = @fopen($temporary, 'x');
        } finally {
            umask($umask);
        }
        if ($handle === false) {
            throw new EndToEndUserException(sprintf('The password file cannot be created in %s.', $folder));
        }
        $written = chmod($temporary, 0o600) && fwrite($handle, $secret . "\n") === strlen($secret) + 1 && fflush($handle);
        fclose($handle);
        if (!$written || !rename($temporary, $path)) {
            @unlink($temporary);

            throw new EndToEndUserException(sprintf('The password file %s could not be written.', $path));
        }
    }
}
