<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\DataHandling\PageDoktypeRegistry;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use Webconsulting\PowermailStudio\Domain\Model\FormState;
use Webconsulting\PowermailStudio\Exception\InvalidDocumentException;
use Webconsulting\PowermailStudio\Exception\WriteFailedException;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * FormDocument → DataHandler (spec 2.2, 3.3).
 *
 * A save is one DataHandler data map and command map for the form, its pages and fields, the
 * condition container, the conditions and their rules: new, changed, moved and removed records,
 * the order of pages and fields through the inline relations, the container created with the
 * first rule and removed with the last. Permissions, history, the reference index and the
 * deletion of translations with their originals are DataHandler's.
 *
 * A second DataHandler pass follows only when it has to:
 * - rules and conditions that refer to fields or pages created in the same save: powermail_cond
 *   stores those references as plain values, which DataHandler does not resolve from "NEW…" ids;
 * - forms with translations: the inline "synchronize" action of the list module, per language,
 *   so new pages and fields are localized, removed ones' translations go, and translations
 *   follow the new order; a moved field's translations move to the translated target page.
 */
class FormWriter
{
    private const array REFERENCE_COLUMNS = ['target_field', 'start_field', 'equal_field'];

    public function __construct(
        private readonly FormReader $reader,
        private readonly FieldMapper $fieldMapper,
        private readonly RuleMapper $ruleMapper,
        private readonly FormRepository $forms,
        private readonly MetaProvider $metaProvider,
        private readonly PageDoktypeRegistry $doktypes,
    ) {}

    /**
     * Write a document. $state is the form as it is now, null for a new form on $pid.
     *
     * @param array<string, mixed> $document
     *
     * @return int the form's uid
     *
     * @throws InvalidDocumentException
     * @throws WriteFailedException
     */
    public function save(array $document, ?FormState $state, int $pid): int
    {
        $isNew = $state === null;
        $pid = $isNew ? $pid : $state->pid();
        if ($pid <= 0) {
            throw new InvalidDocumentException('No page to store the form on.', 'form.pid');
        }
        $extraColumns = $this->reader->extraFieldColumns();
        $knownPages = $state?->pagesByUid() ?? [];
        $knownFields = $state?->fieldsByUid() ?? [];
        $newId = static fn(string $kind, string $clientId): string => 'NEW' . substr(sha1($kind . '|' . $clientId), 0, 16);

        $formDocument = Cast::map($document['form'] ?? []);
        $formId = $isNew ? $newId('form', 'form') : (string)$state->uid();
        $data = [FormRepository::FORM => [], FormRepository::PAGE => [], FormRepository::FIELD => []];
        $command = [];

        $data[FormRepository::FORM][$formId] = [
            'title' => trim(Cast::string($formDocument['title'] ?? '')),
            'css' => Cast::string($formDocument['css'] ?? ''),
            'hidden' => Cast::bool($formDocument['hidden'] ?? false) ? 1 : 0,
        ] + ($isNew ? ['pid' => $pid] : []);
        if (isset($GLOBALS['TCA'][FormRepository::FORM]['columns']['tx_webconjev_routing_decision'])) {
            $routing = Cast::map(Cast::map($document['delivery'] ?? [])['routing'] ?? []);
            $decision = Cast::int($routing['decision'] ?? 0);
            $data[FormRepository::FORM][$formId]['tx_webconjev_routing_decision'] = $decision;
            $data[FormRepository::FORM][$formId]['tx_webconjev_routing_question'] = $decision > 0 ? Cast::string($routing['question'] ?? '') : '';
        }

        // Pages and fields, in the document's order.
        $pageRefs = [];
        $fieldRefs = [];
        $fieldRows = [];
        $pageIds = [];
        $markers = [];
        $moved = [];
        foreach (Cast::listOfMaps($document['pages'] ?? []) as $page) {
            $clientId = Cast::string($page['id'] ?? '');
            $uid = Cast::int($page['uid'] ?? 0);
            if ($uid > 0 && !isset($knownPages[$uid])) {
                throw new InvalidDocumentException(sprintf('Page %d is not part of this form.', $uid), 'pages');
            }
            $pageId = $uid > 0 ? (string)$uid : $newId('page', $clientId);
            $pageRefs[$clientId] = $uid > 0 ? $uid : $pageId;
            $pageIds[] = $pageId;
            $data[FormRepository::PAGE][$pageId] = [
                'title' => trim(Cast::string($page['title'] ?? '')),
                'css' => Cast::string($page['css'] ?? ''),
            ] + ($uid > 0 ? [] : ['pid' => $pid]);

            $fieldIds = [];
            foreach (Cast::listOfMaps($page['fields'] ?? []) as $field) {
                $fieldClientId = Cast::string($field['id'] ?? '');
                $fieldUid = Cast::int($field['uid'] ?? 0);
                if ($fieldUid > 0 && !isset($knownFields[$fieldUid])) {
                    throw new InvalidDocumentException(sprintf('Field %d is not part of this form.', $fieldUid), 'pages');
                }
                $fieldId = $fieldUid > 0 ? (string)$fieldUid : $newId('field', $fieldClientId);
                $fieldRefs[$fieldClientId] = $fieldUid > 0 ? $fieldUid : $fieldId;
                $fieldIds[] = $fieldId;
                $fieldRows[$fieldClientId] = $field;
                $columns = $this->fieldMapper->toColumns($field, $extraColumns);
                if ($columns['marker'] === '') {
                    $columns['marker'] = self::markerFromLabel((string)$columns['title'], array_keys($markers));
                }
                $markers[(string)$columns['marker']] = true;
                $data[FormRepository::FIELD][$fieldId] = $columns + ($fieldUid > 0 ? [] : ['pid' => $pid]);
                if ($fieldUid > 0 && Cast::int($knownFields[$fieldUid]['page'] ?? 0) !== $uid) {
                    $moved[$fieldUid] = $pageRefs[$clientId];
                }
            }
            $data[FormRepository::PAGE][$pageId]['fields'] = implode(',', $fieldIds);
        }
        $data[FormRepository::FORM][$formId]['pages'] = implode(',', $pageIds);

        foreach (array_keys($knownPages) as $uid) {
            if (!in_array((string)$uid, $pageIds, true)) {
                $command[FormRepository::PAGE][$uid]['delete'] = 1;
            }
        }
        foreach (array_keys($knownFields) as $uid) {
            if (!isset($data[FormRepository::FIELD][(string)$uid])) {
                $command[FormRepository::FIELD][$uid]['delete'] = 1;
            }
        }

        $references = [];
        if ($this->forms->conditionsAvailable()) {
            $references = $this->conditions($document, $state, $pid, $formId, $data, $command, $pageRefs, $fieldRefs, $newId);
        } elseif (Cast::list($document['rules'] ?? []) !== []) {
            throw new InvalidDocumentException('Rules need powermail_cond, which is not installed.', 'rules');
        }

        $dataHandler = $this->dataHandler(array_filter($data), $command);
        $dataHandler->process_datamap();
        if ($command !== []) {
            $dataHandler->process_cmdmap();
        }
        $errors = array_values(array_map(Cast::string(...), $dataHandler->errorLog));
        $formUid = $isNew ? Cast::int($dataHandler->substNEWwithIDs[$formId] ?? 0) : $state->uid();
        if ($errors !== [] || $formUid <= 0) {
            throw new WriteFailedException($errors === [] ? ['The form was not created.'] : $errors);
        }

        // Second pass: references to records created above, and the translations.
        $resolve = static function (int|string $reference) use ($dataHandler): int|string {
            if (is_int($reference)) {
                return $reference;
            }
            if (preg_match('/(NEW[0-9a-f]{16})/', $reference, $match) === 1) {
                return str_replace($match[1], (string)Cast::int($dataHandler->substNEWwithIDs[$match[1]] ?? 0), $reference);
            }

            return $reference;
        };
        $followUp = [];
        foreach ($references as [$table, $id, $column, $value]) {
            $uid = is_int($id) ? $id : Cast::int($dataHandler->substNEWwithIDs[$id] ?? 0);
            if ($uid > 0) {
                $followUp[$table][$uid][$column] = $resolve($value);
            }
        }
        $this->reader->reset();
        $this->synchronizeTranslations($formUid, $followUp, $moved, $resolve);

        return $formUid;
    }

    /**
     * The condition container, conditions and rules of the document into the maps.
     *
     * @param array<string, mixed>                                 $document
     * @param array<string, array<int|string, array<string, mixed>>> $data
     * @param array<string, array<int|string, array<string, mixed>>> $command
     * @param array<string, int|string>                            $pageRefs
     * @param array<string, int|string>                            $fieldRefs
     * @param \Closure(string, string): string                     $newId
     *
     * @return list<array{0: string, 1: int|string, 2: string, 3: int|string}> references to fill in the second pass
     */
    private function conditions(array $document, ?FormState $state, int $pid, string $formId, array &$data, array &$command, array $pageRefs, array $fieldRefs, \Closure $newId): array
    {
        $rules = Cast::listOfMaps($document['rules'] ?? []);
        $container = $state?->container;
        $knownConditions = $state?->conditionsByUid() ?? [];
        $knownRules = $state?->rulesByUid() ?? [];
        $knownFields = $state?->fieldsByUid() ?? [];
        $jevColumns = $this->metaProvider->jevAvailable();

        if ($rules === []) {
            if ($container !== null) {
                // The last rule went: the container goes, and with it its conditions and rules.
                $command[FormRepository::CONTAINER][Cast::int($container['uid'] ?? 0)]['delete'] = 1;
            }

            return [];
        }

        // powermail_cond's tables, unlike Powermail's, may not be stored on a standard page. On
        // such a page the rules go to the site's folder for forms, the container (with its
        // conditions and rules) moved there, so the list module still shows them together.
        $conditionPid = $this->conditionPid($pid);
        $containerId = $container !== null ? (string)Cast::int($container['uid'] ?? 0) : $newId('container', 'container');
        $data[FormRepository::CONTAINER][$containerId] = [
            'title' => trim(Cast::string(Cast::map($document['form'] ?? [])['title'] ?? '')),
            'form' => $formId,
        ] + ($container === null ? ['pid' => $conditionPid] : []);
        if ($container !== null && Cast::int($container['pid'] ?? 0) !== $conditionPid && !$this->allowsConditions(Cast::int($container['pid'] ?? 0))) {
            $command[FormRepository::CONTAINER][Cast::int($container['uid'] ?? 0)]['move'] = $conditionPid;
        }
        $pid = $conditionPid;
        // Parents before children, so DataHandler meets the records in a natural order.
        $data[FormRepository::CONDITION] ??= [];
        $data[FormRepository::RULE] ??= [];

        $fieldRef = static function (string $clientId) use ($fieldRefs): int|string {
            if (isset($fieldRefs[$clientId])) {
                return $fieldRefs[$clientId];
            }
            // A field the document no longer has: keep pointing at it, the validator reports it.
            return preg_match('/^field-(\d+)$/', $clientId, $match) === 1 ? (int)$match[1] : 0;
        };
        $pageRef = static function (string $clientId) use ($pageRefs): int|string {
            if (isset($pageRefs[$clientId])) {
                return $pageRefs[$clientId];
            }

            return preg_match('/^page-(\d+)$/', $clientId, $match) === 1 ? (int)$match[1] : 0;
        };
        $defaultJevField = $this->defaultJevStartField($document, $fieldRefs);
        $jevStart = static function (array $when) use ($knownRules, $knownFields, $fieldRefs, $defaultJevField): int|string {
            $uid = Cast::int($when['uid'] ?? 0);
            $current = Cast::int($knownRules[$uid]['start_field'] ?? 0);
            if ($current > 0 && isset($knownFields[$current]) && in_array($current, $fieldRefs, true)) {
                return $current;
            }

            return $defaultJevField;
        };

        $references = [];
        $conditionIds = [];
        $keptRules = [];
        foreach ($rules as $rule) {
            $uid = Cast::int($rule['uid'] ?? 0);
            $conditionId = $uid > 0 && isset($knownConditions[$uid]) ? (string)$uid : $newId('condition', Cast::string($rule['id'] ?? ''));
            $conditionIds[] = $conditionId;
            $title = trim(Cast::string($rule['title'] ?? ''));
            $records = $this->ruleMapper->toRecords(
                $rule,
                $fieldRef,
                $pageRef,
                $jevStart,
                $title !== '' ? $title : RuleTitle::sentence($rule, $document),
                $jevColumns,
            );
            $columns = $records['condition'] + (isset($knownConditions[(int)$conditionId]) ? [] : ['pid' => $pid]);
            $this->extractReferences(FormRepository::CONDITION, $conditionId, $columns, $references);

            $ruleIds = [];
            foreach ($records['rules'] as $record) {
                $ruleId = $record['uid'] > 0 && isset($knownRules[$record['uid']]) ? (string)$record['uid'] : $newId('rule', $record['id']);
                $ruleIds[] = $ruleId;
                $keptRules[$ruleId] = true;
                $ruleColumns = $record['columns'] + (isset($knownRules[(int)$ruleId]) ? [] : ['pid' => $pid]);
                $this->extractReferences(FormRepository::RULE, $ruleId, $ruleColumns, $references);
                $data[FormRepository::RULE][$ruleId] = $ruleColumns;
            }
            $columns['rules'] = implode(',', $ruleIds);
            $data[FormRepository::CONDITION][$conditionId] = $columns;
        }
        $data[FormRepository::CONTAINER][$containerId]['conditions'] = implode(',', $conditionIds);

        foreach (array_keys($knownConditions) as $uid) {
            if (!in_array((string)$uid, $conditionIds, true)) {
                $command[FormRepository::CONDITION][$uid]['delete'] = 1;
            }
        }
        foreach ($knownRules as $uid => $rule) {
            $condition = Cast::int($rule['conditions'] ?? 0);
            if (!isset($keptRules[(string)$uid]) && in_array((string)$condition, $conditionIds, true)) {
                $command[FormRepository::RULE][$uid]['delete'] = 1;
            }
        }

        return $references;
    }

    /**
     * Where condition records of a form on $formPid can be stored: that page if it allows them,
     * else the site's folder for forms.
     *
     * @throws InvalidDocumentException
     */
    private function conditionPid(int $formPid): int
    {
        if ($this->allowsConditions($formPid)) {
            return $formPid;
        }
        $folder = $this->reader->settingsFor($formPid)->storagePid;
        if ($folder > 0 && $this->allowsConditions($folder)) {
            return $folder;
        }

        throw new InvalidDocumentException(
            sprintf('Rules cannot be stored on page %d (powermail_cond allows its records only in folders), and the site has no folder for forms to keep them in.', $formPid),
            'rules',
        );
    }

    private function allowsConditions(int $pid): bool
    {
        $page = $this->forms->findPage($pid);
        if ($page === null) {
            return false;
        }
        $doktype = Cast::int($page['doktype'] ?? 0);
        foreach ([FormRepository::CONTAINER, FormRepository::CONDITION, FormRepository::RULE] as $table) {
            if (!$this->doktypes->isRecordTypeAllowedForDoktype($table, $doktype)) {
                return false;
            }
        }

        return true;
    }

    /**
     * Pull references to records of this save ("NEW…") out of a column set; they are written in
     * the second pass. Until then the column holds nothing.
     *
     * @param array<string, int|string|float>                               $columns
     * @param list<array{0: string, 1: int|string, 2: string, 3: int|string}> $references
     */
    private function extractReferences(string $table, string $id, array &$columns, array &$references): void
    {
        foreach (self::REFERENCE_COLUMNS as $column) {
            $value = $columns[$column] ?? null;
            if (is_string($value) && str_contains($value, 'NEW')) {
                $references[] = [$table, ctype_digit($id) ? (int)$id : $id, $column, $value];
                $columns[$column] = $column === 'target_field' ? '' : 0;
            }
        }
    }

    /**
     * The field a Jev rule is attached to: powermail_cond evaluates a rule only for a start field
     * the form has. The first long text (what Jev usually reads), else the first field.
     *
     * @param array<string, mixed>      $document
     * @param array<string, int|string> $fieldRefs
     */
    private function defaultJevStartField(array $document, array $fieldRefs): int|string
    {
        $first = null;
        foreach (['textarea', 'input', null] as $type) {
            foreach (Cast::listOfMaps($document['pages'] ?? []) as $page) {
                foreach (Cast::listOfMaps($page['fields'] ?? []) as $field) {
                    $reference = $fieldRefs[Cast::string($field['id'] ?? '')] ?? null;
                    if ($reference === null) {
                        continue;
                    }
                    $first ??= $reference;
                    if ($type === null || ($field['type'] ?? '') === $type) {
                        return $reference;
                    }
                }
            }
        }

        return $first ?? 0;
    }

    /**
     * References of the second pass, then the list module's inline synchronization of every
     * translation of the form.
     *
     * @param array<string, array<int, array<string, int|string>>> $followUp
     * @param array<int, int|string>                               $moved    field uid → page reference it moved to
     * @param \Closure(int|string): (int|string)                   $resolve
     *
     * @throws WriteFailedException
     */
    private function synchronizeTranslations(int $formUid, array $followUp, array $moved, \Closure $resolve): void
    {
        $translations = $this->forms->findTranslations(FormRepository::FORM, [$formUid]);
        $state = $this->reader->state($formUid);
        $pageUids = $state === null ? [] : array_map(static fn(array $page): int => Cast::int($page['uid'] ?? 0), $state->pages);

        // A moved field's translations go to the translated target page, so the synchronization
        // below keeps them instead of removing them from the page they came from.
        $movedIntoNewPage = false;
        if ($translations !== [] && $moved !== []) {
            $fieldTranslations = $this->forms->findTranslations(FormRepository::FIELD, array_keys($moved));
            $pageTranslations = $this->forms->findTranslations(FormRepository::PAGE, $pageUids);
            foreach ($fieldTranslations as $languageId => $byOriginal) {
                foreach ($byOriginal as $originalUid => $translation) {
                    $targetPage = Cast::int($resolve($moved[$originalUid] ?? 0));
                    $translatedPage = $pageTranslations[$languageId][$targetPage] ?? null;
                    if ($translatedPage === null) {
                        $movedIntoNewPage = true;
                        continue;
                    }
                    $followUp[FormRepository::FIELD][Cast::int($translation['uid'] ?? 0)]['page'] = Cast::int($translatedPage['uid'] ?? 0);
                }
            }
        }

        if ($followUp !== []) {
            $dataHandler = $this->dataHandler($followUp, []);
            $dataHandler->process_datamap();
            $this->throwOnErrors($dataHandler);
        }

        foreach (array_keys($translations) as $languageId) {
            $rounds = $movedIntoNewPage ? 2 : 1;
            for ($round = 0; $round < $rounds; $round++) {
                $command = [FormRepository::FORM => [$formUid => ['inlineLocalizeSynchronize' => [
                    'field' => 'pages', 'language' => $languageId, 'action' => 'synchronize',
                ]]]];
                foreach ($pageUids as $pageUid) {
                    $command[FormRepository::PAGE][$pageUid]['inlineLocalizeSynchronize'] = [
                        'field' => 'fields', 'language' => $languageId, 'action' => 'synchronize',
                    ];
                }
                $dataHandler = $this->dataHandler([], $command);
                $dataHandler->process_cmdmap();
                $this->throwOnErrors($dataHandler);
            }
        }
    }

    /**
     * A copy of the form in its default language, with its pages, fields and rules: the form's own
     * document written as a new form. (DataHandler's copy command would also copy the
     * translations, but refuses to whenever the folder the form is stored in has no translation
     * for their language, which is the normal case for a sysfolder.)
     *
     * @return int the copy's uid
     *
     * @throws InvalidDocumentException
     * @throws WriteFailedException
     */
    public function duplicate(FormState $state, string $title): int
    {
        $document = $this->reader->fromState($state);
        $document['form']['uid'] = 0;
        $document['form']['title'] = $title;
        foreach ($document['pages'] as $pageIndex => $page) {
            $document['pages'][$pageIndex]['uid'] = 0;
            // Markers stay as they are, so the copy's mails read like the original's.
            foreach (array_keys($page['fields']) as $fieldIndex) {
                $document['pages'][$pageIndex]['fields'][$fieldIndex]['uid'] = 0;
            }
        }
        foreach ($document['rules'] as $ruleIndex => $rule) {
            $document['rules'][$ruleIndex]['uid'] = 0;
            foreach ($rule['when'] as $whenIndex => $when) {
                $document['rules'][$ruleIndex]['when'][$whenIndex]['uid'] = 0;
            }
        }

        return $this->save($document, null, $state->pid());
    }

    /**
     * @throws WriteFailedException
     */
    public function rename(FormState $state, string $title): void
    {
        $data = [FormRepository::FORM => [$state->uid() => ['title' => $title]]];
        $containerUid = Cast::int($state->container['uid'] ?? 0);
        if ($containerUid > 0) {
            $data[FormRepository::CONTAINER] = [$containerUid => ['title' => $title]];
        }
        $this->write($data, []);
    }

    /**
     * @throws WriteFailedException
     */
    public function setHidden(FormState $state, bool $hidden): void
    {
        $this->write([FormRepository::FORM => [$state->uid() => ['hidden' => $hidden ? 1 : 0]]], []);
    }

    /**
     * The form with its pages, fields and translations, and its condition container.
     *
     * @throws WriteFailedException
     */
    public function delete(FormState $state): void
    {
        $command = [FormRepository::FORM => [$state->uid() => ['delete' => 1]]];
        $containerUid = Cast::int($state->container['uid'] ?? 0);
        if ($containerUid > 0) {
            $command[FormRepository::CONTAINER] = [$containerUid => ['delete' => 1]];
        }
        $this->write([], $command);
    }

    /**
     * Powermail's variable name for a label: lower-case letters, digits and underscores, starting
     * with a letter, unique among $taken (the interface's markerFromLabel(), document.js).
     *
     * @param list<string> $taken
     */
    public static function markerFromLabel(string $label, array $taken = []): string
    {
        $marker = mb_strtolower($label);
        $marker = strtr($marker, ['ä' => 'ae', 'ö' => 'oe', 'ü' => 'ue', 'ß' => 'ss', 'æ' => 'ae', 'ø' => 'o', 'å' => 'a', 'œ' => 'oe']);
        if (class_exists(\Normalizer::class)) {
            $marker = (string)\Normalizer::normalize($marker, \Normalizer::FORM_KD);
        }
        $marker = (string)preg_replace('/\p{Mn}+/u', '', $marker);
        $marker = trim((string)preg_replace('/[^a-z0-9]+/', '_', $marker), '_');
        if ($marker === '' || preg_match('/^[a-z]/', $marker) !== 1) {
            $marker = 'field' . ($marker === '' ? '' : '_' . $marker);
        }
        if (!in_array($marker, $taken, true)) {
            return $marker;
        }
        for ($number = 2; ; $number++) {
            $candidate = sprintf('%s_%02d', $marker, $number);
            if (!in_array($candidate, $taken, true)) {
                return $candidate;
            }
        }
    }

    /**
     * @param array<string, array<int|string, array<string, mixed>>> $data
     * @param array<string, array<int|string, array<string, mixed>>> $command
     *
     * @throws WriteFailedException
     */
    private function write(array $data, array $command): void
    {
        $dataHandler = $this->dataHandler($data, $command);
        if ($data !== []) {
            $dataHandler->process_datamap();
        }
        if ($command !== []) {
            $dataHandler->process_cmdmap();
        }
        $this->throwOnErrors($dataHandler);
        $this->reader->reset();
    }

    /**
     * @param array<string, array<int|string, array<string, mixed>>> $data
     * @param array<string, array<int|string, array<string, mixed>>> $command
     */
    private function dataHandler(array $data, array $command): DataHandler
    {
        $dataHandler = GeneralUtility::makeInstance(DataHandler::class);
        $dataHandler->start($data, $command);

        return $dataHandler;
    }

    /**
     * @throws WriteFailedException
     */
    private function throwOnErrors(DataHandler $dataHandler): void
    {
        $errors = array_values(array_map(Cast::string(...), $dataHandler->errorLog));
        if ($errors !== []) {
            throw new WriteFailedException($errors);
        }
    }
}
