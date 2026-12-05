<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Localization;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use TYPO3\CMS\Core\Localization\Loader\XliffLoader;

/**
 * Every label file, read the way TYPO3 14.3 reads it: with the core's XliffLoader and
 * `requireApprovedLocalizations` on (the default). The loader takes a German target only from a
 * `<segment>` whose `state` is "reviewed" or "final" (or has none): "initial" and "translated" are
 * skipped, and a `state` on `<target>` means nothing to it. So a German file can look complete and
 * still show English; these tests read what the loader keeps.
 */
final class LabelFilesTest extends TestCase
{
    private mixed $configuration = null;

    protected function setUp(): void
    {
        parent::setUp();
        $this->configuration = $GLOBALS['TYPO3_CONF_VARS'] ?? null;
        $GLOBALS['TYPO3_CONF_VARS']['LANG']['requireApprovedLocalizations'] = true;
    }

    protected function tearDown(): void
    {
        if ($this->configuration === null) {
            unset($GLOBALS['TYPO3_CONF_VARS']);
        } else {
            $GLOBALS['TYPO3_CONF_VARS'] = $this->configuration;
        }
        parent::tearDown();
    }

    /**
     * Every English label file of the package with its German file.
     *
     * @return iterable<string, array{string, string}>
     */
    public static function labelFiles(): iterable
    {
        $root = dirname(__DIR__, 3);
        $files = array_merge(
            glob($root . '/Resources/Private/Language/*.xlf') ?: [],
            glob($root . '/Resources/Private/Language/*/*.xlf') ?: [],
            glob($root . '/Configuration/Sets/*/*.xlf') ?: [],
        );
        foreach ($files as $file) {
            if (str_starts_with(basename($file), 'de.')) {
                continue;
            }
            yield substr($file, strlen($root) + 1) => [$file, dirname($file) . '/de.' . basename($file)];
        }
    }

    #[Test]
    public function thereAreLabelFiles(): void
    {
        self::assertCount(4, iterator_to_array(self::labelFiles()), 'messages, interface, the module, the site set');
    }

    #[Test]
    #[DataProvider('labelFiles')]
    public function everyLabelHasAGermanTranslationTheCoreLoads(string $english, string $german): void
    {
        self::assertFileExists($german);
        $loader = new XliffLoader();
        $source = $loader->load($english, 'en', 'test')->all('test');
        $translated = $loader->load($german, 'de', 'test')->all('test');

        self::assertNotEmpty($source);
        $missing = array_keys(array_diff_key($source, $translated));
        self::assertSame([], $missing, 'German labels the core does not load (missing, or a segment that is not "final")');
        self::assertSame([], array_keys(array_diff_key($translated, $source)), 'German labels without an English source');
        foreach ($translated as $id => $text) {
            self::assertNotSame('', trim((string)$text), sprintf('%s is empty in German', $id));
        }
    }

    #[Test]
    #[DataProvider('labelFiles')]
    public function theGermanFileRepeatsTheEnglishSourceAndStatesNothingOnTargets(string $english, string $german): void
    {
        $sources = self::units($english, 'source');
        $germanSources = self::units($german, 'source');
        self::assertSame($sources, $germanSources, 'the <source> of every German unit is the English text of now');
        self::assertStringNotContainsString('<target state=', (string)file_get_contents($german), 'a state on <target> is ignored by the core');
    }

    #[Test]
    public function aSegmentThatIsOnlyTranslatedIsLeftOutByTheCore(): void
    {
        // The rule the files above are checked against, shown on the loader itself.
        $xliff = '<?xml version="1.0" encoding="UTF-8"?>'
            . '<xliff version="2.0" xmlns="urn:oasis:names:tc:xliff:document:2.0" srcLang="en" trgLang="de"><file id="t">'
            . '<unit id="final"><segment state="final"><source>Save</source><target>Speichern</target></segment></unit>'
            . '<unit id="translated"><segment state="translated"><source>Undo</source><target>Rückgängig</target></segment></unit>'
            . '</file></xliff>';
        $loaded = (new XliffLoader())->load($xliff, 'de', 'test')->all('test');

        self::assertSame(['final' => 'Speichern'], $loaded);
    }

    /**
     * @return array<string, string> unit id → text of the given element
     */
    private static function units(string $file, string $element): array
    {
        $xml = simplexml_load_file($file);
        self::assertNotFalse($xml, $file . ' is XML');
        $xml->registerXPathNamespace('x', 'urn:oasis:names:tc:xliff:document:2.0');
        $units = [];
        foreach ($xml->xpath('//x:unit') ?: [] as $unit) {
            $unit->registerXPathNamespace('x', 'urn:oasis:names:tc:xliff:document:2.0');
            $units[(string)$unit['id']] = (string)($unit->xpath('.//x:' . $element)[0] ?? '');
        }

        return $units;
    }
}
