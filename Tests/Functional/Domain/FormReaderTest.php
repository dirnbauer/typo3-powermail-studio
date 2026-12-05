<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Functional\Domain;

use PHPUnit\Framework\Attributes\Test;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Tests\Functional\PowermailStudioTestCase;

final class FormReaderTest extends PowermailStudioTestCase
{
    #[Test]
    public function everyFormOfTheFixtureLoads(): void
    {
        $repository = $this->get(FormRepository::class);
        $uids = array_map(static fn(array $form): int => (int)$form['uid'], $repository->findDefaultForms());
        sort($uids);
        self::assertSame([10, 12], $uids, 'the default-language forms');

        foreach ($uids as $uid) {
            $document = $this->document($uid);
            self::assertSame(1, $document['version']);
            self::assertSame($uid, $document['form']['uid']);
            self::assertMatchesRegularExpression('/^[0-9a-f]{40}$/', $document['hash']);
            self::assertNotSame([], $document['pages']);
            self::assertNotSame([], $document['meta']['fieldTypes']);
        }
        self::assertNull($this->reader()->document(11), 'a translation is not a form of its own');
    }

    #[Test]
    public function aFormReadsAsTheContractDescribesIt(): void
    {
        $document = $this->document(10);

        self::assertSame(['page-20', 'page-21'], array_column($document['pages'], 'id'));
        self::assertSame(['name', 'email', 'topic'], array_column($document['pages'][0]['fields'], 'marker'));
        self::assertSame([['label' => 'Billing', 'value' => 'billing', 'selected' => false], ['label' => 'Other', 'value' => 'other', 'selected' => false]], $document['pages'][0]['fields'][2]['options']);
        self::assertTrue($document['pages'][0]['fields'][1]['senderEmail']);
        self::assertSame([[
            'id' => 'rule-60',
            'uid' => 60,
            'title' => 'Show the invoice number for billing',
            'action' => 'show',
            'target' => ['kind' => 'field', 'id' => 'field-33'],
            'match' => 'all',
            'when' => [['id' => 'when-70', 'uid' => 70, 'source' => ['kind' => 'field', 'id' => 'field-32'], 'operator' => 'is', 'value' => 'billing', 'compareField' => null]],
        ]], $document['rules']);
        self::assertSame([['id' => 1, 'title' => 'Deutsch', 'form' => 11, 'complete' => true]], $document['form']['languages']);
        self::assertSame([80, 81], array_column($document['form']['usage'], 'content'), 'the German plugin names the translation');
        self::assertSame(['Support', 'Support DE'], array_column($document['form']['usage'], 'pageTitle'));
        self::assertSame(['count' => 0, 'last' => 0], $document['form']['mails']);
        self::assertNull($document['form']['lockedBy']);
        self::assertSame(['decision' => 0, 'question' => ''], $document['delivery']['routing']);
        self::assertTrue($document['meta']['conditions']['available']);
        self::assertSame(['edit' => true, 'delete' => true, 'rules' => true, 'settings' => true], $document['meta']['permissions']);
        self::assertStringContainsString('powermail_studio_token=', $document['meta']['preview']['url']);
    }

    #[Test]
    public function theHashOnlyChangesWithTheRecords(): void
    {
        $first = $this->document(12)['hash'];
        self::assertSame($first, $this->document(12)['hash']);

        $this->getConnectionPool()->getConnectionForTable(FormRepository::FIELD)->update(FormRepository::FIELD, ['title' => 'Your message'], ['uid' => 35]);
        self::assertNotSame($first, $this->document(12)['hash']);
    }

    #[Test]
    public function aSummaryCountsWhatTheOverviewShows(): void
    {
        $summary = $this->reader()->summary(10);
        self::assertIsArray($summary);
        self::assertSame(2, $summary['pages']);
        self::assertSame(5, $summary['fields']);
        self::assertSame(1, $summary['rules']);
        self::assertFalse($summary['jev']);
        self::assertSame(['pid' => 2, 'title' => 'Forms'], $summary['location']);
    }
}
