<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain\Model;

use Webconsulting\PowermailStudio\Support\Cast;

/**
 * The default-language records one form is made of, as they are in the database now.
 */
final readonly class FormState
{
    /**
     * @param array<string, mixed>                    $form
     * @param list<array<string, mixed>>              $pages      in order
     * @param array<int, list<array<string, mixed>>>  $fields     by page uid, in order
     * @param array<string, mixed>|null               $container
     * @param list<array<string, mixed>>              $conditions in order
     * @param array<int, list<array<string, mixed>>>  $rules      by condition uid, in order
     */
    public function __construct(
        public array $form,
        public array $pages,
        public array $fields,
        public ?array $container,
        public array $conditions,
        public array $rules,
    ) {}

    public function uid(): int
    {
        return Cast::int($this->form['uid'] ?? 0);
    }

    public function pid(): int
    {
        return Cast::int($this->form['pid'] ?? 0);
    }

    /**
     * @return array<int, array<string, mixed>> every field by uid
     */
    public function fieldsByUid(): array
    {
        $byUid = [];
        foreach ($this->fields as $fields) {
            foreach ($fields as $field) {
                $byUid[Cast::int($field['uid'] ?? 0)] = $field;
            }
        }

        return $byUid;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function pagesByUid(): array
    {
        $byUid = [];
        foreach ($this->pages as $page) {
            $byUid[Cast::int($page['uid'] ?? 0)] = $page;
        }

        return $byUid;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function conditionsByUid(): array
    {
        $byUid = [];
        foreach ($this->conditions as $condition) {
            $byUid[Cast::int($condition['uid'] ?? 0)] = $condition;
        }

        return $byUid;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function rulesByUid(): array
    {
        $byUid = [];
        foreach ($this->rules as $rules) {
            foreach ($rules as $rule) {
                $byUid[Cast::int($rule['uid'] ?? 0)] = $rule;
            }
        }

        return $byUid;
    }

    /**
     * What the document's `hash` is made of: every record of the form, in order.
     */
    public function hash(): string
    {
        return sha1((string)json_encode([
            'form' => $this->form,
            'pages' => $this->pages,
            'fields' => $this->fields,
            'container' => $this->container,
            'conditions' => $this->conditions,
            'rules' => $this->rules,
        ], JSON_PARTIAL_OUTPUT_ON_ERROR));
    }
}
