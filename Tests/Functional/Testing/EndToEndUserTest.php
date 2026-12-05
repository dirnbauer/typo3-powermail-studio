<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Functional\Testing;

use PHPUnit\Framework\Attributes\Test;
use Symfony\Component\Console\Tester\CommandTester;
use TYPO3\CMS\Core\Crypto\PasswordHashing\PasswordHashFactory;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;
use Webconsulting\PowermailStudio\Command\EndToEndUserCommand;
use Webconsulting\PowermailStudio\Exception\EndToEndUserException;
use Webconsulting\PowermailStudio\Support\Cast;
use Webconsulting\PowermailStudio\Testing\EndToEndUser;

/**
 * powermail-studio:e2e-user against a database: the user is created, logs in with the password from
 * the file, and is removed with what a run leaves; users it did not create stay.
 */
final class EndToEndUserTest extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = ['extbase', 'fluid', 'frontend'];

    protected array $testExtensionsToLoad = [
        'in2code/powermail',
        'webconsulting/powermail-studio',
    ];

    private string $folder = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->folder = sys_get_temp_dir() . '/powermail-studio-e2e-functional-' . bin2hex(random_bytes(4));
        mkdir($this->folder, 0o700);
    }

    protected function tearDown(): void
    {
        foreach (glob($this->folder . '/{,.}*', GLOB_BRACE) ?: [] as $file) {
            if (is_file($file)) {
                unlink($file);
            }
        }
        rmdir($this->folder);
        parent::tearDown();
    }

    #[Test]
    public function createWritesAMarkedAdminWhosePasswordIsOnlyInTheFile(): void
    {
        $file = $this->folder . '/password';
        $tester = new CommandTester($this->get(EndToEndUserCommand::class));
        self::assertSame(0, $tester->execute(['action' => 'create', '--password-file' => $file]));

        $password = trim((string)file_get_contents($file));
        self::assertSame(44, strlen($password));
        clearstatcache();
        self::assertSame(0o600, fileperms($file) & 0o777);
        self::assertStringNotContainsString($password, $tester->getDisplay());
        self::assertSame(sprintf('Created the backend admin "powermail-studio-e2e"; its password is in %s.', $file), trim($tester->getDisplay()));

        $users = $this->users('powermail-studio-e2e');
        self::assertCount(1, $users);
        $user = $users[0];
        self::assertSame([1, 0, 0], [Cast::int($user['admin']), Cast::int($user['disable']), Cast::int($user['deleted'])]);
        self::assertTrue(EndToEndUser::isMarked($user['description']));
        self::assertTrue($this->passwordMatches($password, Cast::string($user['password'])));
        self::assertSame('en', $user['lang'], 'English unless asked otherwise');
    }

    #[Test]
    public function createGivesTheUserTheLanguageAskedFor(): void
    {
        $file = $this->folder . '/password';
        $tester = new CommandTester($this->get(EndToEndUserCommand::class));
        self::assertSame(0, $tester->execute(['action' => 'create', '--password-file' => $file, '--username' => 'powermail-studio-e2e-2', '--language' => 'de']));
        self::assertSame('de', $this->users('powermail-studio-e2e-2')[0]['lang']);

        self::assertSame(1, $tester->execute(['action' => 'create', '--password-file' => $file, '--username' => 'powermail-studio-e2e-3', '--language' => 'German']));
        self::assertStringContainsString('"German" is no language code', $tester->getDisplay());
        self::assertSame([], $this->users('powermail-studio-e2e-3'), 'nothing written');
    }

    #[Test]
    public function createIsRepeatableAndGivesANewPassword(): void
    {
        $file = $this->folder . '/password';
        $users = $this->get(EndToEndUser::class);
        $first = $users->create('powermail-studio-e2e', $file);
        $firstPassword = trim((string)file_get_contents($file));
        $second = $users->create('powermail-studio-e2e', $file);
        $secondPassword = trim((string)file_get_contents($file));

        self::assertSame([true, false, $first['uid']], [$first['created'], $second['created'], $second['uid']]);
        self::assertNotSame($firstPassword, $secondPassword);
        $rows = $this->users('powermail-studio-e2e');
        self::assertCount(1, $rows);
        self::assertTrue($this->passwordMatches($secondPassword, Cast::string($rows[0]['password'])));
        self::assertFalse($this->passwordMatches($firstPassword, Cast::string($rows[0]['password'])));
    }

    #[Test]
    public function removeDeletesTheRowAndWhatTheRunLeft(): void
    {
        $users = $this->get(EndToEndUser::class);
        $uid = $users->create('powermail-studio-e2e', $this->folder . '/password')['uid'];
        $other = $this->unmarkedUser('editor');
        $this->leaveTraces($uid);
        $this->leaveTraces($other);

        $removed = $users->remove('powermail-studio-e2e');

        self::assertSame([['uid' => $uid, 'sessions' => 1, 'traces' => ['sys_lockedrecords' => 2, 'sys_be_shortcuts' => 1, 'sys_be_shortcuts_group' => 0]]], $removed);
        self::assertSame(0, $this->rowCount('be_users', ['username' => 'powermail-studio-e2e']));
        foreach (['be_sessions' => 'ses_userid', 'sys_lockedrecords' => 'userid', 'sys_be_shortcuts' => 'userid'] as $table => $column) {
            self::assertSame(0, $this->rowCount($table, [$column => $uid]), $table . ' of the removed user');
            self::assertGreaterThan(0, $this->rowCount($table, [$column => $other]), $table . ' of another user stays');
        }
        self::assertSame(1, $this->rowCount('sys_log', ['userid' => $uid]), 'sys_log is kept');

        // Again: nothing to remove, no error.
        self::assertSame([], $users->remove('powermail-studio-e2e'));
    }

    #[Test]
    public function removeTakesDeletedMarkedRowsToo(): void
    {
        $users = $this->get(EndToEndUser::class);
        $uid = $users->create('powermail-studio-e2e', $this->folder . '/password')['uid'];
        $this->getConnectionPool()->getConnectionForTable('be_users')->update('be_users', ['deleted' => 1], ['uid' => $uid]);

        self::assertCount(1, $users->remove('powermail-studio-e2e'));
        self::assertSame(0, $this->rowCount('be_users', ['uid' => $uid]));
    }

    #[Test]
    public function aUserItDidNotCreateIsLeftAlone(): void
    {
        $uid = $this->unmarkedUser('powermail-studio-e2e');
        $users = $this->get(EndToEndUser::class);
        try {
            $users->remove('powermail-studio-e2e');
            self::fail('an unmarked user is removed');
        } catch (EndToEndUserException $exception) {
            self::assertStringContainsString('was not created by powermail-studio:e2e-user', $exception->getMessage());
        }
        try {
            $users->create('powermail-studio-e2e', $this->folder . '/password');
            self::fail('an unmarked user gets a new password');
        } catch (EndToEndUserException $exception) {
            self::assertStringContainsString('was not created by powermail-studio:e2e-user', $exception->getMessage());
        }
        self::assertFileDoesNotExist($this->folder . '/password');
        self::assertSame(1, $this->rowCount('be_users', ['uid' => $uid]));

        $tester = new CommandTester($this->get(EndToEndUserCommand::class));
        self::assertSame(1, $tester->execute(['action' => 'remove']));
        self::assertStringContainsString('was not created by powermail-studio:e2e-user', (string)preg_replace('/\s+/', ' ', $tester->getDisplay()));
    }

    #[Test]
    public function theLegacyUserIsAdoptedOnlyByUidAndName(): void
    {
        $uid = $this->unmarkedUser('powermail-studio-e2e');
        $other = $this->unmarkedUser('someone-else');
        $users = $this->get(EndToEndUser::class);
        $this->leaveTraces($uid);

        try {
            $users->remove('powermail-studio-e2e', $other);
            self::fail('a uid of another name is adopted');
        } catch (EndToEndUserException $exception) {
            self::assertStringContainsString('was not created by powermail-studio:e2e-user', $exception->getMessage());
        }
        try {
            $users->remove('someone-else', $uid);
            self::fail('a uid of another name is adopted');
        } catch (EndToEndUserException $exception) {
            self::assertStringContainsString('was not created by powermail-studio:e2e-user', $exception->getMessage());
        }

        self::assertCount(1, $users->remove('powermail-studio-e2e', $uid));
        self::assertSame(0, $this->rowCount('be_users', ['uid' => $uid]));
        self::assertSame(0, $this->rowCount('sys_lockedrecords', ['userid' => $uid]));
        self::assertSame(1, $this->rowCount('be_users', ['uid' => $other]));
    }

    #[Test]
    public function anUnknownActionFails(): void
    {
        $tester = new CommandTester($this->get(EndToEndUserCommand::class));
        self::assertSame(1, $tester->execute(['action' => 'reset']));
        self::assertStringContainsString('Unknown action "reset"', (string)preg_replace('/\s+/', ' ', $tester->getDisplay()));
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function users(string $username): array
    {
        $query = $this->getConnectionPool()->getQueryBuilderForTable('be_users');
        $query->getRestrictions()->removeAll();

        return array_values(array_map(Cast::map(...), $query->select('*')->from('be_users')
            ->where($query->expr()->eq('username', $query->createNamedParameter($username)))
            ->executeQuery()->fetchAllAssociative()));
    }

    /**
     * @param array<string, int|string> $where
     */
    private function rowCount(string $table, array $where): int
    {
        $query = $this->getConnectionPool()->getQueryBuilderForTable($table);
        $query->getRestrictions()->removeAll();
        $query->count('*')->from($table);
        foreach ($where as $column => $value) {
            $query->andWhere($query->expr()->eq($column, $query->createNamedParameter($value)));
        }

        return Cast::int($query->executeQuery()->fetchOne());
    }

    private function passwordMatches(string $password, string $hash): bool
    {
        return $this->get(PasswordHashFactory::class)->get($hash, 'BE')->checkPassword($password, $hash);
    }

    private function unmarkedUser(string $username): int
    {
        $connection = $this->getConnectionPool()->getConnectionForTable('be_users');
        $connection->insert('be_users', ['pid' => 0, 'username' => $username, 'admin' => 1, 'disable' => 1, 'password' => 'x']);

        return (int)$connection->lastInsertId();
    }

    /** What a login and the journey leave: a session, two form locks, a shortcut, a log row. */
    private function leaveTraces(int $uid): void
    {
        $pool = $this->getConnectionPool();
        $pool->getConnectionForTable('be_sessions')->insert('be_sessions', [
            'ses_id' => hash('sha256', 'session-' . $uid), 'ses_iplock' => '[DISABLED]', 'ses_userid' => $uid, 'ses_tstamp' => time(), 'ses_data' => '',
        ]);
        foreach ([10, 12] as $form) {
            $pool->getConnectionForTable('sys_lockedrecords')->insert('sys_lockedrecords', [
                'userid' => $uid, 'tstamp' => time(), 'record_table' => 'tx_powermail_domain_model_form', 'record_uid' => $form, 'record_pid' => 2, 'username' => 'u' . $uid,
            ]);
        }
        $pool->getConnectionForTable('sys_be_shortcuts')->insert('sys_be_shortcuts', ['userid' => $uid, 'route' => 'web_layout', 'arguments' => '{}']);
        $pool->getConnectionForTable('sys_log')->insert('sys_log', ['userid' => $uid, 'type' => 255, 'action' => 1, 'details' => 'login']);
    }
}
