<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Functional\Domain;

use PHPUnit\Framework\Attributes\Test;
use Webconsulting\PowermailStudio\Configuration\Settings;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Domain\FormValidator;
use Webconsulting\PowermailStudio\Domain\FormWriter;
use Webconsulting\PowermailStudio\Domain\TemplateProvider;
use Webconsulting\PowermailStudio\Tests\Functional\PowermailStudioTestCase;

/**
 * FormWriter against real Powermail and powermail_cond TCA: everything goes through DataHandler.
 */
final class FormWriterTest extends PowermailStudioTestCase
{
    #[Test]
    public function aFormIsCreatedFromTheEmptyTemplate(): void
    {
        $uid = $this->create('empty', 'Fresh');

        $document = $this->document($uid);
        self::assertSame('Fresh', $document['form']['title']);
        self::assertSame(2, $document['form']['pid']);
        self::assertCount(1, $document['pages']);
        self::assertSame(['submit'], array_column($document['pages'][0]['fields'], 'type'));
        self::assertSame([], $document['rules']);
        self::assertNull($this->get(FormRepository::class)->findContainer($uid), 'no container without a rule');
    }

    #[Test]
    public function aFormIsCreatedFromADesiderioTemplate(): void
    {
        $templates = $this->get(TemplateProvider::class);
        if (!$templates->has('contact')) {
            self::markTestSkipped('Desiderio is not installed, so there is no contact template.');
        }
        $uid = $this->create('contact', 'Contact us');

        $fields = $this->document($uid)['pages'][0]['fields'];
        // friendlycaptcha is a type this test instance does not have (its TSconfig is not loaded).
        self::assertSame(['name', 'email', 'phone', 'team_size', 'topic', 'message', 'submit'], array_column($fields, 'marker'));
        self::assertTrue($fields[1]['senderEmail']);
        self::assertSame('1', $fields[1]['validation']);
        self::assertSame('general', $fields[4]['options'][1]['value']);
    }

    #[Test]
    public function fieldsAreAddedReorderedAndRemoved(): void
    {
        $document = $this->document(12);
        $fields = &$document['pages'][0]['fields'];
        // [message, submit] → [phone (new), submit, message] without… then remove message
        array_unshift($fields, self::newField('new-field-1', 'input', 'Phone number', ''));
        $message = $fields[1];
        $fields = [$fields[0], $fields[2], $message];
        unset($fields);
        $this->save($document, 12);

        $rows = $this->rows(FormRepository::FIELD, ['page' => 24]);
        self::assertSame(['Phone number', 'Send', 'Message'], array_column($rows, 'title'));
        self::assertSame('phone_number', $rows[0]['marker'], 'the marker is made from the label when the document has none');

        $document = $this->document(12);
        array_pop($document['pages'][0]['fields']);
        $this->save($document, 12);

        self::assertSame(['Phone number', 'Send'], array_column($this->rows(FormRepository::FIELD, ['page' => 24]), 'title'));
        self::assertNull($this->row(FormRepository::FIELD, 35), 'the removed field is deleted');
    }

    #[Test]
    public function fieldsMoveBetweenPagesAndPagesAreAddedAndRemoved(): void
    {
        $document = $this->document(12);
        $document['pages'][] = ['id' => 'new-page-1', 'uid' => 0, 'title' => 'Step two', 'css' => '', 'fields' => [array_pop($document['pages'][0]['fields'])]];
        $this->save($document, 12);

        $pages = $this->rows(FormRepository::PAGE, ['form' => 12]);
        self::assertSame(['Contact', 'Step two'], array_column($pages, 'title'));
        self::assertSame(['Send'], array_column($this->rows(FormRepository::FIELD, ['page' => (int)$pages[1]['uid']]), 'title'));

        $document = $this->document(12);
        $document['pages'][0]['fields'][] = array_pop($document['pages'][1]['fields']);
        array_pop($document['pages']);
        $this->save($document, 12);

        self::assertSame(['Contact'], array_column($this->rows(FormRepository::PAGE, ['form' => 12]), 'title'));
        self::assertSame(['Message', 'Send'], array_column($this->rows(FormRepository::FIELD, ['page' => 24]), 'title'), 'the field survived its page');
    }

    #[Test]
    public function rulesAreAddedChangedAndRemovedWithTheirContainer(): void
    {
        $repository = $this->get(FormRepository::class);
        $document = $this->document(12);
        array_splice($document['pages'][0]['fields'], 1, 0, [
            self::newField('new-choice', 'radio', 'Call me back', 'callback', ['options' => [['label' => 'Yes', 'value' => 'yes', 'selected' => false], ['label' => 'No', 'value' => 'no', 'selected' => false]]]),
            self::newField('new-phone', 'input', 'Phone', 'phone'),
        ]);
        $document['rules'][] = [
            'id' => 'new-rule', 'uid' => 0, 'title' => '', 'action' => 'show', 'target' => ['kind' => 'field', 'id' => 'new-phone'], 'match' => 'all',
            'when' => [['id' => 'new-when', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'new-choice'], 'operator' => 'is', 'value' => 'yes', 'compareField' => null]],
        ];
        $this->save($document, 12);

        $container = $repository->findContainer(12);
        self::assertIsArray($container, 'the first rule creates the container');
        $conditions = $this->rows(FormRepository::CONDITION, ['conditioncontainer' => (int)$container['uid']]);
        self::assertCount(1, $conditions);
        $fields = $this->rows(FormRepository::FIELD, ['page' => 24]);
        $phone = (int)$fields[2]['uid'];
        $choice = (int)$fields[1]['uid'];
        self::assertSame((string)$phone, (string)$conditions[0]['target_field'], 'the reference to a field of the same save is resolved');
        self::assertSame('Show Phone when Call me back is yes', $conditions[0]['title'], 'an empty title becomes the sentence');
        $rules = $this->rows(FormRepository::RULE, ['conditions' => (int)$conditions[0]['uid']]);
        self::assertSame([$choice, 4, 'yes'], [(int)$rules[0]['start_field'], (int)$rules[0]['ops'], $rules[0]['cond_string']]);

        $document = $this->document(12);
        self::assertSame('', $document['rules'][0]['title'], 'the generated title reads as no title');
        $document['rules'][0]['action'] = 'hide';
        $document['rules'][0]['target'] = ['kind' => 'page', 'id' => 'page-24'];
        $document['rules'][0]['when'][0]['operator'] = 'isNot';
        $document['rules'][0]['when'][] = ['id' => 'new-when-2', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'field-35'], 'operator' => 'isSet', 'value' => '', 'compareField' => null];
        $document['rules'][0]['match'] = 'any';
        $this->save($document, 12);

        $condition = $this->rows(FormRepository::CONDITION, ['conditioncontainer' => (int)$container['uid']])[0];
        self::assertSame(['fieldset:24', 0, 'OR'], [$condition['target_field'], (int)$condition['actions'], $condition['conjunction']]);
        $rules = $this->rows(FormRepository::RULE, ['conditions' => (int)$condition['uid']]);
        self::assertSame([[5, 'yes'], [0, '']], array_map(static fn(array $rule): array => [(int)$rule['ops'], $rule['cond_string']], $rules));

        $document = $this->document(12);
        array_pop($document['rules'][0]['when']);
        $this->save($document, 12);
        self::assertCount(1, $this->rows(FormRepository::RULE, ['conditions' => (int)$condition['uid']]), 'a removed condition of a rule is deleted');

        $document = $this->document(12);
        $document['rules'] = [];
        $this->save($document, 12);
        self::assertNull($repository->findContainer(12), 'the last rule takes the container with it');
        self::assertNull($this->row(FormRepository::CONDITION, (int)$condition['uid']));
    }

    #[Test]
    public function deletingAFieldARuleReadsKeepsTheRuleAndTheValidatorSaysSo(): void
    {
        $document = $this->document(10);
        array_splice($document['pages'][0]['fields'], 2, 1); // Topic, read by the rule
        $problems = $this->get(FormValidator::class)->validate($document, $this->reader()->validationMeta(2));
        self::assertSame([['rule.source.missing', 'when-70']], array_map(static fn(array $p): array => [$p['code'], $p['at']['id']], $problems));

        // Written anyway (as the writer would, were the check skipped): the rule is not dropped.
        $this->save($document, 10);
        self::assertNull($this->row(FormRepository::FIELD, 32));
        $rule = $this->row(FormRepository::RULE, 70);
        self::assertIsArray($rule, 'the rule stays');
        self::assertSame(32, (int)$rule['start_field'], 'and still names the field it read');
        $reread = $this->document(10);
        self::assertSame('field-32', $reread['rules'][0]['when'][0]['source']['id']);
        self::assertSame(['rule.source.missing'], array_column($this->get(FormValidator::class)->validate($reread, $this->reader()->validationMeta(2)), 'code'));
    }

    #[Test]
    public function translationsFollowAddedMovedAndRemovedFields(): void
    {
        $document = $this->document(10);
        // Page 1: [Name, Email, Topic] → [Email, Invoice (moved from page 2), Topic, Company (new)]; Name removed.
        $page1 = &$document['pages'][0]['fields'];
        $page2 = &$document['pages'][1]['fields'];
        $invoice = array_shift($page2);
        $page1 = [$page1[1], $invoice, $page1[2], self::newField('new-company', 'input', 'Company', 'company')];
        unset($page1, $page2);
        $document['pages'][] = ['id' => 'new-page', 'uid' => 0, 'title' => 'Extra', 'css' => '', 'fields' => [self::newField('new-note', 'textarea', 'Note', 'note')]];
        $this->save($document, 10);

        // German page 22 mirrors page 20: the moved translation kept its text, the new field is localized.
        $german = $this->rows(FormRepository::FIELD, ['page' => 22]);
        $defaults = $this->rows(FormRepository::FIELD, ['page' => 20]);
        self::assertSame(array_map('intval', array_column($defaults, 'uid')), array_map('intval', array_column($german, 'l10n_parent')), 'translations in the order of their originals');
        self::assertSame('Rechnungsnummer', $german[1]['title'], 'the moved field kept its translation');
        self::assertSame(43, (int)$german[1]['uid']);
        self::assertSame(1, (int)$german[3]['sys_language_uid']);
        self::assertNull($this->row(FormRepository::FIELD, 40), 'the translation of the removed field went with it');
        self::assertSame(['Senden'], array_column($this->rows(FormRepository::FIELD, ['page' => 23]), 'title'));

        $newPage = $this->rows(FormRepository::PAGE, ['form' => 10])[2];
        $germanPages = $this->rows(FormRepository::PAGE, ['form' => 11]);
        self::assertSame([20, 21, (int)$newPage['uid']], array_map('intval', array_column($germanPages, 'l10n_parent')), 'the new page is localized into the German form');
        self::assertCount(1, $this->rows(FormRepository::FIELD, ['page' => (int)$germanPages[2]['uid']]), 'with its field');

        $languages = $this->document(10)['form']['languages'];
        self::assertSame([['id' => 1, 'title' => 'Deutsch', 'form' => 11, 'complete' => true]], $languages);
    }

    #[Test]
    public function aFormIsDuplicatedWithItsRules(): void
    {
        $writer = $this->get(FormWriter::class);
        $state = $this->reader()->state(10);
        self::assertNotNull($state);
        $copy = $writer->duplicate($state, 'Support (copy)');

        $document = $this->document($copy);
        self::assertSame('Support (copy)', $document['form']['title']);
        self::assertSame(['Request', 'Details'], array_column($document['pages'], 'title'));
        self::assertCount(1, $document['rules']);
        $copiedFields = array_merge(...array_map(static fn(array $page): array => array_column($page['fields'], 'id'), $document['pages']));
        self::assertContains($document['rules'][0]['target']['id'], $copiedFields, 'the copied rule shows a field of the copy');
        self::assertContains($document['rules'][0]['when'][0]['source']['id'], $copiedFields, 'and reads a field of the copy');
        self::assertSame([], FormValidator::hasErrors($this->get(FormValidator::class)->validate($document, $this->reader()->validationMeta(2))) ? ['errors'] : []);
        self::assertSame($copy, (int)($this->get(FormRepository::class)->findContainer($copy)['form'] ?? 0));
    }

    #[Test]
    public function rulesOfAFormOnAStandardPageAreKeptInTheFormsFolder(): void
    {
        // Page 3 is a standard page: Powermail's records may live there, powermail_cond's may not.
        $types = array_column($this->reader()->validationMeta(3)['fieldTypes'], 'type');
        $document = $this->get(TemplateProvider::class)->document('empty', 'On a page', 3, new Settings(storagePid: 2), $types);
        array_unshift($document['pages'][0]['fields'], self::newField('new-a', 'input', 'A', 'a'), self::newField('new-b', 'input', 'B', 'b'));
        $document['rules'][] = [
            'id' => 'new-rule', 'uid' => 0, 'title' => '', 'action' => 'show', 'target' => ['kind' => 'field', 'id' => 'new-b'], 'match' => 'all',
            'when' => [['id' => 'new-when', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'new-a'], 'operator' => 'isSet', 'value' => '', 'compareField' => null]],
        ];
        $uid = $this->get(FormWriter::class)->save($document, null, 3);

        self::assertSame(3, (int)($this->row(FormRepository::FORM, $uid)['pid'] ?? 0));
        $container = $this->get(FormRepository::class)->findContainer($uid);
        self::assertIsArray($container);
        self::assertSame(2, (int)$container['pid'], 'the container is in the folder for forms');
        self::assertSame([2], array_map(static fn(array $c): int => (int)$c['pid'], $this->rows(FormRepository::CONDITION, ['conditioncontainer' => (int)$container['uid']])));
        self::assertCount(1, $this->document($uid)['rules']);
    }

    #[Test]
    public function aContainerOnAStandardPageMovesToTheFormsFolderWhenRulesAreAdded(): void
    {
        // As the lab's seeded forms have it: form, container and conditions on a standard page.
        foreach ([FormRepository::FORM => 12, FormRepository::PAGE => 24, FormRepository::FIELD => 35] as $table => $uid) {
            $this->getConnectionPool()->getConnectionForTable($table)->update($table, ['pid' => 3], ['uid' => $uid]);
        }
        $this->getConnectionPool()->getConnectionForTable(FormRepository::FIELD)->update(FormRepository::FIELD, ['pid' => 3], ['uid' => 36]);
        $this->getConnectionPool()->getConnectionForTable(FormRepository::CONTAINER)->insert(FormRepository::CONTAINER, ['uid' => 51, 'pid' => 3, 'form' => 12, 'title' => 'Contact']);

        $document = $this->document(12);
        $document['rules'][] = [
            'id' => 'new-rule', 'uid' => 0, 'title' => '', 'action' => 'hide', 'target' => ['kind' => 'field', 'id' => 'field-36'], 'match' => 'all',
            'when' => [['id' => 'new-when', 'uid' => 0, 'source' => ['kind' => 'field', 'id' => 'field-35'], 'operator' => 'isNotSet', 'value' => '', 'compareField' => null]],
        ];
        $this->save($document, 12);

        self::assertSame(2, (int)($this->row(FormRepository::CONTAINER, 51)['pid'] ?? 0), 'moved to the folder');
        $conditions = $this->rows(FormRepository::CONDITION, ['conditioncontainer' => 51]);
        self::assertSame([2], array_map(static fn(array $c): int => (int)$c['pid'], $conditions));
        self::assertSame([2], array_map(static fn(array $r): int => (int)$r['pid'], $this->rows(FormRepository::RULE, ['conditions' => (int)$conditions[0]['uid']])));
    }

    private function create(string $template, string $title): int
    {
        $types = array_column($this->reader()->validationMeta(2)['fieldTypes'], 'type');
        $document = $this->get(TemplateProvider::class)->document($template, $title, 2, new Settings(storagePid: 2), $types);

        return $this->get(FormWriter::class)->save($document, null, 2);
    }

    /**
     * @param array<string, mixed> $document
     */
    private function save(array $document, int $formUid): void
    {
        $state = $this->reader()->state($formUid);
        self::assertNotNull($state);
        $this->get(FormWriter::class)->save($document, $state, $state->pid());
    }
}
