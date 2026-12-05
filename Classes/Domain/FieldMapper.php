<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use Webconsulting\PowermailStudio\Support\Cast;

/**
 * A Powermail field record ↔ a field of the document (spec 3.2).
 *
 * Columns the document names are mapped; every other editable column of the field table goes
 * into `extra` and comes back unchanged, so a property the interface does not know (a date
 * picker mode, a front-end user property, a newer Powermail's column) survives a save.
 */
final class FieldMapper
{
    /** document property → column */
    public const array COLUMNS = [
        'type' => 'type',
        'label' => 'title',
        'marker' => 'marker',
        'markerLocked' => 'own_marker_select',
        'required' => 'mandatory',
        'requiredText' => 'mandatory_text',
        'validation' => 'validation',
        'validationValue' => 'validation_configuration',
        'placeholder' => 'placeholder',
        'prefill' => 'prefill_value',
        'description' => 'description',
        'options' => 'settings',
        'multiple' => 'multiselect',
        'css' => 'css',
        'text' => 'text',
        'senderEmail' => 'sender_email',
        'senderName' => 'sender_name',
        'autocomplete' => 'autocomplete_token',
    ];

    /** Columns that belong to the record's identity, position or language: never in `extra`. */
    public const array SYSTEM_COLUMNS = [
        'uid', 'pid', 'tstamp', 'crdate', 'cruser_id', 'deleted', 'sorting', 'page', 'form',
        'sys_language_uid', 'l10n_parent', 'l10n_diffsource', 'l10n_source', 'l10n_state', 't3_origuid',
        't3ver_oid', 't3ver_wsid', 't3ver_state', 't3ver_stage', 't3ver_count', 't3ver_tstamp', 't3ver_move_id',
        'auto_marker',
    ];

    /**
     * @param array<string, mixed> $row
     * @param list<string>         $extraColumns editable columns of the table the document does not map
     *
     * @return array<string, mixed>
     */
    public function toField(array $row, array $extraColumns): array
    {
        $uid = Cast::int($row['uid'] ?? 0);
        $validation = Cast::int($row['validation'] ?? 0);
        $extra = [];
        foreach ($extraColumns as $column) {
            if (array_key_exists($column, $row)) {
                $extra[$column] = $row[$column];
            }
        }

        return [
            'id' => 'field-' . $uid,
            'uid' => $uid,
            'type' => Cast::string($row['type'] ?? ''),
            'label' => Cast::string($row['title'] ?? ''),
            'marker' => Cast::string($row['marker'] ?? ''),
            'markerLocked' => Cast::bool($row['own_marker_select'] ?? false),
            'required' => Cast::bool($row['mandatory'] ?? false),
            'requiredText' => Cast::string($row['mandatory_text'] ?? ''),
            'validation' => $validation === 0 ? '' : (string)$validation,
            'validationValue' => Cast::string($row['validation_configuration'] ?? ''),
            'placeholder' => Cast::string($row['placeholder'] ?? ''),
            'prefill' => Cast::string($row['prefill_value'] ?? ''),
            'description' => Cast::string($row['description'] ?? ''),
            'options' => self::decodeOptions(Cast::string($row['settings'] ?? '')),
            'multiple' => Cast::bool($row['multiselect'] ?? false),
            'css' => Cast::string($row['css'] ?? ''),
            'text' => Cast::string($row['text'] ?? ''),
            'senderEmail' => Cast::bool($row['sender_email'] ?? false),
            'senderName' => Cast::bool($row['sender_name'] ?? false),
            'autocomplete' => Cast::string($row['autocomplete_token'] ?? ''),
            'extra' => $extra,
        ];
    }

    /**
     * @param array<string, mixed> $field        a field of the document
     * @param list<string>         $extraColumns the columns `extra` may write
     *
     * @return array<string, int|string>
     */
    public function toColumns(array $field, array $extraColumns): array
    {
        $columns = [
            'type' => Cast::string($field['type'] ?? 'input'),
            'title' => trim(Cast::string($field['label'] ?? '')),
            'marker' => Cast::string($field['marker'] ?? ''),
            'own_marker_select' => Cast::bool($field['markerLocked'] ?? false) ? 1 : 0,
            'mandatory' => Cast::bool($field['required'] ?? false) ? 1 : 0,
            'mandatory_text' => Cast::string($field['requiredText'] ?? ''),
            'validation' => Cast::int($field['validation'] ?? 0),
            'validation_configuration' => Cast::string($field['validationValue'] ?? ''),
            'placeholder' => Cast::string($field['placeholder'] ?? ''),
            'prefill_value' => Cast::string($field['prefill'] ?? ''),
            'description' => Cast::string($field['description'] ?? ''),
            'settings' => self::encodeOptions(Cast::listOfMaps($field['options'] ?? [])),
            'multiselect' => Cast::bool($field['multiple'] ?? false) ? 1 : 0,
            'css' => Cast::string($field['css'] ?? ''),
            'text' => Cast::string($field['text'] ?? ''),
            'sender_email' => Cast::bool($field['senderEmail'] ?? false) ? 1 : 0,
            'sender_name' => Cast::bool($field['senderName'] ?? false) ? 1 : 0,
            'autocomplete_token' => Cast::string($field['autocomplete'] ?? ''),
        ];
        foreach (Cast::map($field['extra'] ?? []) as $column => $value) {
            if (in_array($column, $extraColumns, true) && (is_scalar($value) || $value === null)) {
                $columns[$column] = is_bool($value) ? (int)$value : (is_float($value) ? (string)$value : ($value ?? ''));
            }
        }

        return $columns;
    }

    /**
     * Powermail's option lines: "label", "label|value" or "label|value|*" (preselected).
     *
     * @return list<array{label: string, value: string, selected: bool}>
     */
    public static function decodeOptions(string $settings): array
    {
        $options = [];
        foreach (preg_split('/\r\n|\r|\n/', $settings) ?: [] as $line) {
            if (trim($line) === '') {
                continue;
            }
            $parts = explode('|', $line);
            $label = trim($parts[0]);
            $options[] = [
                'label' => $label,
                'value' => count($parts) > 1 ? trim($parts[1]) : $label,
                'selected' => count($parts) > 2 && trim($parts[2]) === '*',
            ];
        }

        return $options;
    }

    /**
     * @param list<array<string, mixed>> $options
     */
    public static function encodeOptions(array $options): string
    {
        $lines = [];
        foreach ($options as $option) {
            $label = str_replace(["\r", "\n", '|'], ' ', trim(Cast::string($option['label'] ?? '')));
            $value = str_replace(["\r", "\n", '|'], ' ', trim(Cast::string($option['value'] ?? $label)));
            $selected = Cast::bool($option['selected'] ?? false);
            if ($selected) {
                $lines[] = $label . '|' . $value . '|*';
            } elseif ($value === $label) {
                $lines[] = $label;
            } else {
                $lines[] = $label . '|' . $value;
            }
        }

        return implode("\n", $lines);
    }
}
