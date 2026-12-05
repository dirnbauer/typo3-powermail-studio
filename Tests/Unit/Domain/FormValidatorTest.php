<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Unit\Domain;

use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;
use Webconsulting\PowermailStudio\Domain\FormValidator;
use Webconsulting\PowermailStudio\Domain\Operators;

/**
 * One test per problem code of spec 3.4, on top of a document without problems.
 */
final class FormValidatorTest extends TestCase
{
    #[Test]
    public function aSoundDocumentHasNoProblems(): void
    {
        self::assertSame([], $this->validate(self::document()));
    }

    #[Test]
    public function titleEmpty(): void
    {
        $document = self::document();
        $document['form']['title'] = ' ';
        $document['pages'][0]['title'] = '';
        $document['pages'][0]['fields'][0]['label'] = '';

        $problems = $this->codes($document);
        self::assertSame([['title.empty', 'error', 'form', 'form'], ['title.empty', 'error', 'page', 'page-1'], ['title.empty', 'error', 'field', 'field-1']], $problems);
    }

    #[Test]
    public function markerDuplicate(): void
    {
        $document = self::document();
        $document['pages'][0]['fields'][1]['marker'] = 'name';

        self::assertSame([['marker.duplicate', 'error', 'field', 'field-2']], $this->codes($document));
        self::assertSame(['name'], $this->arguments, 'the message names the marker');
    }

    #[Test]
    public function optionsEmpty(): void
    {
        $document = self::document();
        $document['pages'][0]['fields'][2]['options'] = [];

        self::assertSame([['options.empty', 'error', 'field', 'field-3']], $this->codes($document));
    }

    #[Test]
    public function ruleTargetMissing(): void
    {
        $document = self::document();
        $document['rules'][0]['target']['id'] = 'field-99';

        self::assertSame([['rule.target.missing', 'error', 'rule', 'rule-1']], $this->codes($document));
    }

    #[Test]
    public function ruleSourceMissing(): void
    {
        $document = self::document();
        array_splice($document['pages'][0]['fields'], 2, 1);

        self::assertSame([['rule.source.missing', 'error', 'when', 'when-1']], $this->codes($document));
    }

    #[Test]
    public function ruleValueMissing(): void
    {
        $document = self::document();
        $document['rules'][0]['when'][0]['value'] = '';
        $document['rules'][0]['when'][] = ['id' => 'when-2', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'field-1'], 'operator' => 'greaterThan', 'value' => 'many', 'compareField' => null];
        $document['rules'][0]['when'][] = ['id' => 'when-3', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'field-1'], 'operator' => 'containsField', 'value' => '', 'compareField' => null];

        self::assertSame([
            ['rule.value.missing', 'error', 'when', 'when-1'],
            ['rule.value.missing', 'error', 'when', 'when-2'],
            ['rule.value.missing', 'error', 'when', 'when-3'],
        ], $this->codes($document));
    }

    #[Test]
    public function ruleSelf(): void
    {
        $document = self::document();
        $document['rules'][0]['target']['id'] = 'field-3';

        // A rule that reads its own target is also the smallest circle, as in the interface's rules.js.
        self::assertSame([['rule.self', 'error', 'when', 'when-1'], ['rule.cycle', 'error', 'rule', 'rule-1']], $this->codes($document));
    }

    #[Test]
    public function ruleLater(): void
    {
        $document = self::document();
        $document['rules'][0]['target'] = ['kind' => 'field', 'id' => 'field-1'];
        $document['rules'][0]['when'][0]['source']['id'] = 'field-5';
        $document['rules'][0]['when'][0]['operator'] = 'isSet';
        $document['rules'][0]['when'][0]['value'] = '';

        self::assertSame([['rule.later', 'warning', 'when', 'when-1']], $this->codes($document));
    }

    #[Test]
    public function ruleConflict(): void
    {
        $document = self::document();
        $hide = $document['rules'][0];
        $hide['id'] = 'rule-2';
        $hide['action'] = 'hide';
        $hide['when'][0]['id'] = 'when-2';
        $document['rules'][] = $hide;

        self::assertSame([['rule.conflict', 'warning', 'rule', 'rule-1'], ['rule.conflict', 'warning', 'rule', 'rule-2']], $this->codes($document));
    }

    #[Test]
    public function ruleCycle(): void
    {
        $document = self::document();
        // field-4 is shown by field-3 (rule-1); now field-3 is shown by field-4.
        $document['rules'][] = [
            'id' => 'rule-2', 'uid' => 0, 'title' => '', 'action' => 'show', 'target' => ['kind' => 'field', 'id' => 'field-3'], 'match' => 'all',
            'when' => [['id' => 'when-2', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'field-4'], 'operator' => 'isSet', 'value' => '', 'compareField' => null]],
        ];

        self::assertSame([['rule.cycle', 'error', 'rule', 'rule-1'], ['rule.cycle', 'error', 'rule', 'rule-2']], $this->codes($document));
    }

    #[Test]
    public function submitMissing(): void
    {
        $document = self::document();
        array_pop($document['pages'][1]['fields']);

        self::assertSame([['submit.missing', 'warning', 'page', 'page-2']], $this->codes($document));
    }

    #[Test]
    public function senderMissing(): void
    {
        $document = self::document();
        $document['pages'][0]['fields'][1]['senderEmail'] = false;

        self::assertSame([['sender.missing', 'warning', 'form', 'form']], $this->codes($document));
    }

    #[Test]
    public function jevUnavailable(): void
    {
        $document = self::document();
        $document['rules'][0]['when'][0] = ['id' => 'when-1', 'uid' => 0, 'source' => ['kind' => 'jev', 'decision' => 293, 'question' => 'urgency'], 'operator' => 'jevChoiceIs', 'value' => 'high', 'compareField' => null];

        self::assertSame([['jev.unavailable', 'error', 'when', 'when-1']], $this->codes($document, false));
        self::assertSame([], $this->codes($document, true), 'with webcon_jev and the question, the rule is sound');
        $document['rules'][0]['when'][0]['source']['question'] = 'gone';
        self::assertSame([['rule.source.missing', 'error', 'when', 'when-1']], $this->codes($document, true));
    }

    #[Test]
    public function errorsAreToldApartFromWarnings(): void
    {
        self::assertFalse(FormValidator::hasErrors([['severity' => 'warning']]));
        self::assertTrue(FormValidator::hasErrors([['severity' => 'warning'], ['severity' => 'error']]));
    }

    /** @var list<string> */
    private array $arguments = [];

    /**
     * @param array<string, mixed> $document
     *
     * @return list<array{string, string, string, string}>
     */
    private function codes(array $document, bool $jev = false): array
    {
        return array_map(
            static fn(array $problem): array => [$problem['code'], $problem['severity'], $problem['at']['kind'], $problem['at']['id']],
            $this->validate($document, $jev),
        );
    }

    /**
     * @param array<string, mixed> $document
     *
     * @return list<array{code: string, severity: string, message: string, at: array{kind: string, id: string}}>
     */
    private function validate(array $document, bool $jev = false): array
    {
        return (new FormValidator())->validate($document, self::meta($jev), function (string $code, array $arguments): string {
            if ($arguments !== []) {
                $this->arguments = $arguments;
            }

            return $code;
        });
    }

    /**
     * @return array<string, mixed>
     */
    private static function meta(bool $jev): array
    {
        $operators = [];
        foreach (Operators::ALL as $key => $definition) {
            if ($jev || !Operators::isJev($key)) {
                $operators[] = ['key' => $key] + $definition;
            }
        }

        return [
            'fieldTypes' => [
                ['type' => 'input', 'properties' => ['label']],
                ['type' => 'select', 'properties' => ['label', 'options']],
                ['type' => 'radio', 'properties' => ['label', 'options']],
                ['type' => 'submit', 'properties' => ['label']],
            ],
            'operators' => $operators,
            'jev' => [
                'available' => $jev,
                'decisions' => $jev ? [['uid' => 293, 'title' => 'Triage', 'questions' => [['id' => 'urgency', 'type' => 'choice', 'options' => [['id' => 'high']]]]]] : [],
            ],
        ];
    }

    /**
     * Two pages; "Topic" (select) on page 1 shows "Invoice" on page 1.
     *
     * @return array<string, mixed>
     */
    private static function document(): array
    {
        $field = static fn(int $n, string $type, string $label, string $marker, array $more = []): array => $more + [
            'id' => 'field-' . $n, 'uid' => $n, 'type' => $type, 'label' => $label, 'marker' => $marker, 'options' => [], 'senderEmail' => false,
        ];

        return [
            'form' => ['uid' => 1, 'title' => 'Support'],
            'pages' => [
                ['id' => 'page-1', 'uid' => 1, 'title' => 'Request', 'fields' => [
                    $field(1, 'input', 'Name', 'name'),
                    $field(2, 'input', 'Email', 'email', ['senderEmail' => true]),
                    $field(3, 'select', 'Topic', 'topic', ['options' => [['label' => 'Billing', 'value' => 'billing', 'selected' => false]]]),
                    $field(4, 'input', 'Invoice', 'invoice'),
                ]],
                ['id' => 'page-2', 'uid' => 2, 'title' => 'Details', 'fields' => [
                    $field(5, 'input', 'Details', 'details'),
                    $field(6, 'submit', 'Send', 'submit'),
                ]],
            ],
            'rules' => [
                [
                    'id' => 'rule-1', 'uid' => 1, 'title' => '', 'action' => 'show', 'target' => ['kind' => 'field', 'id' => 'field-4'], 'match' => 'all',
                    'when' => [['id' => 'when-1', 'uid' => 1, 'source' => ['kind' => 'field', 'id' => 'field-3'], 'operator' => 'is', 'value' => 'billing', 'compareField' => null]],
                ],
            ],
        ];
    }
}
