<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Configuration;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Webconsulting\PowermailStudio\Configuration\Settings;
use Webconsulting\PowermailStudio\Configuration\SettingsValidator;

final class SettingsValidatorTest extends TestCase
{
    /**
     * The same cases as settings.test.mjs: the interface and the server agree on what an address is.
     *
     * @return iterable<string, array{string, bool}>
     */
    public static function addresses(): iterable
    {
        yield 'plain' => ['office@webconsulting.at', true];
        yield 'plus and subdomain' => ['a.b+c@d.co.uk', true];
        yield 'empty' => ['', false];
        yield 'no domain' => ['office@', false];
        yield 'no local part' => ['@example.org', false];
        yield 'no dot in the domain' => ['office@example', false];
        yield 'a space' => ['two words@example.org', false];
        yield 'two at signs' => ['a@b@c.de', false];
    }

    #[Test]
    #[DataProvider('addresses')]
    public function anAddressIsCheckedAsTheInterfaceChecksIt(string $address, bool $valid): void
    {
        self::assertSame($valid, SettingsValidator::isAddress($address));
    }

    #[Test]
    public function theFourMailDefaultsPassWhenTheyAreRight(): void
    {
        self::assertSame([], $this->validate([
            'sender.name' => 'Desiderio Lab',
            'sender.email' => 'forms@example.org',
            'receiver.email' => 'office@example.org',
            'receiver.subject' => 'New message',
        ]));
    }

    #[Test]
    public function anEmptyAddressMeansNotSetAndPasses(): void
    {
        self::assertSame([], $this->validate(['sender.email' => '', 'receiver.email' => '']));
    }

    #[Test]
    public function wrongAddressesAreNamed(): void
    {
        self::assertSame(
            ['sender.email' => 'email', 'receiver.email' => 'email'],
            $this->validate(['sender.email' => 'forms@', 'receiver.email' => 'office at example.org']),
        );
    }

    #[Test]
    public function nameAndSubjectAreOneLineOfASensibleLength(): void
    {
        self::assertSame(
            ['sender.name' => 'line', 'receiver.subject' => 'length'],
            $this->validate(['sender.name' => "Lab\r\nBcc: someone@example.org", 'receiver.subject' => str_repeat('x', 256)]),
        );
        self::assertSame([], $this->validate(['receiver.subject' => str_repeat('ü', 255)]));
    }

    #[Test]
    public function pagesAreCheckedOnlyWhenTheyChange(): void
    {
        $current = new Settings(storagePid: 99, mailStoragePid: 98);
        // Unchanged, although the pages are gone: an unrelated save is not refused for them.
        self::assertSame([], $this->validate(['storagePid' => 99, 'mailStoragePid' => 98], $current, existing: []));
        self::assertSame(
            ['storagePid' => 'page', 'mailStoragePid' => 'page', 'confirmationPage' => 'page'],
            $this->validate(['storagePid' => 5, 'mailStoragePid' => 6, 'confirmationPage' => 7], $current, existing: []),
        );
        // 0 means "none" for the optional pages, but the forms folder is needed.
        self::assertSame(['storagePid' => 'page'], $this->validate(['storagePid' => 0, 'mailStoragePid' => 0], $current));
    }

    #[Test]
    public function theFormsFolderMustBeWritable(): void
    {
        self::assertSame(['storagePid' => 'storage'], $this->validate(['storagePid' => 5], writable: []));
        self::assertSame([], $this->validate(['storagePid' => 5], writable: [5]));
    }

    #[Test]
    public function aPrivacyCheckboxNeedsItsPage(): void
    {
        self::assertSame(['newForm.privacyPage' => 'privacyPage'], $this->validate(['newForm.privacyCheckbox' => true, 'newForm.privacyPage' => 0]));
        self::assertSame(['newForm.privacyPage' => 'privacyPage'], $this->validate(['newForm.privacyCheckbox' => true]));
        self::assertSame([], $this->validate(['newForm.privacyCheckbox' => true], new Settings(privacyPage: 5)));
        self::assertSame([], $this->validate(['newForm.privacyCheckbox' => false, 'newForm.privacyPage' => 0]));
    }

    /**
     * @param array<string, int|string|bool> $changes
     * @param list<int> $existing
     * @param list<int> $writable
     *
     * @return array<string, string>
     */
    private function validate(array $changes, ?Settings $current = null, array $existing = [5, 6, 7], array $writable = [5]): array
    {
        return (new SettingsValidator())->validate(
            $changes,
            $current ?? new Settings(),
            static fn(int $uid): bool => in_array($uid, $existing, true),
            static fn(int $uid): bool => in_array($uid, $writable, true),
        );
    }
}
