<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Tests\Functional;

use TYPO3\CMS\Core\Configuration\SiteWriter;
use TYPO3\CMS\Core\Core\Bootstrap;
use TYPO3\CMS\Core\Http\ServerRequest;
use TYPO3\CMS\Core\Http\Stream;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use TYPO3\TestingFramework\Core\Functional\FunctionalTestCase;
use Webconsulting\PowermailStudio\Domain\FormReader;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * An instance with Powermail, powermail_cond and Powermail Studio, a site "test" with English and
 * German, and the forms of Fixtures/Forms.csv:
 *
 *   10 "Support" (pages 20, 21; fields 30–34) with a German translation 11 (pages 22, 23;
 *      fields 40–44) and one rule: show 33 "Invoice" when 32 "Topic" is "billing";
 *      used by the plugins 80 (English) and 81 (German, naming the translation 11)
 *   12 "Contact" (page 24; fields 35, 36), no translation, no rules, not used
 */
abstract class PowermailStudioTestCase extends FunctionalTestCase
{
    protected array $coreExtensionsToLoad = ['extbase', 'fluid', 'frontend', 'filelist'];

    protected array $testExtensionsToLoad = [
        'in2code/powermail',
        'in2code/powermail_cond',
        'webconsulting/powermail-studio',
    ];

    protected array $configurationToUseInTestInstance = [
        'SYS' => ['encryptionKey' => 'powermail-studio-functional-tests-0123456789abcdef0123456789abcdef'],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->importCSVDataSet(__DIR__ . '/Fixtures/Forms.csv');
        $this->get(SiteWriter::class)->write('test', [
            'rootPageId' => 1,
            'base' => 'https://forms.test/',
            'dependencies' => ['webconsulting/powermail-studio'],
            'settings' => ['powermailStudio' => ['storagePid' => 2]],
            'languages' => [
                ['languageId' => 0, 'title' => 'English', 'locale' => 'en_US.UTF-8', 'base' => '/', 'flag' => 'us'],
                ['languageId' => 1, 'title' => 'Deutsch', 'locale' => 'de_AT.UTF-8', 'base' => '/de/', 'flag' => 'at', 'fallbackType' => 'strict'],
            ],
        ]);
        $this->loginAs(1);
    }

    protected function loginAs(int $userUid): void
    {
        $user = $this->setUpBackendUser($userUid);
        $GLOBALS['LANG'] = $this->get(LanguageServiceFactory::class)->createFromUserPreferences($user);
        Bootstrap::initializeBackendAuthentication();
    }

    protected function reader(): FormReader
    {
        $reader = $this->get(FormReader::class);
        $reader->reset();

        return $reader;
    }

    /**
     * @return array<string, mixed>
     */
    protected function document(int $formUid): array
    {
        $document = $this->reader()->document($formUid);
        self::assertIsArray($document, sprintf('form %d loads', $formUid));

        return $document;
    }

    /**
     * @return array<string, mixed>|null
     */
    protected function row(string $table, int $uid, bool $includeDeleted = false): ?array
    {
        $query = $this->getConnectionPool()->getQueryBuilderForTable($table);
        $query->getRestrictions()->removeAll();
        $row = $query->select('*')->from($table)->where($query->expr()->eq('uid', $uid))->executeQuery()->fetchAssociative();
        if (!is_array($row) || (!$includeDeleted && Cast::int($row['deleted'] ?? 0) === 1)) {
            return null;
        }

        return Cast::map($row);
    }

    /**
     * Live rows of a table matching column values, ordered by sorting.
     *
     * @param array<string, int|string> $where
     *
     * @return list<array<string, mixed>>
     */
    protected function rows(string $table, array $where): array
    {
        $query = $this->getConnectionPool()->getQueryBuilderForTable($table);
        $query->getRestrictions()->removeAll();
        $query->select('*')->from($table)->where($query->expr()->eq('deleted', 0));
        foreach ($where as $column => $value) {
            $query->andWhere($query->expr()->eq($column, $query->createNamedParameter($value)));
        }
        $order = isset($GLOBALS['TCA'][$table]['ctrl']['sortby']) ? (string)$GLOBALS['TCA'][$table]['ctrl']['sortby'] : 'uid';

        return array_values(array_map(Cast::map(...), $query->orderBy($order)->addOrderBy('uid')->executeQuery()->fetchAllAssociative()));
    }

    /**
     * @param array<string, mixed> $field
     *
     * @return array<string, mixed>
     */
    protected static function newField(string $id, string $type, string $label, string $marker, array $field = []): array
    {
        return $field + [
            'id' => $id, 'uid' => 0, 'type' => $type, 'label' => $label, 'marker' => $marker, 'markerLocked' => false,
            'required' => false, 'requiredText' => '', 'validation' => '', 'validationValue' => '', 'placeholder' => '',
            'prefill' => '', 'description' => '', 'options' => [], 'multiple' => false, 'css' => '', 'text' => '',
            'senderEmail' => false, 'senderName' => false, 'autocomplete' => '', 'extra' => [],
        ];
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, string> $query
     */
    protected function request(array $body = [], array $query = []): ServerRequest
    {
        $request = (new ServerRequest('https://forms.test/typo3/ajax/powermail-studio', $body === [] ? 'GET' : 'POST', new Stream('php://temp', 'rw')))
            ->withQueryParams($query);
        if ($body !== []) {
            $request->getBody()->write((string)json_encode($body));
            $request->getBody()->rewind();
            $request = $request->withHeader('Content-Type', 'application/json');
        }

        return $request;
    }

    /**
     * @return array<string, mixed>
     */
    protected static function json(\Psr\Http\Message\ResponseInterface $response): array
    {
        return Cast::map(json_decode((string)$response->getBody(), true));
    }

    protected static function fieldTable(): string
    {
        return FormRepository::FIELD;
    }
}
