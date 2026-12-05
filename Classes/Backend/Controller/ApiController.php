<?php

declare(strict_types=1);

namespace Webconsulting\WebconForms\Backend\Controller;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Backend\Attribute\AsController;
use TYPO3\CMS\Core\Http\JsonResponse;
use TYPO3\CMS\Core\Site\SiteSettingsService;
use Webconsulting\WebconForms\Backend\Access;
use Webconsulting\WebconForms\Backend\Labels;
use Webconsulting\WebconForms\Backend\SiteSelection;
use Webconsulting\WebconForms\Configuration\Settings;
use Webconsulting\WebconForms\Domain\FormReader;
use Webconsulting\WebconForms\Domain\FormRepository;
use Webconsulting\WebconForms\Domain\FormValidator;
use Webconsulting\WebconForms\Domain\FormWriter;
use Webconsulting\WebconForms\Domain\Model\FormState;
use Webconsulting\WebconForms\Domain\TemplateProvider;
use Webconsulting\WebconForms\Exception\InvalidDocumentException;
use Webconsulting\WebconForms\Exception\WriteFailedException;
use Webconsulting\WebconForms\Support\Cast;

/**
 * The endpoints of the contract (spec 3.1). Every request is checked for the workspace, the
 * record's existence, the user's permissions and the record lock before anything is written.
 *
 * Errors are `{ error: { code, message, field? } }` with 400, 403, 404, 409 (changed by someone
 * else: with `document`; in use: with `usage`) and 423 (locked: with `lockedBy`).
 */
#[AsController]
final readonly class ApiController
{
    public function __construct(
        private FormReader $reader,
        private FormWriter $writer,
        private FormValidator $validator,
        private TemplateProvider $templates,
        private Access $access,
        private SiteSelection $sites,
        private SiteSettingsService $siteSettingsService,
        private Labels $labels,
        private FormRepository $forms,
    ) {
        $this->templates->setLabels(fn(string $key): string => $this->labels->get($key) === $key ? '' : $this->labels->get($key));
    }

    public function listAction(ServerRequestInterface $request): ResponseInterface
    {
        $site = $this->sites->find(Cast::string($request->getQueryParams()['site'] ?? ''));
        if ($site === null) {
            return $this->error(404, 'site.notFound', $this->labels->get('api.error.noSite'), 'site');
        }
        $this->sites->remember($site);
        $settings = Settings::fromSite($site);
        $live = $this->access->isLive();
        $mayWrite = $live && $settings->storagePid > 0 && $this->access->canWriteIn($settings->storagePid);

        return new JsonResponse([
            'site' => ['identifier' => $site->getIdentifier(), 'title' => $this->siteTitle($site)],
            'settings' => $this->settingsAnswer($settings),
            'forms' => $this->reader->summariesForSite($site),
            'templates' => $this->templates->templates(),
            'permissions' => [
                'create' => $mayWrite,
                'edit' => $live,
                'delete' => $live,
                'settings' => $this->access->isAdmin(),
            ],
        ]);
    }

    public function getAction(ServerRequestInterface $request): ResponseInterface
    {
        $state = $this->reader->state(Cast::int($request->getQueryParams()['form'] ?? 0));
        if ($state === null) {
            return $this->notFound();
        }
        if (!$this->access->canRead($state->form)) {
            return $this->forbidden();
        }
        if ($this->access->isLive() && $this->access->canEdit($state->form) && $this->access->lockedBy($state->uid()) === null) {
            // Opening a form for editing locks it for others, as FormEngine does.
            $this->access->lock($state->uid(), $state->pid());
        }

        return new JsonResponse($this->reader->fromState($state));
    }

    public function saveAction(ServerRequestInterface $request): ResponseInterface
    {
        $document = $this->payload($request);
        $baseHash = Cast::string($request->getQueryParams()['baseHash'] ?? $document['baseHash'] ?? '');
        $formUid = Cast::int(Cast::map($document['form'] ?? [])['uid'] ?? 0);
        $state = $this->reader->state($formUid);
        $refusal = $this->refuseWrite($state);
        if ($refusal !== null || $state === null) {
            return $refusal ?? $this->notFound();
        }
        if ($baseHash === '' || !hash_equals($state->hash(), $baseHash)) {
            return $this->error(409, 'conflict', $this->labels->get('api.error.conflict'), null, [
                'document' => $this->reader->fromState($state),
            ]);
        }
        if (!$this->access->canEditRules() && $this->rulesChanged($document, $state)) {
            return $this->forbidden('rules');
        }

        $problems = $this->problems($document, $state->pid());
        if (FormValidator::hasErrors($problems)) {
            return $this->error(400, 'invalid', $this->labels->get('api.error.invalid'), null, ['problems' => $problems]);
        }

        try {
            $this->writer->save($document, $state, $state->pid());
        } catch (InvalidDocumentException $exception) {
            return $this->error(400, 'invalid', $exception->getMessage(), $exception->getField());
        } catch (WriteFailedException $exception) {
            return $this->error(400, 'writeFailed', $this->labels->get('api.error.writeFailed', [$exception->getMessage()]));
        }
        $this->reader->reset();
        $saved = $this->reader->document($state->uid());
        if ($saved === null) {
            return $this->notFound();
        }

        return new JsonResponse([
            'document' => $saved,
            'messages' => array_values(array_filter($problems, static fn(array $problem): bool => $problem['severity'] !== 'error')),
        ]);
    }

    public function validateAction(ServerRequestInterface $request): ResponseInterface
    {
        $document = $this->payload($request);
        $pid = Cast::int(Cast::map($document['form'] ?? [])['pid'] ?? 0);
        $state = $this->reader->state(Cast::int(Cast::map($document['form'] ?? [])['uid'] ?? 0));
        if ($state !== null) {
            if (!$this->access->canRead($state->form)) {
                return $this->forbidden();
            }
            $pid = $state->pid();
        }

        return new JsonResponse(['problems' => $this->problems($document, $pid)]);
    }

    public function createAction(ServerRequestInterface $request): ResponseInterface
    {
        $payload = $this->payload($request);
        $site = $this->sites->find(Cast::string($payload['site'] ?? ''));
        if ($site === null) {
            return $this->error(404, 'site.notFound', $this->labels->get('api.error.noSite'), 'site');
        }
        if (!$this->access->isLive()) {
            return $this->error(403, 'liveOnly', $this->labels->get('api.error.liveOnly'));
        }
        $settings = Settings::fromSite($site);
        if ($settings->storagePid <= 0) {
            return $this->error(400, 'noStorage', $this->labels->get('api.error.noStorage'), 'site');
        }
        if (!$this->access->canWriteIn($settings->storagePid)) {
            return $this->forbidden();
        }
        $title = trim(Cast::string($payload['title'] ?? ''));
        if ($title === '') {
            return $this->error(400, 'title.empty', $this->labels->get('problem.title.empty'), 'title');
        }
        $template = Cast::string($payload['template'] ?? 'empty');
        if (!$this->templates->has($template)) {
            return $this->error(400, 'template.unknown', $this->labels->get('api.error.unknownTemplate', [$template]), 'template');
        }

        $types = array_map(static fn(array $type): string => Cast::string($type['type'] ?? ''), Cast::listOfMaps($this->reader->validationMeta($settings->storagePid)['fieldTypes']));
        $document = $this->templates->document($template, $title, $settings->storagePid, $settings, $types);
        try {
            $uid = $this->writer->save($document, null, $settings->storagePid);
        } catch (InvalidDocumentException $exception) {
            return $this->error(400, 'invalid', $exception->getMessage(), $exception->getField());
        } catch (WriteFailedException $exception) {
            return $this->error(400, 'writeFailed', $this->labels->get('api.error.writeFailed', [$exception->getMessage()]));
        }

        return $this->documentResponse($uid);
    }

    public function duplicateAction(ServerRequestInterface $request): ResponseInterface
    {
        $payload = $this->payload($request);
        $state = $this->reader->state(Cast::int($payload['form'] ?? 0));
        if ($state === null) {
            return $this->notFound();
        }
        if (!$this->access->isLive() || !$this->access->canRead($state->form) || !$this->access->canWriteIn($state->pid())) {
            return $this->forbidden();
        }
        $title = trim(Cast::string($payload['title'] ?? ''));
        try {
            $uid = $this->writer->duplicate($state, $title !== '' ? $title : Cast::string($state->form['title'] ?? ''));
        } catch (WriteFailedException $exception) {
            return $this->error(400, 'writeFailed', $this->labels->get('api.error.writeFailed', [$exception->getMessage()]));
        }

        return $this->documentResponse($uid);
    }

    public function renameAction(ServerRequestInterface $request): ResponseInterface
    {
        $payload = $this->payload($request);
        $state = $this->reader->state(Cast::int($payload['form'] ?? 0));
        $refusal = $this->refuseWrite($state);
        if ($refusal !== null || $state === null) {
            return $refusal ?? $this->notFound();
        }
        $title = trim(Cast::string($payload['title'] ?? ''));
        if ($title === '') {
            return $this->error(400, 'title.empty', $this->labels->get('problem.title.empty'), 'title');
        }
        try {
            $this->writer->rename($state, $title);
        } catch (WriteFailedException $exception) {
            return $this->error(400, 'writeFailed', $this->labels->get('api.error.writeFailed', [$exception->getMessage()]));
        }

        return $this->summaryResponse($state->uid());
    }

    public function visibilityAction(ServerRequestInterface $request): ResponseInterface
    {
        $payload = $this->payload($request);
        $state = $this->reader->state(Cast::int($payload['form'] ?? 0));
        $refusal = $this->refuseWrite($state);
        if ($refusal !== null || $state === null) {
            return $refusal ?? $this->notFound();
        }
        try {
            $this->writer->setHidden($state, Cast::bool($payload['hidden'] ?? false));
        } catch (WriteFailedException $exception) {
            return $this->error(400, 'writeFailed', $this->labels->get('api.error.writeFailed', [$exception->getMessage()]));
        }

        return $this->summaryResponse($state->uid());
    }

    public function deleteAction(ServerRequestInterface $request): ResponseInterface
    {
        $payload = $this->payload($request);
        $state = $this->reader->state(Cast::int($payload['form'] ?? 0));
        $refusal = $this->refuseWrite($state, true);
        if ($refusal !== null || $state === null) {
            return $refusal ?? $this->notFound();
        }
        $summary = $this->reader->summaryFromState($state);
        $usage = Cast::list($summary['usage'] ?? []);
        if ($usage !== [] && !Cast::bool($payload['confirmUsage'] ?? false)) {
            return $this->error(409, 'inUse', $this->labels->get('api.error.inUse'), null, ['usage' => $usage]);
        }
        try {
            $this->writer->delete($state);
        } catch (WriteFailedException $exception) {
            return $this->error(400, 'writeFailed', $this->labels->get('api.error.writeFailed', [$exception->getMessage()]));
        }
        $this->access->unlock($state->uid());

        return new JsonResponse(['deleted' => true, 'form' => $state->uid()]);
    }

    public function settingsSaveAction(ServerRequestInterface $request): ResponseInterface
    {
        $payload = $this->payload($request);
        $site = $this->sites->find(Cast::string($payload['site'] ?? ''));
        if ($site === null) {
            return $this->error(404, 'site.notFound', $this->labels->get('api.error.noSite'), 'site');
        }
        if (!$this->access->isAdmin()) {
            return $this->error(403, 'forbidden', $this->labels->get('api.error.settingsAdmin'));
        }
        $values = Settings::flattenInput(Cast::map($payload['settings'] ?? []));
        $settingsMap = [];
        foreach ($values as $key => $value) {
            $settingsMap[Settings::PREFIX . $key] = $value;
        }
        $current = $this->siteSettingsService->getUncachedSettings($site);
        $merged = [];
        foreach ($current->getIdentifiers() as $identifier) {
            $merged[$identifier] = $settingsMap[$identifier] ?? $current->get($identifier);
        }
        $newSettings = $this->siteSettingsService->createSettingsFromFormData($site, $merged);
        $diff = $this->siteSettingsService->computeSettingsDiff($site, $newSettings);
        $this->siteSettingsService->writeSettings($site, $diff->asArray());

        $saved = $this->siteSettingsService->getUncachedSettings($site);

        return new JsonResponse(['settings' => $this->settingsAnswer(Settings::fromSiteSettings($saved, in_array('webconsulting/webcon-forms', $site->getSets(), true)))]);
    }

    /**
     * The settings as the interface reads them, with the titles of the pages they name
     * (`titles`: { "712": "Forms" }), so a wrong id is noticed.
     *
     * @return array<string, mixed>
     */
    private function settingsAnswer(Settings $settings): array
    {
        $titles = [];
        foreach ([$settings->storagePid, $settings->mailStoragePid, $settings->confirmationPage, $settings->privacyPage] as $uid) {
            $page = $uid > 0 ? $this->forms->findPage($uid) : null;
            if ($page !== null) {
                $titles[(string)$uid] = Cast::string($page['title'] ?? '');
            }
        }

        return $settings->toArray() + ['titles' => $titles];
    }

    /**
     * Why the current user may not change this form now, or null.
     */
    private function refuseWrite(?FormState $state, bool $delete = false): ?ResponseInterface
    {
        if ($state === null) {
            return $this->notFound();
        }
        if (!$this->access->isLive()) {
            return $this->error(403, 'liveOnly', $this->labels->get('api.error.liveOnly'));
        }
        if (!($delete ? $this->access->canDelete($state->form) : $this->access->canEdit($state->form))) {
            return $this->forbidden();
        }
        $lockedBy = $this->access->lockedBy($state->uid());
        if ($lockedBy !== null) {
            return $this->error(423, 'locked', $this->labels->get('api.error.locked', [$lockedBy['user']]), null, ['lockedBy' => $lockedBy]);
        }

        return null;
    }

    /**
     * @param array<string, mixed> $document
     *
     * @return list<array{code: string, severity: string, message: string, at: array{kind: string, id: string}}>
     */
    private function problems(array $document, int $pid): array
    {
        return $this->validator->validate(
            $document,
            $this->reader->validationMeta($pid),
            fn(string $code, array $arguments): string => $this->labels->get('problem.' . $code, $arguments),
        );
    }

    /**
     * Whether the document's rules differ from the records (for users without rule permissions).
     *
     * @param array<string, mixed> $document
     */
    private function rulesChanged(array $document, FormState $state): bool
    {
        $current = Cast::listOfMaps($this->reader->fromState($state)['rules'] ?? []);
        $strip = static fn(array $rules): string => (string)json_encode(array_map(
            static fn(array $rule): array => array_diff_key($rule, ['title' => true]),
            $rules,
        ));

        return $strip($current) !== $strip(Cast::listOfMaps($document['rules'] ?? []));
    }

    private function documentResponse(int $formUid): ResponseInterface
    {
        $this->reader->reset();
        $document = $this->reader->document($formUid);

        return $document === null ? $this->notFound() : new JsonResponse($document);
    }

    private function summaryResponse(int $formUid): ResponseInterface
    {
        $this->reader->reset();
        $summary = $this->reader->summary($formUid);

        return $summary === null ? $this->notFound() : new JsonResponse($summary);
    }

    private function siteTitle(\TYPO3\CMS\Core\Site\Entity\Site $site): string
    {
        $title = trim(Cast::string($site->getConfiguration()['websiteTitle'] ?? ''));
        if ($title === '') {
            $title = $site->getDefaultLanguage()->getWebsiteTitle();
        }

        return $title !== '' ? $title : $site->getIdentifier();
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(ServerRequestInterface $request): array
    {
        $body = (string)$request->getBody();
        $decoded = $body !== '' ? Cast::map(json_decode($body, true)) : [];

        return $decoded !== [] ? $decoded : Cast::map($request->getParsedBody());
    }

    private function notFound(): ResponseInterface
    {
        return $this->error(404, 'notFound', $this->labels->get('api.error.notFound'), 'form');
    }

    private function forbidden(?string $field = null): ResponseInterface
    {
        return $this->error(403, 'forbidden', $this->labels->get('api.error.forbidden'), $field);
    }

    /**
     * @param array<string, mixed> $extra
     */
    private function error(int $status, string $code, string $message, ?string $field = null, array $extra = []): ResponseInterface
    {
        $error = ['code' => $code, 'message' => $message];
        if ($field !== null && $field !== '') {
            $error['field'] = $field;
        }

        return new JsonResponse(['error' => $error] + $extra, $status);
    }
}
