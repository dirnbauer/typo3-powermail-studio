<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Functional\Frontend;

use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\TestingFramework\Core\Functional\Framework\Frontend\InternalRequest;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;

/**
 * The set maps the site settings into plugin.tx_powermail.settings.setup, and only the ones
 * that have a value, so an empty setting never replaces Powermail's own default.
 */
final class SiteSetTest extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = ['extbase', 'fluid', 'frontend', 'filelist'];

    protected array $testExtensionsToLoad = ['in2code/powermail', 'in2code/powermail_cond', 'webconsulting/powermail-studio'];

    #[Test]
    public function settingsWithAValueReachPowermailsSetup(): void
    {
        $this->importCSVDataSet(__DIR__ . '/../Fixtures/Forms.csv');
        $this->setUpFrontendRootPage(1);
        // Keep the site set's TypoScript: the template record only adds the printing page below.
        $this->getConnectionPool()->getConnectionForTable('sys_template')->update('sys_template', ['clear' => 0], ['pid' => 1]);
        // Print the merged values: the page shows what Powermail's plugin would read.
        $this->addTypoScriptToTemplateRecord(1, <<<'TYPOSCRIPT'
            config.disableAllHeaderCode = 1
            page = PAGE
            page.10 = COA
            page.10 {
              10 = TEXT
              10.value < plugin.tx_powermail.settings.setup.receiver.email
              10.wrap = receiver=[|]
              20 = TEXT
              20.value < plugin.tx_powermail.settings.setup.sender.name
              20.wrap = sender=[|]
              30 = TEXT
              30.value < plugin.tx_powermail.settings.setup.main.pid
              30.wrap = pid=[|]
              40 = TEXT
              40.value < plugin.tx_powermail.settings.setup.thx.redirect
              40.wrap = redirect=[|]
              50 = TEXT
              50.value < powermailStudioPreview.typeNum
              50.wrap = preview=[|]
            }
            TYPOSCRIPT);
        $this->get(SiteWriter::class)->write('test', [
            'rootPageId' => 1,
            'base' => 'https://forms.test/',
            'dependencies' => ['webconsulting/powermail-studio'],
            'settings' => ['powermailStudio' => [
                'receiver' => ['email' => 'team@example.com'],
                'sender' => ['name' => 'Webconsulting'],
                'mailStoragePid' => 2,
            ]],
            'languages' => [['languageId' => 0, 'title' => 'English', 'locale' => 'en_US.UTF-8', 'base' => '/']],
        ]);

        $body = (string)$this->executeFrontendSubRequest((new InternalRequest('https://forms.test/'))->withPageId(1))->getBody();

        self::assertStringContainsString('receiver=[team@example.com]', $body);
        self::assertStringContainsString('sender=[Webconsulting]', $body);
        self::assertStringContainsString('pid=[2]', $body);
        self::assertStringContainsString('preview=[1764901]', $body, 'the preview page type comes with the set');
        self::assertStringContainsString('redirect=[]', $body, 'no confirmation page set: Powermail keeps its own');
    }
}
