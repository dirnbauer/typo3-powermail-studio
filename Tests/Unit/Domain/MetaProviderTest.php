<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Domain;

use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Localization\LanguageService;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Domain\MetaProvider;

/**
 * meta comes from the live TCA: field types with the properties their showitem lists, the
 * validations, and the operators the rule table offers.
 */
final class MetaProviderTest extends TestCase
{
    /** @var array<string, mixed> */
    private array $tcaBackup = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tcaBackup = is_array($GLOBALS['TCA'] ?? null) ? $GLOBALS['TCA'] : [];
        $language = $this->createStub(LanguageService::class);
        $language->method('sL')->willReturnCallback(static fn(string $label): string => str_starts_with($label, 'LLL:') ? 'translated ' . substr($label, strrpos($label, ':') + 1) : $label);
        $GLOBALS['LANG'] = $language;
        $GLOBALS['TCA'] = [
            FormRepository::FIELD => [
                'palettes' => [
                    '1' => ['showitem' => 'sender_email, sender_name'],
                    '2' => ['showitem' => 'mandatory, mandatory_text, validation, validation_configuration'],
                    '43' => ['showitem' => 'css'],
                    '5' => ['showitem' => 'auto_marker, marker, own_marker_select'],
                ],
                'types' => [
                    'input' => ['showitem' => 'page, title, type, --palette--;Sender;1, --div--;Extended, --palette--;Validation;2, placeholder, --palette--;Layout;43, description, --palette--;Marker;5'],
                    'select' => ['showitem' => 'page, title, type, settings, multiselect, --palette--;Layout;43'],
                    'submit' => ['showitem' => 'page, title, type, --palette--;Layout;43'],
                ],
                'columns' => [
                    'type' => ['config' => ['items' => [
                        ['label' => 'LLL:EXT:powermail/Resources/Private/Language/locallang_db.xlf:type.spacer1', 'value' => '--div--'],
                        ['label' => 'LLL:EXT:powermail/Resources/Private/Language/locallang_db.xlf:type.0', 'value' => 'input'],
                        ['label' => 'LLL:EXT:powermail/Resources/Private/Language/locallang_db.xlf:type.2', 'value' => 'select'],
                        ['label' => 'LLL:EXT:powermail/Resources/Private/Language/locallang_db.xlf:type.5', 'value' => 'submit'],
                    ]]],
                    'validation' => ['config' => ['items' => [
                        ['label' => 'Please choose', 'value' => 0],
                        ['label' => '--div--', 'value' => '--div--'],
                        ['label' => 'Email', 'value' => 1],
                        ['label' => 'URL', 'value' => 2],
                    ]]],
                ],
            ],
            FormRepository::CONTAINER => ['columns' => []],
            FormRepository::CONDITION => ['columns' => ['target_field' => ['config' => ['itemsProcFuncValue' => 'input,select,submit']]]],
            FormRepository::RULE => ['columns' => [
                'start_field' => ['config' => ['itemsProcFuncValue' => 'input,select']],
                'ops' => ['config' => ['items' => [
                    ['label' => 'is set', 'value' => 0], ['label' => 'is', 'value' => 4], ['label' => '--div--', 'value' => '--div--'], ['label' => 'Jev', 'value' => 100],
                ]]],
            ]],
        ];
    }

    protected function tearDown(): void
    {
        $GLOBALS['TCA'] = $this->tcaBackup;
        unset($GLOBALS['LANG']);
        parent::tearDown();
    }

    #[Test]
    public function fieldTypesComeFromTheTypeItemsWithTheirShowitem(): void
    {
        $types = $this->provider()->fieldTypes(0);

        self::assertSame(['input', 'select', 'submit'], array_column($types, 'type'));
        self::assertSame('translated type.0', $types[0]['label']);
        self::assertSame(['label', 'senderEmail', 'senderName', 'required', 'requiredText', 'validation', 'validationValue', 'placeholder', 'css', 'description'], $types[0]['properties']);
        self::assertSame(['label', 'options', 'multiple', 'css'], $types[1]['properties']);
        self::assertSame(['label', 'css'], $types[2]['properties']);
        self::assertSame(['input', 'choice', 'other'], array_column($types, 'group'));
        self::assertSame([true, true, false], array_column($types, 'canBeSource'));
        self::assertSame([true, true, true], array_column($types, 'canBeTarget'));
    }

    #[Test]
    public function aTypeWithoutItsOwnShowitemOffersOnlyItsName(): void
    {
        self::assertSame(['label'], $this->provider()->properties($GLOBALS['TCA'][FormRepository::FIELD], 'friendlycaptcha'));
    }

    #[Test]
    public function validationsLeaveOutTheEmptyChoiceAndDividers(): void
    {
        self::assertSame([['key' => '1', 'label' => 'Email'], ['key' => '2', 'label' => 'URL']], $this->provider()->validations(0));
    }

    #[Test]
    public function operatorsAreThoseTheRuleTableOffers(): void
    {
        $operators = $this->provider()->operators();

        self::assertSame(['isSet', 'is', 'jevChoiceIs'], array_column($operators, 'key'));
        self::assertSame(['none', 'value', 'option'], array_column($operators, 'needs'));
    }

    #[Test]
    public function withoutPowermailCondThereAreNoOperators(): void
    {
        unset($GLOBALS['TCA'][FormRepository::CONDITION]);

        self::assertSame([], $this->provider()->operators());
        self::assertFalse($this->provider()->conditions()['available']);
    }

    #[Test]
    public function jevIsUnavailableWithoutItsColumns(): void
    {
        self::assertFalse($this->provider()->jevAvailable());
        self::assertSame(['available' => false, 'decisions' => []], $this->provider()->jev());
    }

    #[Test]
    public function identifiersReadAsLabels(): void
    {
        self::assertSame('Is bug', MetaProvider::humanize('is_bug'));
        self::assertSame('Urgency', MetaProvider::humanize('urgency'));
    }

    private function provider(): MetaProvider
    {
        return new MetaProvider(
            $this->createStub(LanguageServiceFactory::class),
            new FormRepository($this->createStub(ConnectionPool::class)),
            $this->createStub(ConnectionPool::class),
        );
    }
}
