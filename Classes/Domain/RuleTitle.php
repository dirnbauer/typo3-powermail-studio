<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use Webconsulting\PowermailStudio\Support\Cast;

/**
 * The title a condition record gets when the rule has none: its sentence, as the list module
 * shows it ("Show Phone number when Call me back is filled in"). Reading a record back, a title
 * that equals the sentence is reported as empty, so the document stays "generated".
 */
final class RuleTitle
{
    private const int MAX_LENGTH = 255;

    /**
     * @param array<string, mixed> $rule
     * @param array<string, mixed> $document
     */
    public static function sentence(array $rule, array $document): string
    {
        $labels = [];
        $pageTitles = [];
        foreach (Cast::listOfMaps($document['pages'] ?? []) as $page) {
            $pageTitles[Cast::string($page['id'] ?? '')] = Cast::string($page['title'] ?? '');
            foreach (Cast::listOfMaps($page['fields'] ?? []) as $field) {
                $labels[Cast::string($field['id'] ?? '')] = Cast::string($field['label'] ?? '');
            }
        }
        $target = Cast::map($rule['target'] ?? []);
        $targetId = Cast::string($target['id'] ?? '');
        $words = [($rule['action'] ?? 'show') === 'hide' ? 'Hide' : 'Show'];
        $words[] = ($target['kind'] ?? 'field') === 'page'
            ? 'page ' . ($pageTitles[$targetId] ?? '…')
            : ($labels[$targetId] ?? '…');

        $whens = Cast::listOfMaps($rule['when'] ?? []);
        if ($whens === []) {
            $words[] = 'always';
        } else {
            $words[] = 'when';
            foreach ($whens as $index => $when) {
                if ($index > 0) {
                    $words[] = ($rule['match'] ?? 'all') === 'any' ? 'or' : 'and';
                }
                $source = Cast::map($when['source'] ?? []);
                $operator = Cast::string($when['operator'] ?? '');
                if (($source['kind'] ?? 'field') === 'jev') {
                    $words[] = 'Jev ' . MetaProvider::humanize(Cast::string($source['question'] ?? ''));
                } else {
                    $words[] = $labels[Cast::string($source['id'] ?? '')] ?? '…';
                }
                $words[] = Operators::ALL[$operator]['label'] ?? $operator;
                $needs = Operators::needs($operator);
                if ($needs === 'field') {
                    $compare = $when['compareField'] ?? null;
                    $words[] = is_string($compare) ? ($labels[$compare] ?? '…') : '…';
                } elseif ($needs !== 'none') {
                    $words[] = Cast::string($when['value'] ?? '');
                }
            }
        }
        $sentence = trim(preg_replace('/\s+/', ' ', implode(' ', $words)) ?? '');

        return mb_strlen($sentence) > self::MAX_LENGTH ? mb_substr($sentence, 0, self::MAX_LENGTH - 1) . '…' : $sentence;
    }
}
