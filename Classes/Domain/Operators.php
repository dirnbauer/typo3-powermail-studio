<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

/**
 * The rule operators of the contract (spec section 3.3): document key ↔ powermail_cond `ops`.
 *
 * 0–9 are powermail_cond's own, 100–105 the ones webcon_jev registers through the
 * EvaluateRuleEvent seam. Which of them an installation offers is read from the live TCA by
 * {@see MetaProvider}; this table only says what each one means.
 */
final class Operators
{
    /** @var array<string, array{ops: int, needs: string, group: string, label: string}> */
    public const array ALL = [
        'isSet' => ['ops' => 0, 'needs' => 'none', 'group' => 'state', 'label' => 'is filled in'],
        'isNotSet' => ['ops' => 1, 'needs' => 'none', 'group' => 'state', 'label' => 'is empty'],
        'contains' => ['ops' => 2, 'needs' => 'value', 'group' => 'value', 'label' => 'contains'],
        'containsNot' => ['ops' => 3, 'needs' => 'value', 'group' => 'value', 'label' => 'does not contain'],
        'is' => ['ops' => 4, 'needs' => 'value', 'group' => 'value', 'label' => 'is'],
        'isNot' => ['ops' => 5, 'needs' => 'value', 'group' => 'value', 'label' => 'is not'],
        'greaterThan' => ['ops' => 6, 'needs' => 'number', 'group' => 'value', 'label' => 'is greater than'],
        'lessThan' => ['ops' => 7, 'needs' => 'number', 'group' => 'value', 'label' => 'is less than'],
        'containsField' => ['ops' => 8, 'needs' => 'field', 'group' => 'field', 'label' => 'contains the value of'],
        'containsFieldNot' => ['ops' => 9, 'needs' => 'field', 'group' => 'field', 'label' => 'does not contain the value of'],
        'jevChoiceIs' => ['ops' => 100, 'needs' => 'option', 'group' => 'jev', 'label' => 'with'],
        'jevChoiceIsNot' => ['ops' => 101, 'needs' => 'option', 'group' => 'jev', 'label' => 'not with'],
        'jevScoreAtLeast' => ['ops' => 102, 'needs' => 'number', 'group' => 'jev', 'label' => 'at least'],
        'jevScoreBelow' => ['ops' => 103, 'needs' => 'number', 'group' => 'jev', 'label' => 'below'],
        'jevLikelihoodAbove' => ['ops' => 104, 'needs' => 'number', 'group' => 'jev', 'label' => 'at least'],
        'jevLikelihoodBelow' => ['ops' => 105, 'needs' => 'number', 'group' => 'jev', 'label' => 'below'],
    ];

    public static function ops(string $key): ?int
    {
        return self::ALL[$key]['ops'] ?? null;
    }

    public static function keyFor(int $ops): ?string
    {
        foreach (self::ALL as $key => $definition) {
            if ($definition['ops'] === $ops) {
                return $key;
            }
        }

        return null;
    }

    public static function needs(string $key): ?string
    {
        return self::ALL[$key]['needs'] ?? null;
    }

    public static function isJev(string $key): bool
    {
        return (self::ALL[$key]['group'] ?? '') === 'jev';
    }

    /** Jev operators that compare a number (score, likelihood) rather than an option id. */
    public static function isJevNumeric(string $key): bool
    {
        return self::isJev($key) && self::needs($key) === 'number';
    }
}
