<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use TYPO3\CMS\Backend\Utility\BackendUtility;
use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Database\Query\Restriction\DeletedRestriction;
use TYPO3\CMS\Core\Database\Query\Restriction\HiddenRestriction;
use TYPO3\CMS\Core\Localization\LanguageService;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * What the installation offers, read from the live TCA and the installed extensions (spec 3.2
 * `meta`): field types with the properties their form shows, validations, rule operators and,
 * with webcon_jev, the decisions a rule can ask. A newer Powermail with another field type or
 * operator needs no change here.
 */
class MetaProvider
{
    /** field type → [group, icon] */
    private const array PRESENTATION = [
        'input' => ['input', 'form-text'],
        'textarea' => ['input', 'form-textarea'],
        'select' => ['choice', 'form-single-select'],
        'check' => ['choice', 'form-multi-checkbox'],
        'radio' => ['choice', 'form-radio-button'],
        'date' => ['input', 'form-date-picker'],
        'file' => ['input', 'form-file-upload'],
        'password' => ['input', 'form-password'],
        'country' => ['choice', 'form-single-select'],
        'location' => ['input', 'form-text'],
        'hidden' => ['other', 'form-hidden'],
        'text' => ['content', 'form-static-text'],
        'html' => ['content', 'form-static-text'],
        'content' => ['content', 'form-content-element'],
        'typoscript' => ['content', 'form-static-text'],
        'submit' => ['other', 'form-finisher'],
        'reset' => ['other', 'form-finisher'],
        'captcha' => ['other', 'form-text'],
    ];

    /** Field types powermail_cond reads as a rule's source, when its TCA does not say. */
    private const string DEFAULT_SOURCES = 'input,textarea,select,radio,check';

    /** Field types powermail_cond shows or hides, when its TCA does not say. */
    private const string DEFAULT_TARGETS = 'input,textarea,select,check,radio,submit,captcha,reset,text,content,html,password,file,date,country,location,typoscript';

    public function __construct(
        private readonly LanguageServiceFactory $languageServiceFactory,
        private readonly FormRepository $forms,
        private readonly ConnectionPool $connectionPool,
    ) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function fieldTypes(int $formPid): array
    {
        $tca = Cast::map($GLOBALS['TCA'][FormRepository::FIELD] ?? []);
        $items = Cast::listOfMaps(Cast::map(Cast::map(Cast::map($tca['columns'] ?? [])['type'] ?? [])['config'] ?? [])['items'] ?? []);
        $labels = [];
        foreach ($items as $item) {
            $value = Cast::string($item['value'] ?? '');
            if ($value === '' || $value === '--div--') {
                continue;
            }
            $labels[$value] = $this->translate(Cast::string($item['label'] ?? $value));
        }
        // Types added by page TSconfig (tx_powermail.flexForm.type.addFieldOptions), e.g. friendlycaptcha.
        foreach ($this->addedOptions($formPid, 'type') as $value => $label) {
            $labels[$value] ??= $label;
        }

        $sources = $this->allowedTypes(FormRepository::RULE, 'start_field', self::DEFAULT_SOURCES);
        $targets = $this->allowedTypes(FormRepository::CONDITION, 'target_field', self::DEFAULT_TARGETS);
        $types = [];
        foreach ($labels as $type => $label) {
            [$group, $icon] = self::PRESENTATION[$type] ?? ['other', 'form-text'];
            $types[] = [
                'type' => $type,
                'label' => $label,
                'icon' => $icon,
                'group' => $group,
                'properties' => $this->properties($tca, $type),
                'canBeSource' => in_array($type, $sources, true),
                'canBeTarget' => in_array($type, $targets, true),
            ];
        }

        return $types;
    }

    /**
     * The document properties a field type's backend form shows, in the order it shows them.
     *
     * @param array<string, mixed> $tca
     *
     * @return list<string>
     */
    public function properties(array $tca, string $type): array
    {
        $types = Cast::map($tca['types'] ?? []);
        if (!isset($types[$type])) {
            // A type the table does not define (added by TSconfig): only the name can be edited.
            return ['label'];
        }
        $palettes = Cast::map($tca['palettes'] ?? []);
        $columns = [];
        foreach (explode(',', Cast::string(Cast::map($types[$type])['showitem'] ?? '')) as $entry) {
            $parts = array_map(trim(...), explode(';', trim($entry)));
            if ($parts[0] === '--div--' || $parts[0] === '') {
                continue;
            }
            if ($parts[0] === '--palette--') {
                $palette = Cast::map($palettes[$parts[2] ?? ''] ?? []);
                foreach (explode(',', Cast::string($palette['showitem'] ?? '')) as $paletteEntry) {
                    $columns[] = trim(explode(';', trim($paletteEntry))[0]);
                }
                continue;
            }
            $columns[] = $parts[0];
        }

        $byColumn = array_flip(FieldMapper::COLUMNS);
        $properties = [];
        foreach ($columns as $column) {
            $property = $byColumn[$column] ?? null;
            if ($property !== null && $property !== 'type' && $property !== 'marker' && $property !== 'markerLocked') {
                $properties[] = $property;
            }
        }

        return array_values(array_unique($properties));
    }

    /**
     * @return list<array{key: string, label: string}>
     */
    public function validations(int $formPid): array
    {
        $items = Cast::listOfMaps(Cast::map(Cast::map(Cast::map(Cast::map($GLOBALS['TCA'][FormRepository::FIELD] ?? [])['columns'] ?? [])['validation'] ?? [])['config'] ?? [])['items'] ?? []);
        $validations = [];
        foreach ($items as $item) {
            $value = Cast::string($item['value'] ?? '');
            if ($value === '' || $value === '0' || $value === '--div--') {
                continue;
            }
            $validations[$value] = ['key' => $value, 'label' => $this->translate(Cast::string($item['label'] ?? $value))];
        }
        foreach ($this->addedOptions($formPid, 'validation') as $value => $label) {
            $validations[$value] ??= ['key' => $value, 'label' => $label];
        }

        return array_values($validations);
    }

    /**
     * The operators of section 3.3 that this installation's rule table offers.
     *
     * @return list<array{key: string, ops: int, needs: string, group: string, label: string}>
     */
    public function operators(): array
    {
        if (!$this->forms->conditionsAvailable()) {
            return [];
        }
        $items = Cast::listOfMaps(Cast::map(Cast::map(Cast::map(Cast::map($GLOBALS['TCA'][FormRepository::RULE] ?? [])['columns'] ?? [])['ops'] ?? [])['config'] ?? [])['items'] ?? []);
        $offered = [];
        foreach ($items as $item) {
            $value = Cast::string($item['value'] ?? '');
            if (is_numeric($value)) {
                $offered[(int)$value] = true;
            }
        }
        $operators = [];
        foreach (Operators::ALL as $key => $definition) {
            if (isset($offered[$definition['ops']])) {
                $operators[] = ['key' => $key] + $definition;
            }
        }

        return $operators;
    }

    /**
     * @return array{available: bool, loopLimit: int}
     */
    public function conditions(): array
    {
        $limit = 100;
        $utility = 'In2code\\PowermailCond\\Utility\\ConfigurationUtility';
        if ($this->forms->conditionsAvailable() && class_exists($utility)) {
            try {
                $limit = Cast::int($utility::getConditionLoopCount(), 100);
            } catch (\Throwable) {
                $limit = 100;
            }
        }

        return ['available' => $this->forms->conditionsAvailable(), 'loopLimit' => $limit];
    }

    public function jevAvailable(): bool
    {
        // webcon_jev adds these columns exactly when it is loaded.
        return isset(Cast::map(Cast::map($GLOBALS['TCA'][FormRepository::RULE] ?? [])['columns'] ?? [])['tx_webconjev_decision']);
    }

    /**
     * The Jev decisions a rule can ask, with their questions and options, read from webcon_jev's
     * tables (default language; hidden decisions, questions and options left out).
     *
     * @return array{available: bool, decisions: list<array<string, mixed>>}
     */
    public function jev(): array
    {
        if (!$this->jevAvailable()) {
            return ['available' => false, 'decisions' => []];
        }
        $decisions = [];
        foreach ($this->jevRows('tx_webconjev_decision', null, 0) as $decision) {
            $questions = [];
            foreach ($this->jevRows('tx_webconjev_question', 'decision', Cast::int($decision['uid'] ?? 0)) as $question) {
                $name = trim(Cast::string($question['name'] ?? ''));
                if ($name === '') {
                    continue;
                }
                $type = Cast::string($question['type'] ?? '', 'choice');
                $options = [];
                if ($type === 'choice') {
                    foreach ($this->jevRows('tx_webconjev_criterion', 'question', Cast::int($question['uid'] ?? 0)) as $criterion) {
                        $identifier = trim(Cast::string($criterion['identifier'] ?? ''));
                        if ($identifier !== '') {
                            $options[] = ['id' => $identifier, 'label' => self::humanize($identifier)];
                        }
                    }
                }
                $questions[] = ['id' => $name, 'label' => self::humanize($name), 'type' => $type, 'options' => $options];
            }
            $decisions[] = [
                'uid' => Cast::int($decision['uid'] ?? 0),
                'title' => Cast::string($decision['title'] ?? ''),
                'threshold' => Cast::float($decision['confidence_threshold'] ?? 0.6, 0.6),
                'questions' => $questions,
            ];
        }

        return ['available' => true, 'decisions' => $decisions];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function jevRows(string $table, ?string $parentColumn, int $parent): array
    {
        $query = $this->connectionPool->getQueryBuilderForTable($table);
        $query->getRestrictions()->removeAll()->add(new DeletedRestriction())->add(new HiddenRestriction());
        $query->select('*')->from($table)->where($query->expr()->in('sys_language_uid', [0, -1]));
        if ($parentColumn !== null) {
            $query->andWhere($query->expr()->eq($parentColumn, $query->createNamedParameter($parent, Connection::PARAM_INT)));
        }
        $order = isset($GLOBALS['TCA'][$table]['ctrl']['sortby']) ? Cast::string($GLOBALS['TCA'][$table]['ctrl']['sortby']) : 'uid';

        return array_values(array_map(Cast::map(...), $query->orderBy($order)->addOrderBy('uid')->executeQuery()->fetchAllAssociative()));
    }

    /** "is_bug" → "Is bug": a question or option id as a label. */
    public static function humanize(string $identifier): string
    {
        $words = trim(str_replace(['_', '-'], ' ', $identifier));

        return $words === '' ? $identifier : ucfirst($words);
    }

    /**
     * @return list<string>
     */
    private function allowedTypes(string $table, string $column, string $default): array
    {
        $config = Cast::map(Cast::map(Cast::map(Cast::map($GLOBALS['TCA'][$table] ?? [])['columns'] ?? [])[$column] ?? [])['config'] ?? []);
        $list = Cast::string($config['itemsProcFuncValue'] ?? $default);

        return array_values(array_filter(array_map(trim(...), explode(',', $list))));
    }

    /**
     * @return array<string, string>
     */
    private function addedOptions(int $formPid, string $kind): array
    {
        if ($formPid <= 0) {
            return [];
        }
        $tsConfig = BackendUtility::getPagesTSconfig($formPid);
        $options = Cast::map(Cast::map(Cast::map(Cast::map(Cast::map($tsConfig['tx_powermail.'] ?? [])['flexForm.'] ?? [])[$kind . '.'] ?? [])['addFieldOptions.'] ?? []));
        $added = [];
        foreach ($options as $value => $label) {
            if (is_string($label) && !str_ends_with($value, '.')) {
                $added[$value] = $this->translate($label === '' ? $value : $label);
            }
        }

        return $added;
    }

    private function translate(string $label): string
    {
        $translated = $this->languageService()->sL($label);

        return $translated === '' ? $label : $translated;
    }

    private function languageService(): LanguageService
    {
        $language = $GLOBALS['LANG'] ?? null;
        if ($language instanceof LanguageService) {
            return $language;
        }
        $backendUser = $GLOBALS['BE_USER'] ?? null;

        return $backendUser instanceof \TYPO3\CMS\Core\Authentication\BackendUserAuthentication
            ? $this->languageServiceFactory->createFromUserPreferences($backendUser)
            : $this->languageServiceFactory->create('default');
    }
}
