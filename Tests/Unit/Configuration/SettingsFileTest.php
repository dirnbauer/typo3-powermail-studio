<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Configuration;

use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Webconsulting\PowermailStudio\Configuration\SettingsFile;

/**
 * settings.yaml keeps its comments, its order and every other key when the module writes into it.
 */
final class SettingsFileTest extends TestCase
{
    private const string FILE = <<<'YAML'
        # Settings of the lab's site. Comments stay.
        skillflow.detailPage: 1066

        # Powermail Studio: the folder for new forms.
        powermailStudio.storagePid: 10608
        powermailStudio.preview.template: 'EXT:desiderio/Resources/Private/Templates/Pages/ElementPreview.fluid.html'

        # Footer.
        desiderio.footer.trademarkNotice: true

        YAML;

    #[Test]
    public function newKeysGoAfterTheModulesLastKeyAndNothingElseChanges(): void
    {
        $patched = SettingsFile::patch(self::FILE, [
            'powermailStudio.sender.name' => ['value' => 'Desiderio Lab', 'default' => false],
            'powermailStudio.sender.email' => ['value' => 'forms@example.org', 'default' => false],
        ]);

        self::assertSame(<<<'YAML'
            # Settings of the lab's site. Comments stay.
            skillflow.detailPage: 1066

            # Powermail Studio: the folder for new forms.
            powermailStudio.storagePid: 10608
            powermailStudio.preview.template: 'EXT:desiderio/Resources/Private/Templates/Pages/ElementPreview.fluid.html'
            powermailStudio.sender.name: 'Desiderio Lab'
            powermailStudio.sender.email: forms@example.org

            # Footer.
            desiderio.footer.trademarkNotice: true

            YAML, $patched);
    }

    #[Test]
    public function anExistingKeyChangesInItsLine(): void
    {
        $patched = SettingsFile::patch(self::FILE, ['powermailStudio.storagePid' => ['value' => 712, 'default' => false]]);

        self::assertSame(str_replace('powermailStudio.storagePid: 10608', 'powermailStudio.storagePid: 712', self::FILE), $patched);
    }

    #[Test]
    public function aDefaultValueRemovesTheLine(): void
    {
        $withSender = (string)SettingsFile::patch(self::FILE, ['powermailStudio.sender.email' => ['value' => 'forms@example.org', 'default' => false]]);
        $patched = SettingsFile::patch($withSender, ['powermailStudio.sender.email' => ['value' => '', 'default' => true]]);

        self::assertSame(self::FILE, $patched, 'setting it back to the default leaves the file as it was');
    }

    #[Test]
    public function valuesAreQuotedSoTheyReadBackAsWritten(): void
    {
        $patched = (string)SettingsFile::patch('', [
            'powermailStudio.receiver.subject' => ['value' => 'Re: #42 – "quoted" & more', 'default' => false],
            'powermailStudio.newForm.spamProtection' => ['value' => false, 'default' => false],
            'powermailStudio.sender.name' => ['value' => 'yes', 'default' => false],
        ]);

        $parsed = \Symfony\Component\Yaml\Yaml::parse($patched);
        self::assertSame('Re: #42 – "quoted" & more', $parsed['powermailStudio.receiver.subject']);
        self::assertFalse($parsed['powermailStudio.newForm.spamProtection']);
        self::assertSame('yes', $parsed['powermailStudio.sender.name']);
    }

    #[Test]
    public function aFileThatHoldsTheKeysAsATreeIsLeftToTheCoresWriter(): void
    {
        $tree = "powermailStudio:\n  storagePid: 2\n";

        self::assertNull(SettingsFile::patch($tree, ['powermailStudio.sender.email' => ['value' => 'forms@example.org', 'default' => false]]));
    }

    #[Test]
    public function aFileThatIsNoYamlIsNotTouched(): void
    {
        self::assertNull(SettingsFile::patch("powermailStudio.storagePid: [unclosed\n", ['powermailStudio.storagePid' => ['value' => 2, 'default' => false]]));
    }
}
