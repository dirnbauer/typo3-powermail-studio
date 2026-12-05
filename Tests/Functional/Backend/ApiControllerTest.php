<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Functional\Backend;

use PHPUnit\Framework\Attributes\Test;
use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\Site\SiteFinder;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use Webconsulting\PowermailStudio\Backend\Controller\ApiController;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Support\Cast;
use Webconsulting\PowermailStudio\Tests\Functional\PowermailStudioTestCase;

/**
 * The endpoints' answers that the interface relies on: 409 with the current document, 409 with
 * the usage, 423 with the lock holder, 400 with the problems.
 */
final class ApiControllerTest extends PowermailStudioTestCase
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

    #[Test]
    public function anAdminSetsTheMailDefaultsAndTheRestOfTheFileStays(): void
    {
        $file = $this->settingsFile();
        $before = "# The lab's own words stay.\npowermailStudio.storagePid: 2\n\n# Another extension.\nother.setting: true\n";
        file_put_contents($file, $before);
        $this->get(SiteFinder::class)->getAllSites(false);

        $response = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => [
            'sender' => ['name' => 'Desiderio Lab', 'email' => 'forms@example.org'],
            'receiver' => ['email' => 'office@example.org', 'subject' => 'New message'],
        ]]));

        self::assertSame(200, $response->getStatusCode());
        $settings = self::json($response)['settings'];
        self::assertSame(['name' => 'Desiderio Lab', 'email' => 'forms@example.org'], $settings['sender']);
        self::assertSame(['email' => 'office@example.org', 'subject' => 'New message'], $settings['receiver']);
        self::assertSame(2, $settings['storagePid'], 'what was not sent stays');
        self::assertSame(
            "# The lab's own words stay.\npowermailStudio.storagePid: 2\npowermailStudio.sender.name: 'Desiderio Lab'\npowermailStudio.sender.email: forms@example.org\n"
            . "powermailStudio.receiver.email: office@example.org\npowermailStudio.receiver.subject: 'New message'\n\n# Another extension.\nother.setting: true\n",
            file_get_contents($file),
        );

        // The overview's band and the editor's Delivery tab read the same values.
        $this->get(SiteFinder::class)->getAllSites(false);
        $list = self::json($this->api()->listAction($this->request([], ['site' => 'test'])));
        self::assertSame('forms@example.org', $list['settings']['sender']['email']);
        self::assertTrue($list['permissions']['settings']);
        $meta = $this->document(12)['meta'];
        self::assertSame(
            ['senderName' => 'Desiderio Lab', 'senderEmail' => 'forms@example.org', 'receiverEmail' => 'office@example.org', 'receiverSubject' => 'New message'],
            $meta['defaults'],
        );
        self::assertTrue($meta['permissions']['settings']);

        // Back to "not set": the lines go again, and the file is what it was.
        $cleared = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => [
            'sender' => ['name' => '', 'email' => ''],
            'receiver' => ['email' => '', 'subject' => ''],
        ]]));
        self::assertSame(200, $cleared->getStatusCode());
        self::assertSame($before, file_get_contents($file));
    }

    #[Test]
    public function editorsReadTheMailDefaultsButCannotWriteThem(): void
    {
        $file = $this->settingsFile();
        file_put_contents($file, "powermailStudio.storagePid: 2\npowermailStudio.sender.email: forms@example.org\n");
        $this->get(SiteFinder::class)->getAllSites(false);
        $this->loginAs(3);

        $list = self::json($this->api()->listAction($this->request([], ['site' => 'test'])));
        self::assertSame('forms@example.org', $list['settings']['sender']['email'], 'editors see them');
        self::assertFalse($list['permissions']['settings']);
        self::assertFalse($this->document(12)['meta']['permissions']['settings']);

        $response = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => [
            'sender' => ['email' => 'mine@example.org'],
        ]]));
        self::assertSame(403, $response->getStatusCode());
        self::assertSame('forbidden', self::json($response)['error']['code']);
        self::assertSame("powermailStudio.storagePid: 2\npowermailStudio.sender.email: forms@example.org\n", file_get_contents($file));
    }

    #[Test]
    public function wrongMailDefaultsAreNamedAndNothingIsWritten(): void
    {
        $file = $this->settingsFile();
        $before = (string)file_get_contents($file);

        $response = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => [
            'sender' => ['name' => 'Lab', 'email' => 'forms@'],
            'receiver' => ['email' => 'office@example.org', 'subject' => "Hello\r\nBcc: someone@example.org"],
        ]]));

        self::assertSame(400, $response->getStatusCode());
        $body = self::json($response);
        self::assertSame('invalid', $body['error']['code']);
        self::assertSame('sender.email', $body['error']['field']);
        self::assertSame(['sender.email', 'receiver.subject'], array_keys($body['fields']));
        self::assertSame('“forms@” is not an email address.', $body['fields']['sender.email']);
        self::assertSame($before, (string)file_get_contents($file), 'nothing written');

        $empty = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => ['unknown' => 1]]));
        self::assertSame(400, $empty->getStatusCode(), 'a request without a known setting');
    }

    #[Test]
    public function aFormsFolderThatDoesNotExistIsRefused(): void
    {
        $response = $this->api()->settingsSaveAction($this->request(['site' => 'test', 'settings' => ['storagePid' => 999]]));

        self::assertSame(400, $response->getStatusCode());
        self::assertSame(['storagePid' => 'There is no page 999.'], self::json($response)['fields']);
    }

    #[Test]
    public function aStaleSiteConfigurationCacheIsNotBelievedAndHeals(): void
    {
        // The cache holds the site as it was; then the file changes without a flush (as when a parallel
        // request stores the old configuration again just after a write flushed it).
        $finder = $this->get(SiteFinder::class);
        $finder->getAllSites(false);
        self::assertSame('', Cast::string($finder->getSiteByIdentifier('test')->getSettings()->get('powermailStudio.sender.email', '')));
        file_put_contents($this->settingsFile(), "powermailStudio.storagePid: 2\npowermailStudio.sender.email: forms@example.org\n");
        self::assertSame('', Cast::string($finder->getSiteByIdentifier('test')->getSettings()->get('powermailStudio.sender.email', '')), 'the cached site is stale');

        $listed = self::json($this->api()->listAction($this->request([], ['site' => 'test'])))['settings'];
        self::assertSame('forms@example.org', $listed['sender']['email'], 'the module reads the file');

        // The core cache was flushed: the next request builds the site from the file again.
        $this->get(\TYPO3\CMS\Core\Cache\CacheManager::class)->getCache('runtime')->flush();
        self::assertSame('forms@example.org', Cast::string($this->get(SiteFinder::class)->getSiteByIdentifier('test')->getSettings()->get('powermailStudio.sender.email', '')));
    }

    #[Test]
    public function onlyTheOwnerReleasesTheLockAndAnOpenEditorRenewsIt(): void
    {
        // The admin opens form 12 in the editor: it is locked for them.
        $this->api()->getAction($this->request([], ['form' => '12']));
        self::assertSame([1], $this->lockHolders(12));

        // Anna cannot release or take it; she is told who has it, and the overview says so.
        $this->loginAs(2);
        $foreign = $this->api()->releaseAction($this->request(['form' => 12]));
        self::assertSame(200, $foreign->getStatusCode(), 'releasing a lock one does not hold is no error');
        self::assertFalse(self::json($foreign)['released']);
        self::assertSame([1], $this->lockHolders(12), 'and changes nothing');
        $renew = $this->api()->renewAction($this->request(['form' => 12]));
        self::assertSame(423, $renew->getStatusCode());
        self::assertSame(['user' => 'Admin'], self::json($renew)['lockedBy']);
        $listed = array_column(self::json($this->api()->listAction($this->request([], ['site' => 'test'])))['forms'], 'lockedBy', 'uid');
        self::assertSame(['user' => 'Admin'], $listed[12]);

        // The admin's open editor renews the lock: an old lock becomes fresh again.
        $this->loginAs(1);
        $this->getConnectionPool()->getConnectionForTable('sys_lockedrecords')->update('sys_lockedrecords', ['tstamp' => time() - 7000], ['record_uid' => 12]);
        $renewed = $this->api()->renewAction($this->request(['form' => 12]));
        self::assertSame(200, $renewed->getStatusCode());
        self::assertTrue(self::json($renewed)['locked']);
        self::assertGreaterThan(time() - 60, $this->lockStamp(12));
        self::assertSame([1], $this->lockHolders(12), 'still one lock');

        // Leaving the editor releases it; the overview no longer names anybody.
        $released = $this->api()->releaseAction($this->request(['form' => 12]));
        self::assertTrue(self::json($released)['released']);
        self::assertSame([], $this->lockHolders(12));
        $this->loginAs(2);
        $listed = array_column(self::json($this->api()->listAction($this->request([], ['site' => 'test'])))['forms'], 'lockedBy', 'uid');
        self::assertNull($listed[12]);

        // Again, or for a form that does not exist: no error, nothing released.
        foreach ([12, 999] as $form) {
            $again = $this->api()->releaseAction($this->request(['form' => $form]));
            self::assertSame(200, $again->getStatusCode());
            self::assertFalse(self::json($again)['released']);
        }
    }

    /**
     * @return list<int>
     */
    private function lockHolders(int $formUid): array
    {
        $query = $this->getConnectionPool()->getQueryBuilderForTable('sys_lockedrecords');

        return array_map('intval', $query->select('userid')->from('sys_lockedrecords')
            ->where($query->expr()->eq('record_table', $query->createNamedParameter(FormRepository::FORM)), $query->expr()->eq('record_uid', $formUid))
            ->executeQuery()->fetchFirstColumn());
    }

    private function lockStamp(int $formUid): int
    {
        $query = $this->getConnectionPool()->getQueryBuilderForTable('sys_lockedrecords');

        return (int)$query->select('tstamp')->from('sys_lockedrecords')->where($query->expr()->eq('record_uid', $formUid))->executeQuery()->fetchOne();
    }

    private function settingsFile(): string
    {
        $file = \TYPO3\CMS\Core\Core\Environment::getConfigPath() . '/sites/test/settings.yaml';
        if (!is_file($file)) {
            file_put_contents($file, "powermailStudio.storagePid: 2\n");
        }

        return $file;
    }

    private function api(): ApiController
    {
        $this->reader();

        return $this->get(ApiController::class);
    }
}
