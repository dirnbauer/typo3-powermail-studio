<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Domain;

use TYPO3\CMS\Core\Domain\Repository\PageRepository;
use TYPO3\CMS\Core\Exception\SiteNotFoundException;
use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Core\Site\SiteFinder;
use Webconsulting\PowermailStudio\Backend\Access;
use Webconsulting\PowermailStudio\Configuration\Settings;
use Webconsulting\PowermailStudio\Configuration\SiteSettingsReader;
use Webconsulting\PowermailStudio\Domain\Model\FormState;
use Webconsulting\PowermailStudio\Preview\PreviewUrl;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * Records → FormDocument (spec 3.2), and the overview's FormSummary.
 */
class FormReader
{
    /** @var list<array{content: int, page: int, form: int, language: int, hidden: bool, steps: bool}>|null */
    private ?array $plugins = null;

    /** @var array<int, list<string>> page uid → titles of its ancestors, root first */
    private array $paths = [];

    public function __construct(
        private readonly FormRepository $forms,
        private readonly FieldMapper $fieldMapper,
        private readonly RuleMapper $ruleMapper,
        private readonly MetaProvider $metaProvider,
        private readonly Access $access,
        private readonly PreviewUrl $previewUrl,
        private readonly SiteFinder $siteFinder,
        private readonly SiteSettingsReader $settingsReader,
    ) {}

    /** Forget what was read in this request (after a write). */
    public function reset(): void
    {
        $this->plugins = null;
    }

    public function state(int $formUid): ?FormState
    {
        $form = $this->forms->findForm($formUid);
        if ($form === null || Cast::int($form['sys_language_uid'] ?? 0) > 0) {
            return null;
        }
        $pages = $this->forms->findPages($formUid);
        $pageUids = array_map(static fn(array $page): int => Cast::int($page['uid'] ?? 0), $pages);
        $fields = array_fill_keys($pageUids, []);
        foreach ($this->forms->findFields($pageUids) as $field) {
            $fields[Cast::int($field['page'] ?? 0)][] = $field;
        }
        $container = $this->forms->findContainer($formUid);
        $conditions = $container === null ? [] : $this->forms->findConditions(Cast::int($container['uid'] ?? 0));
        $conditionUids = array_map(static fn(array $condition): int => Cast::int($condition['uid'] ?? 0), $conditions);
        $rules = array_fill_keys($conditionUids, []);
        foreach ($this->forms->findRules($conditionUids) as $rule) {
            $rules[Cast::int($rule['conditions'] ?? 0)][] = $rule;
        }

        return new FormState($form, $pages, $fields, $container, $conditions, $rules);
    }

    /**
     * @return array<string, mixed>|null
     */
    public function document(int $formUid): ?array
    {
        $state = $this->state($formUid);

        return $state === null ? null : $this->fromState($state);
    }

    /**
     * @return array<string, mixed>
     */
    public function fromState(FormState $state): array
    {
        $extraColumns = $this->extraFieldColumns();
        $pages = [];
        foreach ($state->pages as $page) {
            $pageUid = Cast::int($page['uid'] ?? 0);
            $pages[] = [
                'id' => 'page-' . $pageUid,
                'uid' => $pageUid,
                'title' => Cast::string($page['title'] ?? ''),
                'css' => Cast::string($page['css'] ?? ''),
                'fields' => array_map(
                    fn(array $field): array => $this->fieldMapper->toField($field, $extraColumns),
                    $state->fields[$pageUid] ?? [],
                ),
            ];
        }

        $fieldId = static fn(int $uid): string => 'field-' . $uid;
        $pageId = static fn(int $uid): string => 'page-' . $uid;
        $document = [
            'version' => 1,
            'hash' => $state->hash(),
            'form' => $this->formPart($state),
            'pages' => $pages,
            'rules' => [],
            'delivery' => [
                'routing' => [
                    'decision' => Cast::int($state->form['tx_webconjev_routing_decision'] ?? 0),
                    'question' => Cast::string($state->form['tx_webconjev_routing_question'] ?? ''),
                ],
            ],
        ];
        foreach ($state->conditions as $condition) {
            $rule = $this->ruleMapper->toRule($condition, $state->rules[Cast::int($condition['uid'] ?? 0)] ?? [], $fieldId, $pageId);
            $document['rules'][] = $rule;
        }
        // A stored title that is only the generated sentence reads as "no title of its own".
        foreach ($document['rules'] as $index => $rule) {
            if ($rule['title'] !== '' && $rule['title'] === RuleTitle::sentence($rule, $document)) {
                $document['rules'][$index]['title'] = '';
            }
        }
        $document['meta'] = $this->meta($state->form);

        return $document;
    }

    /**
     * The `meta` of a document for a form record (or for a new form on $pid).
     *
     * @param array<string, mixed> $form
     *
     * @return array<string, mixed>
     */
    public function meta(array $form): array
    {
        $pid = Cast::int($form['pid'] ?? 0);
        $uid = Cast::int($form['uid'] ?? 0);
        $settings = $this->settingsFor($pid);
        $user = $this->access->user();

        return [
            'fieldTypes' => $this->metaProvider->fieldTypes($pid),
            'validations' => $this->metaProvider->validations($pid),
            'operators' => $this->metaProvider->operators(),
            'jev' => $this->metaProvider->jev(),
            'conditions' => $this->metaProvider->conditions(),
            'defaults' => [
                'senderName' => $settings->senderName,
                'senderEmail' => $settings->senderEmail,
                'receiverEmail' => $settings->receiverEmail,
                'receiverSubject' => $settings->receiverSubject,
            ],
            'preview' => [
                'url' => $user === null ? '' : $this->previewUrl->forForm($uid, $pid, Cast::int($user->user['uid'] ?? 0)),
            ],
            'permissions' => [
                'edit' => $this->access->isLive() && $this->access->canEdit($form),
                'delete' => $this->access->isLive() && $this->access->canDelete($form),
                'rules' => $this->access->isLive() && $this->access->canEdit($form) && $this->access->canEditRules(),
                // The site's mail defaults (Delivery tab): written by admins only, as all site settings.
                'settings' => $this->access->isAdmin(),
            ],
        ];
    }

    /**
     * The meta the validator works with: what the server knows, not what a request says.
     *
     * @return array<string, mixed>
     */
    public function validationMeta(int $pid): array
    {
        return [
            'fieldTypes' => $this->metaProvider->fieldTypes($pid),
            'operators' => $this->metaProvider->operators(),
            'jev' => $this->metaProvider->jev(),
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    public function summary(int $formUid): ?array
    {
        $state = $this->state($formUid);

        return $state === null ? null : $this->summaryFromState($state);
    }

    /**
     * @return array<string, mixed>
     */
    public function summaryFromState(FormState $state): array
    {
        $fields = 0;
        foreach ($state->fields as $pageFields) {
            $fields += count($pageFields);
        }
        $jev = Cast::int($state->form['tx_webconjev_routing_decision'] ?? 0) > 0;
        foreach ($state->rules as $rules) {
            foreach ($rules as $rule) {
                $jev = $jev || Operators::isJev(Operators::keyFor(Cast::int($rule['ops'] ?? 0)) ?? '');
            }
        }
        $page = $this->forms->findPage($state->pid());

        return $this->formPart($state) + [
            'pages' => count($state->pages),
            'fields' => $fields,
            'rules' => count($state->conditions),
            'jev' => $jev,
            'location' => [
                'pid' => $state->pid(),
                'title' => Cast::string($page['title'] ?? ''),
            ],
        ];
    }

    /**
     * The forms of a site: those in its storage folder and those anywhere else in its page tree.
     *
     * @return list<array<string, mixed>>
     */
    public function summariesForSite(Site $site): array
    {
        $summaries = [];
        foreach ($this->forms->findDefaultForms() as $form) {
            if (!$this->belongsTo(Cast::int($form['pid'] ?? 0), $site) || !$this->access->canRead($form)) {
                continue;
            }
            $state = $this->state(Cast::int($form['uid'] ?? 0));
            if ($state !== null) {
                $summaries[] = $this->summaryFromState($state);
            }
        }

        return $summaries;
    }

    public function settingsFor(int $pid): Settings
    {
        $site = $this->siteFor($pid);

        return $site === null ? new Settings() : $this->settingsReader->forSite($site);
    }

    public function siteFor(int $pid): ?Site
    {
        if ($pid <= 0) {
            return null;
        }
        try {
            $site = $this->siteFinder->getSiteByPageId($pid);
        } catch (SiteNotFoundException) {
            return null;
        }

        return $site;
    }

    /**
     * Pages (tt_content plugins) that show the form or one of its translations.
     *
     * @param list<int> $translationUids
     *
     * Each entry is one plugin: the page of the site (title in the plugin's language, the path of its
     * ancestors to tell same-named pages apart), the language, whether the user may open the page,
     * its address in the frontend, and whether the plugin shows the form step by step.
     *
     * @return list<array{page: int, pageTitle: string, content: int, language: int, hidden: bool, path: list<string>, languageTitle: string, access: bool, url: string, steps: bool}>
     */
    public function usage(int $formUid, array $translationUids = []): array
    {
        $this->plugins ??= $this->forms->findPlugins();
        $uids = array_merge([$formUid], $translationUids);
        $usage = [];
        foreach ($this->plugins as $plugin) {
            if (!in_array($plugin['form'], $uids, true)) {
                continue;
            }
            $default = $this->forms->findPage($plugin['page']);
            if ($default === null) {
                continue;
            }
            $page = $default;
            if ($plugin['language'] > 0) {
                // The page as visitors of that language see it.
                $page = $this->forms->findPageTranslation($plugin['page'], $plugin['language']) ?? $page;
            }
            $site = $this->siteFor($plugin['page']);
            $usage[] = [
                'page' => $plugin['page'],
                'pageTitle' => Cast::string($page['title'] ?? ''),
                'content' => $plugin['content'],
                'language' => $plugin['language'],
                'hidden' => $plugin['hidden'] || Cast::bool($page['hidden'] ?? false),
                'path' => $this->pathOf(Cast::int($default['pid'] ?? 0)),
                'languageTitle' => $this->languageTitle($site, $plugin['language']),
                'access' => $this->access->canShowPage($default),
                'url' => self::isViewable($default) ? $this->frontendUrl($site, $plugin['page'], $plugin['language']) : '',
                'steps' => $plugin['steps'],
            ];
        }

        return $usage;
    }

    /**
     * @return array<string, mixed>
     */
    private function formPart(FormState $state): array
    {
        $form = $state->form;
        $uid = $state->uid();
        $translations = $this->forms->findTranslations(FormRepository::FORM, [$uid]);
        $translationUids = [];
        foreach ($translations as $byOriginal) {
            foreach ($byOriginal as $row) {
                $translationUids[] = Cast::int($row['uid'] ?? 0);
            }
        }

        return [
            'uid' => $uid,
            'pid' => $state->pid(),
            'title' => Cast::string($form['title'] ?? ''),
            'hidden' => Cast::bool($form['hidden'] ?? false),
            'note' => '',
            'css' => Cast::string($form['css'] ?? ''),
            'changed' => Cast::int($form['tstamp'] ?? 0),
            'usage' => $this->usage($uid, $translationUids),
            'mails' => $this->mails(array_merge([$uid], $translationUids)),
            'languages' => $this->languages($state, $translations),
            'lockedBy' => $this->access->lockedBy($uid),
        ];
    }

    /**
     * Count and date of the last mail, the folder that holds them, and whether the user may open it
     * (for the link to Powermail's mail list).
     *
     * @param list<int> $formUids
     *
     * @return array{count: int, last: int, folder: int, access: bool}
     */
    private function mails(array $formUids): array
    {
        $statistics = $this->forms->mailStatistics($formUids);
        $folder = $statistics['count'] > 0 ? $this->forms->mailFolder($formUids) : 0;
        $row = $folder > 0 ? $this->forms->findPage($folder) : null;

        return $statistics + ['folder' => $folder, 'access' => $row !== null && $this->access->canShowPage($row)];
    }

    /**
     * Titles of a page and its ancestors up to the site's root, root first (the path behind a page's
     * title that tells pages of the same name apart).
     *
     * @return list<string>
     */
    private function pathOf(int $uid): array
    {
        if ($uid <= 0) {
            return [];
        }
        if (isset($this->paths[$uid])) {
            return $this->paths[$uid];
        }
        $titles = [];
        $seen = [];
        for ($current = $uid; $current > 0 && !isset($seen[$current]) && count($titles) < 20; ) {
            $seen[$current] = true;
            $row = $this->forms->findPage($current);
            if ($row === null) {
                break;
            }
            array_unshift($titles, Cast::string($row['title'] ?? ''));
            if (Cast::bool($row['is_siteroot'] ?? false)) {
                break;
            }
            $current = Cast::int($row['pid'] ?? 0);
        }

        return $this->paths[$uid] = $titles;
    }

    private function languageTitle(?Site $site, int $languageId): string
    {
        if ($site === null) {
            return '';
        }
        try {
            return $site->getLanguageById($languageId)->getTitle();
        } catch (\InvalidArgumentException) {
            return '';
        }
    }

    /**
     * Whether the frontend shows this page at all: folders, spacers and the recycler (255, no constant left in 14.3) have no address
     * (TYPO3's own "View" button is off for them too).
     *
     * @param array<string, mixed> $page
     */
    private static function isViewable(array $page): bool
    {
        return !in_array(Cast::int($page['doktype'] ?? 1), [PageRepository::DOKTYPE_SYSFOLDER, PageRepository::DOKTYPE_SPACER, 255], true);
    }

    /** The page's address in the frontend, in the plugin's language; empty when there is none. */
    private function frontendUrl(?Site $site, int $page, int $languageId): string
    {
        if ($site === null) {
            return '';
        }
        try {
            return (string)$site->getRouter()->generateUri($page, ['_language' => $languageId]);
        } catch (\Throwable) {
            return '';
        }
    }

    /**
     * @param array<int, array<int, array<string, mixed>>> $translations language → original uid → row
     *
     * @return list<array{id: int, title: string, form: int, complete: bool}>
     */
    private function languages(FormState $state, array $translations): array
    {
        if ($translations === []) {
            return [];
        }
        $site = $this->siteFor($state->pid());
        $pageUids = array_map(static fn(array $page): int => Cast::int($page['uid'] ?? 0), $state->pages);
        $fieldUids = array_keys($state->fieldsByUid());
        $pageTranslations = $this->forms->findTranslations(FormRepository::PAGE, $pageUids);
        $fieldTranslations = $this->forms->findTranslations(FormRepository::FIELD, $fieldUids);

        $languages = [];
        foreach ($translations as $languageId => $byOriginal) {
            $row = $byOriginal[$state->uid()] ?? null;
            if ($row === null) {
                continue;
            }
            $title = 'Language ' . $languageId;
            if ($site !== null) {
                try {
                    $title = $site->getLanguageById($languageId)->getTitle();
                } catch (\InvalidArgumentException) {
                    // A translation into a language the site no longer has.
                }
            }
            $complete = count(array_intersect_key($pageTranslations[$languageId] ?? [], array_flip($pageUids))) === count($pageUids)
                && count(array_intersect_key($fieldTranslations[$languageId] ?? [], array_flip($fieldUids))) === count($fieldUids);
            $languages[] = [
                'id' => $languageId,
                'title' => $title,
                'form' => Cast::int($row['uid'] ?? 0),
                'complete' => $complete,
            ];
        }
        usort($languages, static fn(array $a, array $b): int => $a['id'] <=> $b['id']);

        return $languages;
    }

    /**
     * Editable columns of the field table the document does not map: they travel in `extra`.
     *
     * @return list<string>
     */
    public function extraFieldColumns(): array
    {
        $columns = array_keys(Cast::map(Cast::map($GLOBALS['TCA'][FormRepository::FIELD] ?? [])['columns'] ?? []));

        return array_values(array_diff($columns, array_values(FieldMapper::COLUMNS), FieldMapper::SYSTEM_COLUMNS));
    }

    private function belongsTo(int $pid, Site $site): bool
    {
        return $this->siteFor($pid)?->getIdentifier() === $site->getIdentifier();
    }
}
