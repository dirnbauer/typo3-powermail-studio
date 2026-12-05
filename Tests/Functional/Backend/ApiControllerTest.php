<?php

declare(strict_types=1);

namespace Webconsulting\WebconForms\Tests\Functional\Backend;

use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\Site\SiteFinder;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use Webconsulting\WebconForms\Backend\Controller\ApiController;
use Webconsulting\WebconForms\Domain\FormRepository;
use Webconsulting\WebconForms\Tests\Functional\FormStudioTestCase;

/**
 * The endpoints' answers that the interface relies on: 409 with the current document, 409 with
 * the usage, 423 with the lock holder, 400 with the problems.
 */
final class ApiControllerTest extends FormStudioTestCase
{
    #[Test]
    public function listShowsTheSiteAndItsForms(): void
    {
        $body = self::json($this->api()->listAction($this->request([], ['site' => 'test'])));

        self::assertSame('test', $body['site']['identifier']);
        self::assertSame(2, $body['settings']['storagePid']);
        self::assertSame(['2' => 'Forms'], $body['settings']['titles']);
        self::assertSame([10, 12], array_map('intval', array_column($body['forms'], 'uid')));
        self::assertSame('empty', $body['templates'][0]['key']);
        self::assertTrue($body['permissions']['create']);
    }

    #[Test]
    public function aConcurrentChangeIsAConflict(): void
    {
        $document = self::json($this->api()->getAction($this->request([], ['form' => '12'])));
        $document['form']['title'] = 'Mine';

        // Someone else renames the form in the list module meanwhile.
        $dataHandler = GeneralUtility::makeInstance(DataHandler::class);
        $dataHandler->start([FormRepository::FORM => [12 => ['title' => 'Theirs']]], []);
        $dataHandler->process_datamap();

        $response = $this->api()->saveAction($this->request($document, ['baseHash' => $document['hash']]));
        self::assertSame(409, $response->getStatusCode());
        $body = self::json($response);
        self::assertSame('conflict', $body['error']['code']);
        self::assertSame('Theirs', $body['document']['form']['title'], 'the answer carries the form as it is now');
        self::assertSame('Theirs', $this->row(FormRepository::FORM, 12)['title'] ?? null, 'nothing was written');

        $document['hash'] = $body['document']['hash'];
        $saved = $this->api()->saveAction($this->request($document, ['baseHash' => $body['document']['hash']]));
        self::assertSame(200, $saved->getStatusCode());
        self::assertSame('Mine', self::json($saved)['document']['form']['title']);
    }

    #[Test]
    public function aDocumentWithErrorsIsRefusedWithItsProblems(): void
    {
        $document = self::json($this->api()->getAction($this->request([], ['form' => '10'])));
        array_splice($document['pages'][0]['fields'], 2, 1);

        $response = $this->api()->saveAction($this->request($document, ['baseHash' => $document['hash']]));
        self::assertSame(400, $response->getStatusCode());
        self::assertSame(['rule.source.missing'], array_column(self::json($response)['problems'], 'code'));
        self::assertIsArray($this->row(FormRepository::FIELD, 32), 'nothing was written');

        $validated = self::json($this->api()->validateAction($this->request($document)));
        self::assertSame(['rule.source.missing'], array_column($validated['problems'], 'code'));
    }

    #[Test]
    public function deletingAFormInUseNeedsConfirmation(): void
    {
        $response = $this->api()->deleteAction($this->request(['form' => 10, 'confirmUsage' => false]));
        self::assertSame(409, $response->getStatusCode());
        $body = self::json($response);
        self::assertSame('inUse', $body['error']['code']);
        self::assertSame([80, 81], array_column($body['usage'], 'content'));
        self::assertIsArray($this->row(FormRepository::FORM, 10));

        $response = $this->api()->deleteAction($this->request(['form' => 10, 'confirmUsage' => true]));
        self::assertSame(200, $response->getStatusCode());
        self::assertTrue(self::json($response)['deleted']);
        foreach ([[FormRepository::FORM, 10], [FormRepository::FORM, 11], [FormRepository::PAGE, 20], [FormRepository::FIELD, 32], [FormRepository::FIELD, 42], [FormRepository::CONTAINER, 50], [FormRepository::CONDITION, 60], [FormRepository::RULE, 70]] as [$table, $uid]) {
            self::assertNull($this->row($table, $uid), sprintf('%s %d is deleted', $table, $uid));
        }
    }

    #[Test]
    public function aFormLockedByAnotherUserIsNotChanged(): void
    {
        $this->getConnectionPool()->getConnectionForTable('sys_lockedrecords')->insert('sys_lockedrecords', [
            'userid' => 2, 'username' => 'anna', 'record_table' => FormRepository::FORM, 'record_uid' => 12, 'record_pid' => 2, 'tstamp' => time(),
        ]);

        $response = $this->api()->renameAction($this->request(['form' => 12, 'title' => 'Renamed']));
        self::assertSame(423, $response->getStatusCode());
        self::assertSame(['user' => 'Editor Anna'], self::json($response)['lockedBy']);
        self::assertSame('Contact', $this->row(FormRepository::FORM, 12)['title'] ?? null);
        self::assertSame(['user' => 'Editor Anna'], self::json($this->api()->getAction($this->request([], ['form' => '12'])))['form']['lockedBy']);
    }

    #[Test]
    public function renameVisibilityDuplicateAndCreateAnswerAsTheContractSays(): void
    {
        $renamed = self::json($this->api()->renameAction($this->request(['form' => 12, 'title' => 'Get in touch'])));
        self::assertSame('Get in touch', $renamed['title']);
        self::assertSame(1, $renamed['pages']);

        $hidden = self::json($this->api()->visibilityAction($this->request(['form' => 12, 'hidden' => true])));
        self::assertTrue($hidden['hidden']);

        $copy = self::json($this->api()->duplicateAction($this->request(['form' => 12, 'title' => 'Copy of Get in touch'])));
        self::assertSame('Copy of Get in touch', $copy['form']['title']);
        self::assertGreaterThan(12, $copy['form']['uid']);

        $created = $this->api()->createAction($this->request(['site' => 'test', 'title' => 'New one', 'template' => 'empty']));
        self::assertSame(200, $created->getStatusCode());
        self::assertSame(2, self::json($created)['form']['pid']);

        $unknown = $this->api()->createAction($this->request(['site' => 'test', 'title' => 'X', 'template' => 'nope']));
        self::assertSame(400, $unknown->getStatusCode());
        self::assertSame(404, $this->api()->getAction($this->request([], ['form' => '999']))->getStatusCode());
    }

    #[Test]
    public function settingsAreSavedIntoTheSiteSettings(): void
    {
        $response = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => [
            'storagePid' => 2,
            'mailStoragePid' => 3,
            'sender' => ['name' => 'Webconsulting', 'email' => 'office@example.com'],
            'receiver' => ['email' => 'team@example.com', 'subject' => 'A new request'],
            'confirmationPage' => 0,
            'newForm' => ['spamProtection' => false, 'privacyCheckbox' => true, 'privacyPage' => 3],
            'titles' => ['2' => 'ignored'],
            'unknown' => 'dropped',
        ]]));
        self::assertSame(200, $response->getStatusCode());
        $settings = self::json($response)['settings'];
        self::assertSame(['name' => 'Webconsulting', 'email' => 'office@example.com'], $settings['sender']);
        self::assertSame(['email' => 'team@example.com', 'subject' => 'A new request'], $settings['receiver']);
        self::assertSame(3, $settings['mailStoragePid']);
        self::assertSame(['spamProtection' => false, 'privacyCheckbox' => true, 'privacyPage' => 3], $settings['newForm']);
        self::assertSame(['2' => 'Forms', '3' => 'Support'], $settings['titles']);

        // The next request reads the site anew.
        $this->get(SiteFinder::class)->getAllSites(false);
        $listed = self::json($this->api()->listAction($this->request([], ['site' => 'test'])))['settings'];
        self::assertSame('team@example.com', $listed['receiver']['email'], 'read back from the site settings');
    }

    private function api(): ApiController
    {
        $this->reader();

        return $this->get(ApiController::class);
    }
}
