<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Domain;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Webconsulting\PowermailStudio\Domain\Operators;
use Webconsulting\PowermailStudio\Domain\RuleMapper;

/**
 * Document → records → document gives the same document (spec 3.3), for all 16 operators and
 * both kinds of target.
 */
final class RuleMapperTest extends TestCase
{
    /**
     * @return \Generator<string, array{string, string}>
     */
    public static function operatorsAndTargets(): \Generator
    {
        foreach (array_keys(Operators::ALL) as $operator) {
            foreach (['field', 'page'] as $targetKind) {
                yield $operator . ' → ' . $targetKind => [$operator, $targetKind];
            }
        }
    }

    #[Test]
    public function sixteenOperatorsAreKnown(): void
    {
        self::assertCount(16, Operators::ALL);
        self::assertSame([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 100, 101, 102, 103, 104, 105], array_values(array_map(static fn(array $o): int => $o['ops'], Operators::ALL)));
    }

    #[Test]
    #[DataProvider('operatorsAndTargets')]
    public function roundTripKeepsTheRule(string $operator, string $targetKind): void
    {
        $rule = self::rule($operator, $targetKind);
        $mapper = new RuleMapper();

        $records = $mapper->toRecords(
            $rule,
            static fn(string $id): int => (int)substr($id, strlen('field-')),
            static fn(string $id): int => (int)substr($id, strlen('page-')),
            static fn(array $when): int => 9001,
            $rule['title'],
            true,
        );

        $condition = $records['condition'] + ['uid' => 77];
        $ruleRows = [];
        foreach ($records['rules'] as $record) {
            $ruleRows[] = $record['columns'] + ['uid' => $record['uid']];
        }
        $back = $mapper->toRule(
            $condition,
            $ruleRows,
            static fn(int $uid): string => 'field-' . $uid,
            static fn(int $uid): string => 'page-' . $uid,
        );

        self::assertSame($rule, $back);
    }

    #[Test]
    #[DataProvider('operatorsAndTargets')]
    public function recordsUsePowermailCondColumns(string $operator, string $targetKind): void
    {
        $records = (new RuleMapper())->toRecords(
            self::rule($operator, $targetKind),
            static fn(string $id): int => (int)substr($id, strlen('field-')),
            static fn(string $id): int => (int)substr($id, strlen('page-')),
            static fn(array $when): int => 9001,
            'T',
            true,
        );

        self::assertSame($targetKind === 'page' ? 'fieldset:3002' : '9004', $records['condition']['target_field']);
        self::assertSame(1, $records['condition']['actions']);
        self::assertSame('OR', $records['condition']['conjunction']);
        $columns = $records['rules'][0]['columns'];
        self::assertSame(Operators::ops($operator), $columns['ops']);
        if (Operators::isJev($operator)) {
            self::assertSame(9001, $columns['start_field'], 'a Jev rule is attached to a field of the form');
            self::assertSame(293, $columns['tx_webconjev_decision']);
            self::assertSame('urgency', $columns['tx_webconjev_question']);
        } else {
            self::assertSame(9003, $columns['start_field']);
        }
    }

    #[Test]
    public function hideAndAllMapToZeroAndAnd(): void
    {
        $rule = self::rule('isSet', 'field');
        $rule['action'] = 'hide';
        $rule['match'] = 'all';
        $records = (new RuleMapper())->toRecords($rule, static fn(string $id): int => 1, static fn(string $id): int => 1, static fn(array $when): int => 1, '', false);

        self::assertSame(0, $records['condition']['actions']);
        self::assertSame('AND', $records['condition']['conjunction']);
        self::assertArrayNotHasKey('tx_webconjev_decision', $records['rules'][0]['columns'], 'no Jev columns without webcon_jev');
    }

    #[Test]
    public function unknownOperatorIsKeptAsItIs(): void
    {
        $mapper = new RuleMapper();
        $when = $mapper->toWhen(['uid' => 5, 'ops' => 150, 'start_field' => 12, 'cond_string' => 'x'], static fn(int $uid): string => 'field-' . $uid);
        self::assertSame('ops:150', $when['operator']);

        $records = $mapper->toRecords(
            ['action' => 'show', 'target' => ['kind' => 'field', 'id' => 'field-1'], 'match' => 'all', 'when' => [$when]],
            static fn(string $id): int => (int)substr($id, 6),
            static fn(string $id): int => 0,
            static fn(array $w): int => 0,
            '',
            false,
        );
        self::assertSame(150, $records['rules'][0]['columns']['ops']);
    }

    #[Test]
    public function thresholdsReadAsTyped(): void
    {
        self::assertSame('2', RuleMapper::formatNumber(2.0));
        self::assertSame('0.6', RuleMapper::formatNumber(0.6));
        self::assertSame('1.25', RuleMapper::formatNumber(1.25));
    }

    /**
     * @return array<string, mixed>
     */
    private static function rule(string $operator, string $targetKind): array
    {
        $needs = Operators::needs($operator);
        if (Operators::isJev($operator)) {
            $source = ['kind' => 'jev', 'decision' => 293, 'question' => 'urgency'];
            $value = $needs === 'number' ? '0.8' : 'high';
        } else {
            $source = ['kind' => 'field', 'id' => 'field-9003'];
            $value = match ($needs) {
                'value' => 'billing',
                'number' => '42',
                default => '',
            };
        }

        return [
            'id' => 'rule-77',
            'uid' => 77,
            'title' => 'Show it',
            'action' => 'show',
            'target' => $targetKind === 'page' ? ['kind' => 'page', 'id' => 'page-3002'] : ['kind' => 'field', 'id' => 'field-9004'],
            'match' => 'any',
            'when' => [
                [
                    'id' => 'when-201',
                    'uid' => 201,
                    'source' => $source,
                    'operator' => $operator,
                    'value' => $value,
                    'compareField' => $needs === 'field' ? 'field-9002' : null,
                ],
            ],
        ];
    }
}
