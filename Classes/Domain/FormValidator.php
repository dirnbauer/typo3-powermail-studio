<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use Webconsulting\PowermailStudio\Support\Cast;

/**
 * What is wrong with a document (spec 3.4). The same codes, places and severities as the
 * interface's rules.js `problems()`, so a problem the editor saw before saving is the one the
 * server names; `save` refuses on any error.
 *
 * `meta` is the server's own (field types, operators, Jev decisions), never the one the
 * request carried.
 */
final class FormValidator
{
    /**
     * @param array<string, mixed>                          $document
     * @param array<string, mixed>                          $meta     fieldTypes, operators, jev
     * @param (\Closure(string, list<string>): string)|null $message  problem code and arguments → text
     *
     * @return list<array{code: string, severity: string, message: string, at: array{kind: string, id: string}}>
     */
    public function validate(array $document, array $meta, ?\Closure $message = null): array
    {
        $message ??= static fn(string $code, array $arguments): string => $code;
        $found = [];
        $add = static function (string $code, string $severity, string $kind, string $id, array $arguments = []) use (&$found, $message): void {
            $found[] = [
                'code' => $code,
                'severity' => $severity,
                'message' => $message($code, array_values(array_map(Cast::string(...), $arguments))),
                'at' => ['kind' => $kind, 'id' => $id],
            ];
        };

        $typesWithOptions = [];
        foreach (Cast::listOfMaps($meta['fieldTypes'] ?? []) as $type) {
            if (in_array('options', Cast::list($type['properties'] ?? []), true)) {
                $typesWithOptions[Cast::string($type['type'] ?? '')] = true;
            }
        }
        $needs = [];
        foreach (Cast::listOfMaps($meta['operators'] ?? []) as $operator) {
            $needs[Cast::string($operator['key'] ?? '')] = Cast::string($operator['needs'] ?? '');
        }
        $jev = Cast::map($meta['jev'] ?? []);
        $jevAvailable = Cast::bool($jev['available'] ?? false);
        $jevQuestions = [];
        foreach (Cast::listOfMaps($jev['decisions'] ?? []) as $decision) {
            foreach (Cast::listOfMaps($decision['questions'] ?? []) as $question) {
                $jevQuestions[Cast::int($decision['uid'] ?? 0) . ':' . Cast::string($question['id'] ?? '')] = true;
            }
        }

        $form = Cast::map($document['form'] ?? []);
        if (trim(Cast::string($form['title'] ?? '')) === '') {
            $add('title.empty', 'error', 'form', 'form');
        }

        // field id → page index; page id → page index; page id → its field ids
        $fieldPage = [];
        $pageIndex = [];
        $pageFields = [];
        $markers = [];
        $hasSenderEmail = false;
        $pages = Cast::listOfMaps($document['pages'] ?? []);
        foreach ($pages as $index => $page) {
            $pageId = Cast::string($page['id'] ?? '');
            $pageIndex[$pageId] = $index;
            $pageFields[$pageId] = [];
            if (trim(Cast::string($page['title'] ?? '')) === '') {
                $add('title.empty', 'error', 'page', $pageId);
            }
            foreach (Cast::listOfMaps($page['fields'] ?? []) as $field) {
                $fieldId = Cast::string($field['id'] ?? '');
                $fieldPage[$fieldId] = $index;
                $pageFields[$pageId][] = $fieldId;
                if (trim(Cast::string($field['label'] ?? '')) === '') {
                    $add('title.empty', 'error', 'field', $fieldId);
                }
                $markers[Cast::string($field['marker'] ?? '')][] = $fieldId;
                if (isset($typesWithOptions[Cast::string($field['type'] ?? '')]) && Cast::list($field['options'] ?? []) === []) {
                    $add('options.empty', 'error', 'field', $fieldId);
                }
                $hasSenderEmail = $hasSenderEmail || Cast::bool($field['senderEmail'] ?? false);
            }
        }
        foreach ($markers as $marker => $ids) {
            foreach (array_slice($ids, 1) as $id) {
                $add('marker.duplicate', 'error', 'field', $id, [(string)$marker]);
            }
        }
        $lastPage = $pages === [] ? null : $pages[array_key_last($pages)];
        if ($lastPage !== null) {
            $hasSubmit = false;
            foreach (Cast::listOfMaps($lastPage['fields'] ?? []) as $field) {
                $hasSubmit = $hasSubmit || ($field['type'] ?? '') === 'submit';
            }
            if (!$hasSubmit) {
                $add('submit.missing', 'warning', 'page', Cast::string($lastPage['id'] ?? ''));
            }
        }
        if (!$hasSenderEmail) {
            $add('sender.missing', 'warning', 'form', 'form');
        }

        $rules = Cast::listOfMaps($document['rules'] ?? []);
        $targetFieldsOf = static function (array $target) use ($fieldPage, $pageFields): array {
            $id = Cast::string($target['id'] ?? '');
            if (($target['kind'] ?? 'field') === 'page') {
                return $pageFields[$id] ?? [];
            }

            return isset($fieldPage[$id]) ? [$id] : [];
        };
        $cycles = $this->rulesInCycles($rules, $targetFieldsOf);

        foreach ($rules as $rule) {
            $ruleId = Cast::string($rule['id'] ?? '');
            $target = Cast::map($rule['target'] ?? []);
            $targetId = Cast::string($target['id'] ?? '');
            $targetIsPage = ($target['kind'] ?? 'field') === 'page';
            $targetFields = $targetFieldsOf($target);
            $targetExists = $targetIsPage ? isset($pageIndex[$targetId]) : $targetFields !== [];
            if (!$targetExists) {
                $add('rule.target.missing', 'error', 'rule', $ruleId);
            }
            $targetPage = $targetIsPage ? ($pageIndex[$targetId] ?? -1) : ($fieldPage[$targetId] ?? -1);

            foreach (Cast::listOfMaps($rule['when'] ?? []) as $when) {
                $whenId = Cast::string($when['id'] ?? '');
                $operator = Cast::string($when['operator'] ?? '');
                $need = $needs[$operator] ?? Operators::needs($operator);
                $source = Cast::map($when['source'] ?? []);
                if (($source['kind'] ?? 'field') === 'jev') {
                    if (!$jevAvailable) {
                        $add('jev.unavailable', 'error', 'when', $whenId);
                    } elseif (!isset($jevQuestions[Cast::int($source['decision'] ?? 0) . ':' . Cast::string($source['question'] ?? '')])) {
                        $add('rule.source.missing', 'error', 'when', $whenId);
                    }
                } else {
                    $sourceId = Cast::string($source['id'] ?? '');
                    if (!isset($fieldPage[$sourceId])) {
                        $add('rule.source.missing', 'error', 'when', $whenId);
                    } elseif (in_array($sourceId, $targetFields, true)) {
                        $add('rule.self', 'error', 'when', $whenId);
                    } elseif ($targetExists && $fieldPage[$sourceId] > $targetPage) {
                        $add('rule.later', 'warning', 'when', $whenId);
                    }
                }

                $value = trim(Cast::string($when['value'] ?? ''));
                if ($need === 'field') {
                    $compare = $when['compareField'] ?? null;
                    if (!is_string($compare) || !isset($fieldPage[$compare])) {
                        $add('rule.value.missing', 'error', 'when', $whenId);
                    }
                } elseif ($need !== 'none' && $need !== null && $value === '') {
                    $add('rule.value.missing', 'error', 'when', $whenId);
                } elseif ($need === 'number' && preg_match('/^-?\d+([.,]\d+)?$/', $value) !== 1) {
                    $add('rule.value.missing', 'error', 'when', $whenId);
                }
            }

            if (isset($cycles[$ruleId])) {
                $add('rule.cycle', 'error', 'rule', $ruleId);
            }
        }

        // Two rules on one target that pull in opposite directions.
        $byTarget = [];
        foreach ($rules as $rule) {
            $target = Cast::map($rule['target'] ?? []);
            $byTarget[Cast::string($target['kind'] ?? 'field') . ':' . Cast::string($target['id'] ?? '')][] = $rule;
        }
        foreach ($byTarget as $group) {
            $actions = array_map(static fn(array $rule): string => Cast::string($rule['action'] ?? 'show'), $group);
            if (in_array('show', $actions, true) && in_array('hide', $actions, true)) {
                foreach ($group as $rule) {
                    $add('rule.conflict', 'warning', 'rule', Cast::string($rule['id'] ?? ''));
                }
            }
        }

        return $found;
    }

    /**
     * @param list<array<string, mixed>>                  $problems
     */
    public static function hasErrors(array $problems): bool
    {
        foreach ($problems as $problem) {
            if (($problem['severity'] ?? '') === 'error') {
                return true;
            }
        }

        return false;
    }

    /**
     * Rules that show or hide each other's sources in a circle (powermail_cond would loop until
     * its limit).
     *
     * @param list<array<string, mixed>>                     $rules
     * @param \Closure(array<string, mixed>): list<string>   $targetFieldsOf
     *
     * @return array<string, true> rule ids
     */
    private function rulesInCycles(array $rules, \Closure $targetFieldsOf): array
    {
        $actedOnBy = [];
        foreach ($rules as $index => $rule) {
            foreach ($targetFieldsOf(Cast::map($rule['target'] ?? [])) as $fieldId) {
                $actedOnBy[$fieldId][] = $index;
            }
        }
        $dependsOn = [];
        foreach ($rules as $index => $rule) {
            $next = [];
            foreach (Cast::listOfMaps($rule['when'] ?? []) as $when) {
                $source = Cast::map($when['source'] ?? []);
                $ids = [];
                if (($source['kind'] ?? 'field') === 'field') {
                    $ids[] = Cast::string($source['id'] ?? '');
                }
                if (is_string($when['compareField'] ?? null)) {
                    $ids[] = $when['compareField'];
                }
                foreach ($ids as $id) {
                    foreach ($actedOnBy[$id] ?? [] as $other) {
                        $next[$other] = true;
                    }
                }
            }
            $dependsOn[$index] = array_keys($next);
        }

        $inCycle = [];
        foreach (array_keys($rules) as $start) {
            $seen = [];
            $stack = $dependsOn[$start];
            while ($stack !== []) {
                $current = array_pop($stack);
                if ($current === $start) {
                    $inCycle[Cast::string($rules[$start]['id'] ?? '')] = true;
                    break;
                }
                if (isset($seen[$current])) {
                    continue;
                }
                $seen[$current] = true;
                array_push($stack, ...$dependsOn[$current]);
            }
        }

        return $inCycle;
    }
}
