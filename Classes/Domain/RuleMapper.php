<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use Webconsulting\PowermailStudio\Support\Cast;

/**
 * One rule of the document ↔ one powermail_cond condition with its rule records (spec 3.3).
 *
 *   action show/hide        ↔ condition.actions 1/0
 *   target field / page     ↔ condition.target_field "<field uid>" / "fieldset:<page uid>"
 *   match all / any         ↔ condition.conjunction AND / OR
 *   when[]                  ↔ rule records: start_field, ops, cond_string, equal_field and,
 *                             for Jev, tx_webconjev_decision/_question/_expect/_threshold
 *
 * References are handed in and out through callbacks, so the mapper works for saved records
 * (uids) and for records that only exist in the same save (DataHandler "NEW…" ids) alike. An
 * operator this class does not know is kept as "ops:<n>" and written back unchanged.
 */
final class RuleMapper
{
    public const string FIELDSET_PREFIX = 'fieldset:';

    /**
     * @param array<string, mixed>       $condition condition row
     * @param list<array<string, mixed>> $rules     its rule rows, in order
     * @param \Closure(int): string      $fieldId   field uid → client id
     * @param \Closure(int): string      $pageId    page uid → client id
     *
     * @return array<string, mixed>
     */
    public function toRule(array $condition, array $rules, \Closure $fieldId, \Closure $pageId): array
    {
        $uid = Cast::int($condition['uid'] ?? 0);
        $targetField = trim(Cast::string($condition['target_field'] ?? ''));
        if (str_starts_with($targetField, self::FIELDSET_PREFIX)) {
            $target = ['kind' => 'page', 'id' => $pageId((int)substr($targetField, strlen(self::FIELDSET_PREFIX)))];
        } else {
            $target = ['kind' => 'field', 'id' => Cast::int($targetField) > 0 ? $fieldId(Cast::int($targetField)) : ''];
        }

        return [
            'id' => 'rule-' . $uid,
            'uid' => $uid,
            'title' => Cast::string($condition['title'] ?? ''),
            'action' => Cast::int($condition['actions'] ?? 0) === 1 ? 'show' : 'hide',
            'target' => $target,
            'match' => strtoupper(trim(Cast::string($condition['conjunction'] ?? ''))) === 'OR' ? 'any' : 'all',
            'when' => array_map(fn(array $rule): array => $this->toWhen($rule, $fieldId), $rules),
        ];
    }

    /**
     * @param array<string, mixed>  $rule
     * @param \Closure(int): string $fieldId
     *
     * @return array<string, mixed>
     */
    public function toWhen(array $rule, \Closure $fieldId): array
    {
        $uid = Cast::int($rule['uid'] ?? 0);
        $ops = Cast::int($rule['ops'] ?? 0);
        $key = Operators::keyFor($ops) ?? 'ops:' . $ops;
        $when = [
            'id' => 'when-' . $uid,
            'uid' => $uid,
            'source' => ['kind' => 'field', 'id' => ''],
            'operator' => $key,
            'value' => '',
            'compareField' => null,
        ];

        if (Operators::isJev($key)) {
            $when['source'] = [
                'kind' => 'jev',
                'decision' => Cast::int($rule['tx_webconjev_decision'] ?? 0),
                'question' => Cast::string($rule['tx_webconjev_question'] ?? ''),
            ];
            $when['value'] = Operators::isJevNumeric($key)
                ? self::formatNumber(Cast::float($rule['tx_webconjev_threshold'] ?? 0))
                : Cast::string($rule['tx_webconjev_expect'] ?? '');

            return $when;
        }

        $startField = Cast::int($rule['start_field'] ?? 0);
        $when['source'] = ['kind' => 'field', 'id' => $startField > 0 ? $fieldId($startField) : ''];
        $needs = Operators::needs($key);
        if ($needs === 'field') {
            $equalField = Cast::int($rule['equal_field'] ?? 0);
            $when['compareField'] = $equalField > 0 ? $fieldId($equalField) : null;
        } elseif ($needs !== 'none') {
            $when['value'] = Cast::string($rule['cond_string'] ?? '');
        }

        return $when;
    }

    /**
     * @param array<string, mixed>                    $rule          a rule of the document
     * @param \Closure(string): (int|string)          $fieldRef      client id → uid or "NEW…" (0 when unknown)
     * @param \Closure(string): (int|string)          $pageRef       client id → uid or "NEW…" (0 when unknown)
     * @param \Closure(array<string, mixed>): (int|string) $jevStartField the field a Jev rule is attached to
     *
     * @return array{condition: array<string, int|string>, rules: list<array{id: string, uid: int, columns: array<string, int|string|float>}>}
     */
    public function toRecords(array $rule, \Closure $fieldRef, \Closure $pageRef, \Closure $jevStartField, string $title, bool $jevColumns): array
    {
        $target = Cast::map($rule['target'] ?? []);
        $targetId = Cast::string($target['id'] ?? '');
        if (($target['kind'] ?? 'field') === 'page') {
            $reference = $pageRef($targetId);
            $targetField = $reference === 0 ? '' : self::FIELDSET_PREFIX . $reference;
        } else {
            $reference = $fieldRef($targetId);
            $targetField = $reference === 0 ? '' : (string)$reference;
        }

        $records = [];
        foreach (Cast::listOfMaps($rule['when'] ?? []) as $when) {
            $records[] = [
                'id' => Cast::string($when['id'] ?? ''),
                'uid' => Cast::int($when['uid'] ?? 0),
                'columns' => $this->ruleColumns($when, $fieldRef, $jevStartField, $jevColumns),
            ];
        }

        return [
            'condition' => [
                'title' => $title,
                'target_field' => $targetField,
                'actions' => ($rule['action'] ?? 'show') === 'hide' ? 0 : 1,
                'conjunction' => ($rule['match'] ?? 'all') === 'any' ? 'OR' : 'AND',
            ],
            'rules' => $records,
        ];
    }

    /**
     * @param array<string, mixed>                         $when
     * @param \Closure(string): (int|string)               $fieldRef
     * @param \Closure(array<string, mixed>): (int|string) $jevStartField
     *
     * @return array<string, int|string|float>
     */
    private function ruleColumns(array $when, \Closure $fieldRef, \Closure $jevStartField, bool $jevColumns): array
    {
        $key = Cast::string($when['operator'] ?? '');
        $ops = Operators::ops($key) ?? (str_starts_with($key, 'ops:') ? Cast::int(substr($key, 4)) : 0);
        $source = Cast::map($when['source'] ?? []);
        $value = Cast::string($when['value'] ?? '');

        if (Operators::isJev($key)) {
            $columns = [
                'start_field' => $jevStartField($when),
                'ops' => $ops,
                'cond_string' => '',
                'equal_field' => 0,
            ];
            if ($jevColumns) {
                $columns['tx_webconjev_decision'] = Cast::int($source['decision'] ?? 0);
                $columns['tx_webconjev_question'] = Cast::string($source['question'] ?? '');
                if (Operators::isJevNumeric($key)) {
                    $columns['tx_webconjev_expect'] = '';
                    $columns['tx_webconjev_threshold'] = Cast::float($value);
                } else {
                    // A choice rule's own likelihood threshold is not part of the sentence: it keeps
                    // what the record has (or the column default for a new rule).
                    $columns['tx_webconjev_expect'] = $value;
                }
            }

            return $columns;
        }

        $needs = Operators::needs($key);
        $compare = $needs === 'field' && is_string($when['compareField'] ?? null) ? $fieldRef(Cast::string($when['compareField'])) : 0;
        $columns = [
            'start_field' => $fieldRef(Cast::string($source['id'] ?? '')),
            'ops' => $ops,
            'cond_string' => $needs === 'field' || $needs === 'none' ? '' : $value,
            'equal_field' => $compare,
        ];
        if ($jevColumns) {
            $columns['tx_webconjev_decision'] = 0;
            $columns['tx_webconjev_question'] = '';
            $columns['tx_webconjev_expect'] = '';
        }

        return $columns;
    }

    /** 2.0 → "2", 0.60 → "0.6": a threshold as an editor would type it. */
    public static function formatNumber(float $number): string
    {
        $formatted = rtrim(rtrim(number_format($number, 6, '.', ''), '0'), '.');

        return $formatted === '-0' ? '0' : $formatted;
    }
}
