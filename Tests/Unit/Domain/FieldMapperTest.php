<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Domain;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Webconsulting\PowermailStudio\Domain\FieldMapper;
use Webconsulting\PowermailStudio\Domain\FormWriter;

final class FieldMapperTest extends TestCase
{
    #[Test]
    public function aFieldRecordRoundTrips(): void
    {
        $row = [
            'uid' => 9003, 'pid' => 712, 'page' => 3001, 'type' => 'select', 'title' => 'Topic', 'marker' => 'topic', 'own_marker_select' => 0,
            'mandatory' => 1, 'mandatory_text' => 'Please choose', 'validation' => 0, 'validation_configuration' => '', 'placeholder' => '',
            'prefill_value' => '', 'description' => 'What is it about?', 'settings' => "Please select|\nBilling|billing|*\nOther", 'multiselect' => 0,
            'css' => 'layout1', 'text' => '', 'sender_email' => 0, 'sender_name' => 0, 'autocomplete_token' => '',
            'datepicker_settings' => 'date', 'feuser_value' => 'email', 'hidden' => 0,
        ];
        $mapper = new FieldMapper();
        $extra = ['datepicker_settings', 'feuser_value', 'hidden'];

        $field = $mapper->toField($row, $extra);
        self::assertSame('field-9003', $field['id']);
        self::assertTrue($field['required']);
        self::assertSame([
            ['label' => 'Please select', 'value' => '', 'selected' => false],
            ['label' => 'Billing', 'value' => 'billing', 'selected' => true],
            ['label' => 'Other', 'value' => 'Other', 'selected' => false],
        ], $field['options']);
        self::assertSame(['datepicker_settings' => 'date', 'feuser_value' => 'email', 'hidden' => 0], $field['extra']);

        $columns = $mapper->toColumns($field, $extra);
        foreach ($columns as $column => $value) {
            self::assertEquals($row[$column], $value, $column);
        }
    }

    #[Test]
    public function extraWritesOnlyColumnsItMay(): void
    {
        $columns = (new FieldMapper())->toColumns(['type' => 'input', 'label' => 'A', 'extra' => ['pid' => 1, 'uid' => 7, 'feuser_value' => 'name']], ['feuser_value']);

        self::assertArrayNotHasKey('pid', $columns);
        self::assertArrayNotHasKey('uid', $columns);
        self::assertSame('name', $columns['feuser_value']);
    }

    /**
     * @return array<string, array{string, list<string>, string}>
     */
    public static function markers(): array
    {
        return [
            'plain' => ['Invoice number', [], 'invoice_number'],
            'umlauts' => ['Größe & Gewicht', [], 'groesse_gewicht'],
            'accents' => ['Café crème', [], 'cafe_creme'],
            'leading digit' => ['1st choice', [], 'field_1st_choice'],
            'nothing usable' => ['???', [], 'field'],
            'taken' => ['Email', ['email', 'email_02'], 'email_03'],
        ];
    }

    /**
     * @param list<string> $taken
     */
    #[Test]
    #[DataProvider('markers')]
    public function markersAreMadeLikeTheInterfaceMakesThem(string $label, array $taken, string $expected): void
    {
        self::assertSame($expected, FormWriter::markerFromLabel($label, $taken));
    }
}
