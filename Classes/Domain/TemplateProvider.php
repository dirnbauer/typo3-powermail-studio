<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use Webconsulting\PowermailStudio\Configuration\Settings;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * What a new form starts from: one empty template always, and the six Desiderio form definitions
 * (contact, newsletter, callback, appointment, support, project) when Desiderio is installed.
 */
class TemplateProvider
{
    private const string DESIDERIO_DEFINITIONS = 'Webconsulting\\Desiderio\\Data\\PowermailDemoFormDefinitions';
    private const array SPAM_PROTECTION_TYPES = ['friendlycaptcha', 'captcha'];

    /** @var (\Closure(string): string)|null */
    private ?\Closure $label = null;

    /**
     * @param \Closure(string): string $label label key → text in the user's language
     */
    public function setLabels(\Closure $label): void
    {
        $this->label = $label;
    }

    /**
     * @return list<array{key: string, title: string, description: string, pages: int, fields: int}>
     */
    public function templates(): array
    {
        $templates = [];
        foreach ($this->definitions() as $key => $definition) {
            $fields = 0;
            foreach ($definition['pages'] as $page) {
                $fields += count($page['fields']);
            }
            $templates[] = [
                'key' => $key,
                'title' => $definition['title'],
                'description' => $definition['description'],
                'pages' => count($definition['pages']),
                'fields' => $fields,
            ];
        }

        return $templates;
    }

    public function has(string $key): bool
    {
        return isset($this->definitions()[$key]);
    }

    /**
     * A new, unsaved document from a template: every record "new", markers from the template.
     *
     * @param list<string> $availableTypes field types this installation offers
     *
     * @return array<string, mixed>
     */
    public function document(string $key, string $title, int $pid, Settings $settings, array $availableTypes): array
    {
        $definition = $this->definitions()[$key] ?? $this->definitions()['empty'];
        $pages = [];
        $counter = 0;
        foreach ($definition['pages'] as $pageIndex => $page) {
            $fields = [];
            foreach ($page['fields'] as $field) {
                $type = Cast::string($field['type'] ?? 'input');
                if (!in_array($type, $availableTypes, true)) {
                    continue;
                }
                if (!$settings->spamProtection && in_array($type, self::SPAM_PROTECTION_TYPES, true)) {
                    continue;
                }
                $fields[] = $this->field($field, ++$counter);
            }
            $pages[] = ['id' => 'new-page-' . ($pageIndex + 1), 'uid' => 0, 'title' => $page['title'], 'css' => '', 'fields' => $fields];
        }

        if ($settings->privacyCheckbox && $pages !== [] && in_array('check', $availableTypes, true)) {
            $pages = $this->withPrivacyCheckbox($pages, ++$counter);
        }

        return [
            'version' => 1,
            'hash' => '',
            'form' => ['uid' => 0, 'pid' => $pid, 'title' => $title, 'hidden' => false, 'note' => '', 'css' => ''],
            'pages' => $pages,
            'rules' => [],
            'delivery' => ['routing' => ['decision' => 0, 'question' => '']],
        ];
    }

    /**
     * @param list<array<string, mixed>> $pages
     *
     * @return list<array<string, mixed>>
     */
    private function withPrivacyCheckbox(array $pages, int $counter): array
    {
        $last = count($pages) - 1;
        if ($last < 0) {
            return $pages;
        }
        $fields = Cast::listOfMaps($pages[$last]['fields'] ?? []);
        foreach ($pages as $page) {
            foreach (Cast::listOfMaps($page['fields'] ?? []) as $field) {
                if (($field['marker'] ?? '') === 'privacy') {
                    return $pages;
                }
            }
        }
        $privacy = $this->field([
            'type' => 'check',
            'marker' => 'privacy',
            'title' => $this->label('template.privacy', 'Privacy'),
            'mandatory' => true,
            'options' => [[$this->label('template.privacyText', 'I agree that my data is processed to answer this request.'), '', 'accepted']],
        ], $counter);
        $position = count($fields);
        foreach ($fields as $index => $field) {
            if (($field['type'] ?? '') === 'submit') {
                $position = $index;
                break;
            }
        }
        array_splice($fields, $position, 0, [$privacy]);
        $pages[$last]['fields'] = $fields;

        return $pages;
    }

    /**
     * @param array<string, mixed> $definition
     *
     * @return array<string, mixed>
     */
    private function field(array $definition, int $counter): array
    {
        $options = [];
        foreach (Cast::list($definition['options'] ?? []) as $option) {
            $option = Cast::list($option);
            $label = Cast::string($option[0] ?? '');
            $options[] = ['label' => $label, 'value' => Cast::string($option[2] ?? $label), 'selected' => false];
        }
        $validation = Cast::int($definition['validation'] ?? 0);

        return [
            'id' => 'new-field-' . $counter,
            'uid' => 0,
            'type' => Cast::string($definition['type'] ?? 'input'),
            'label' => Cast::string($definition['title'] ?? $definition['titleEn'] ?? ''),
            'marker' => Cast::string($definition['marker'] ?? ''),
            'markerLocked' => false,
            'required' => Cast::bool($definition['mandatory'] ?? false),
            'requiredText' => '',
            'validation' => $validation === 0 ? '' : (string)$validation,
            'validationValue' => Cast::string($definition['validationConfiguration'] ?? ''),
            'placeholder' => Cast::string($definition['placeholderEn'] ?? ''),
            'prefill' => Cast::string($definition['prefill'] ?? ''),
            'description' => '',
            'options' => $options,
            'multiple' => false,
            'css' => '',
            'text' => Cast::string($definition['textEn'] ?? ''),
            'senderEmail' => Cast::bool($definition['sender_email'] ?? false),
            'senderName' => Cast::bool($definition['sender_name'] ?? false),
            'autocomplete' => Cast::string($definition['autocompleteToken'] ?? ''),
            'extra' => [],
        ];
    }

    /**
     * @return array<string, array{title: string, description: string, pages: list<array{title: string, fields: list<array<string, mixed>>}>}>
     */
    private function definitions(): array
    {
        $definitions = [
            'empty' => [
                'title' => $this->label('template.empty.title', 'Empty form'),
                'description' => $this->label('template.empty.description', 'One page with a send button.'),
                'pages' => [[
                    'title' => $this->label('template.page', 'Page 1'),
                    'fields' => [['type' => 'submit', 'marker' => 'submit', 'title' => $this->label('template.submit', 'Send')]],
                ]],
            ],
        ];
        if (!class_exists(self::DESIDERIO_DEFINITIONS)) {
            return $definitions;
        }
        foreach (Cast::listOfMaps(call_user_func([self::DESIDERIO_DEFINITIONS, 'demoForms'])) as $form) {
            $key = Cast::string($form['slug'] ?? '');
            if ($key === '' || $key === 'empty') {
                continue;
            }
            $pages = [];
            foreach (Cast::listOfMaps($form['pages'] ?? []) as $page) {
                $pages[] = [
                    'title' => Cast::string($page['titleEn'] ?? ''),
                    'fields' => Cast::listOfMaps($page['fields'] ?? []),
                ];
            }
            $definitions[$key] = [
                'title' => Cast::string($form['titleEn'] ?? $key),
                'description' => Cast::string($form['introEn'] ?? ''),
                'pages' => $pages,
            ];
        }

        return $definitions;
    }

    private function label(string $key, string $fallback): string
    {
        $text = $this->label === null ? '' : ($this->label)($key);

        return $text === '' ? $fallback : $text;
    }
}
