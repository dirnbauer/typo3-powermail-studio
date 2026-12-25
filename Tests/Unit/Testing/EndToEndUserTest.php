<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Testing;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\DoesNotPerformAssertions;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use TYPO3\CMS\Core\Core\ApplicationContext;
use Webconsulting\PowermailStudio\Exception\EndToEndUserException;
use Webconsulting\PowermailStudio\Testing\EndToEndUser;

/**
 * What powermail-studio:e2e-user decides without a database: the password, the marker, the context
 * guard, the user name and the password file.
 */
final class EndToEndUserTest extends TestCase
{
    private string $folder = '';

    protected function setUp(): void
    {
        parent::setUp();
        $this->folder = sys_get_temp_dir() . '/powermail-studio-e2e-unit-' . bin2hex(random_bytes(4));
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
    public function passwordsAreLongUrlSafeAndDifferent(): void
    {
        $passwords = array_map(static fn(): string => EndToEndUser::password(), range(1, 50));
        foreach ($passwords as $password) {
            self::assertSame(44, strlen($password));
            self::assertMatchesRegularExpression('/^[A-Za-z0-9_-]{44}$/', $password);
        }
        self::assertCount(50, array_unique($passwords));
    }

    #[Test]
    public function theDescriptionCarriesTheMarkerAndTheTime(): void
    {
        $description = EndToEndUser::description(new \DateTimeImmutable('2026-12-05T10:11:12+01:00'));
        self::assertStringStartsWith(EndToEndUser::MARKER, $description);
        self::assertStringContainsString('2026-12-05T10:11:12+01:00', $description);
        self::assertTrue(EndToEndUser::isMarked($description));
    }

    #[Test]
    public function onlyTheMarkerAtTheStartMarksAUser(): void
    {
        self::assertFalse(EndToEndUser::isMarked(null));
        self::assertFalse(EndToEndUser::isMarked(''));
        self::assertFalse(EndToEndUser::isMarked('An editor. ' . EndToEndUser::MARKER));
        self::assertFalse(EndToEndUser::isMarked(strtolower(EndToEndUser::MARKER)));
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function productionContexts(): iterable
    {
        yield 'Production' => ['Production'];
        yield 'Production/Staging' => ['Production/Staging'];
        yield 'Production/Live/Server1' => ['Production/Live/Server1'];
    }

    #[Test]
    #[DataProvider('productionContexts')]
    public function productionIsRefused(string $context): void
    {
        $this->expectException(EndToEndUserException::class);
        $this->expectExceptionMessage('never created or removed in Production');
        EndToEndUser::assertNotProduction(new ApplicationContext($context));
    }

    #[Test]
    #[DoesNotPerformAssertions]
    public function developmentAndTestingAreAllowed(): void
    {
        EndToEndUser::assertNotProduction(new ApplicationContext('Development'));
        EndToEndUser::assertNotProduction(new ApplicationContext('Development/Ddev'));
        EndToEndUser::assertNotProduction(new ApplicationContext('Testing'));
    }

    #[Test]
    #[DoesNotPerformAssertions]
    public function validLanguagesAreAccepted(): void
    {
        EndToEndUser::assertLanguage('en');
        EndToEndUser::assertLanguage('de');
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function invalidLanguages(): iterable
    {
        yield 'empty' => [''];
        yield 'word default' => ['default'];
        yield 'uppercase' => ['DE'];
        yield 'with locale suffix' => ['de_AT'];
        yield 'SQL-like injection' => ["de'--"];
    }

    #[Test]
    #[DataProvider('invalidLanguages')]
    public function invalidLanguagesAreRefused(string $language): void
    {
        $this->expectException(EndToEndUserException::class);
        EndToEndUser::assertLanguage($language);
    }

    #[Test]
    #[DoesNotPerformAssertions]
    public function validUserNamesAreAccepted(): void
    {
        EndToEndUser::assertUsername('powermail-studio-e2e');
        EndToEndUser::assertUsername('powermail-studio-e2e.run_2');
    }

    /**
     * @return iterable<string, array{string}>
     */
    public static function invalidUserNames(): iterable
    {
        yield 'empty' => [''];
        yield 'too short' => ['ab'];
        yield 'uppercase' => ['Admin'];
        yield 'contains space' => ['a b'];
        yield 'SQL-like injection' => ["x';--"];
        yield 'too long' => [str_repeat('a', 51)];
    }

    #[Test]
    #[DataProvider('invalidUserNames')]
    public function invalidUserNamesAreRefused(string $name): void
    {
        $this->expectException(EndToEndUserException::class);
        EndToEndUser::assertUsername($name);
    }

    #[Test]
    public function theSecretFileIsWrittenWithMode0600(): void
    {
        $path = $this->folder . '/password';
        EndToEndUser::writeSecretFile($path, 'first-secret');
        self::assertSame("first-secret\n", file_get_contents($path));
        clearstatcache();
        self::assertSame(0o600, fileperms($path) & 0o777);

        // Again: replaced, still 0600, no temporary file left behind.
        chmod($path, 0o644);
        EndToEndUser::writeSecretFile($path, 'second-secret');
        clearstatcache();
        self::assertSame("second-secret\n", file_get_contents($path));
        self::assertSame(0o600, fileperms($path) & 0o777);
        self::assertSame(['password'], array_values(array_diff(scandir($this->folder) ?: [], ['.', '..'])));
    }

    #[Test]
    public function aMissingFolderIsRefused(): void
    {
        $this->expectException(EndToEndUserException::class);
        $this->expectExceptionMessage('does not exist');
        EndToEndUser::writeSecretFile($this->folder . '/missing/password', 'secret');
    }

    #[Test]
    public function aFolderAsPasswordFileIsRefused(): void
    {
        $this->expectException(EndToEndUserException::class);
        $this->expectExceptionMessage('is a folder');
        EndToEndUser::writeSecretFile($this->folder, 'secret');
    }

    #[Test]
    public function anEmptyPathIsRefused(): void
    {
        $this->expectException(EndToEndUserException::class);
        $this->expectExceptionMessage('--password-file');
        EndToEndUser::writeSecretFile('', 'secret');
    }
}
