<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Backend\Controller;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Backend\Attribute\AsController;
use TYPO3\CMS\Backend\Module\ModuleProvider;
use TYPO3\CMS\Backend\Routing\UriBuilder;
use TYPO3\CMS\Backend\Template\Components\ButtonBar;
use TYPO3\CMS\Backend\Template\Components\Buttons\GenericButton;
use TYPO3\CMS\Backend\Template\Components\ComponentFactory;
use TYPO3\CMS\Backend\Template\ModuleTemplate;
use TYPO3\CMS\Backend\Template\ModuleTemplateFactory;
use TYPO3\CMS\Core\Imaging\IconFactory;
use TYPO3\CMS\Core\Imaging\IconSize;
use TYPO3\CMS\Core\Site\Entity\Site;
use Webconsulting\PowermailStudio\Backend\Access;
use Webconsulting\PowermailStudio\Backend\Labels;
use Webconsulting\PowermailStudio\Backend\SiteSelection;
use Webconsulting\PowermailStudio\Configuration\SiteSettingsReader;
use Webconsulting\PowermailStudio\Domain\FormReader;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * Content → Powermail Studio. Renders the shell the interface lives in (spec 4 and 6): the DocHeader with
 * the site selector, and `<powermail-studio-app>` with the AJAX routes and the module's own links.
 * No data in the HTML; the element loads it.
 */
#[AsController]
final readonly class ModuleController
{
    public const string MODULE = 'powermail_studio';

    /** webcon_jev's module for the decisions a rule can ask, and its route for one decision. */
    private const string JEV_MODULE = 'webcon_jev_decisions';

    /** The AJAX routes the interface calls (api.js ROUTES). */
    private const array ROUTES = ['list', 'get', 'save', 'create', 'duplicate', 'rename', 'visibility', 'delete', 'validate', 'settings_save', 'renew', 'release'];

    public function __construct(
        private ModuleTemplateFactory $moduleTemplateFactory,
        private ComponentFactory $componentFactory,
        private IconFactory $iconFactory,
        private UriBuilder $uriBuilder,
        private ModuleProvider $modules,
        private SiteSelection $sites,
        private FormReader $reader,
        private Access $access,
        private Labels $labels,
        private SiteSettingsReader $settingsReader,
    ) {}

    public function overviewAction(ServerRequestInterface $request): ResponseInterface
    {
        $view = $this->moduleTemplateFactory->create($request);
        $site = $this->sites->current($request);
        $view->setTitle($this->labels->get('module.title'));
        // The shortcut keeps the site; search and filter are added by the interface (URL state).
        $view->getDocHeaderComponent()->setShortcutContext(self::MODULE, $this->labels->get('module.title'), array_filter(['site' => $site?->getIdentifier()]));
        $this->siteMenu($view, $site, self::MODULE);
        if ($site !== null && $this->mayCreate($site)) {
            $view->addButtonToButtonBar(
                $this->actionButton('new', 'module.newForm', 'actions-plus', true),
                ButtonBar::BUTTON_POSITION_LEFT,
                1,
            );
        }
        if ($site !== null && $this->access->isAdmin()) {
            $view->addButtonToButtonBar(
                $this->componentFactory->createLinkButton()
                    ->setHref((string)$this->uriBuilder->buildUriFromRoute(self::MODULE . '.settings', ['site' => $site->getIdentifier()]))
                    ->setTitle($this->labels->get('module.settings'))
                    ->setShowLabelText(true)
                    ->setIcon($this->iconFactory->getIcon('actions-cog', IconSize::SMALL)),
                ButtonBar::BUTTON_POSITION_RIGHT,
                1,
            );
        }

        return $this->render($view, 'overview', $site, 0);
    }

    public function editAction(ServerRequestInterface $request): ResponseInterface
    {
        $view = $this->moduleTemplateFactory->create($request);
        $formUid = Cast::int($request->getQueryParams()['form'] ?? 0);
        $state = $this->reader->state($formUid);
        $site = $state === null ? $this->sites->current($request) : $this->reader->siteFor($state->pid());
        if ($site !== null) {
            $this->sites->remember($site);
        }
        $title = Cast::string($state?->form['title'] ?? '');
        $view->setTitle($title !== '' ? $title : $this->labels->get('module.title'), $this->labels->get('module.title'));
        $view->getDocHeaderComponent()->setShortcutContext(self::MODULE . '.edit', $title, ['form' => $formUid]);
        // Close, Save; undo and redo beside them. The interface enables and disables them.
        $view->addButtonToButtonBar($this->componentFactory->createCloseButton($this->overviewUri($site)), ButtonBar::BUTTON_POSITION_LEFT, 1);
        if ($state !== null) {
            $view->addButtonToButtonBar($this->actionButton('save', 'module.save', 'actions-save', true, true), ButtonBar::BUTTON_POSITION_LEFT, 2);
            $view->addButtonToButtonBar($this->actionButton('undo', 'module.undo', 'actions-undo', false, true), ButtonBar::BUTTON_POSITION_LEFT, 3);
            $view->addButtonToButtonBar($this->actionButton('redo', 'module.redo', 'actions-redo', false, true), ButtonBar::BUTTON_POSITION_LEFT, 3);
        }

        return $this->render($view, 'editor', $site, $formUid);
    }

    public function settingsAction(ServerRequestInterface $request): ResponseInterface
    {
        $view = $this->moduleTemplateFactory->create($request);
        $site = $this->sites->current($request);
        $view->setTitle($this->labels->get('module.settings'), $this->labels->get('module.title'));
        $view->getDocHeaderComponent()->setShortcutContext(self::MODULE . '.settings', $this->labels->get('module.settings'), array_filter(['site' => $site?->getIdentifier()]));
        $this->siteMenu($view, $site, self::MODULE . '.settings');
        $view->addButtonToButtonBar($this->componentFactory->createCloseButton($this->overviewUri($site)), ButtonBar::BUTTON_POSITION_LEFT, 1);
        if ($site !== null && $this->access->isAdmin()) {
            $view->addButtonToButtonBar($this->actionButton('save', 'module.save', 'actions-save', true, true), ButtonBar::BUTTON_POSITION_LEFT, 2);
            $this->siteSettingsButton($view, $site);
        }

        return $this->render($view, 'settings', $site, 0);
    }

    /**
     * A DocHeader button the interface acts on: `<button data-powermail-studio-action="save">`.
     * The element finds it by that attribute; the label is the accessible name, shown or as title.
     */
    private function actionButton(string $action, string $label, string $icon, bool $showLabel, bool $disabled = false): GenericButton
    {
        return $this->componentFactory->createGenericButton()
            ->setTag('button')
            ->setLabel($this->labels->get($label))
            ->setTitle($this->labels->get($label))
            ->setShowLabelText($showLabel)
            ->setIcon($this->iconFactory->getIcon($icon, IconSize::SMALL))
            ->setDisabled($disabled)
            ->setAttributes(['data-powermail-studio-action' => $action, 'aria-label' => $this->labels->get($label)]);
    }

    private function mayCreate(Site $site): bool
    {
        $settings = $this->settingsReader->forSite($site);

        return $this->access->isLive() && $settings->storagePid > 0 && $this->access->canWriteIn($settings->storagePid);
    }

    private function render(ModuleTemplate $view, string $mode, ?Site $site, int $formUid): ResponseInterface
    {
        $urls = [];
        foreach (self::ROUTES as $route) {
            $urls['powermail_studio_' . $route] = (string)$this->uriBuilder->buildUriFromRoute('ajax_powermail_studio_' . $route);
        }
        $links = [
            'overview' => $this->overviewUri($site),
            'edit' => str_replace('__FORM__', '__FORM__', (string)$this->uriBuilder->buildUriFromRoute(self::MODULE . '.edit', ['form' => '__FORM__'])),
            'settings' => (string)$this->uriBuilder->buildUriFromRoute(self::MODULE . '.settings', array_filter(['site' => $site?->getIdentifier()])),
        ];
        // Decisions are made in webcon_jev's own module (spec 1). Whoever may open it gets the way
        // there from the rules; everybody else picks from the decisions that exist.
        $user = $this->access->user();
        // "Used on" names pages; each leads to that page in the page module, for whoever may open it.
        if ($user !== null && $this->modules->accessGranted('web_layout', $user)) {
            $links['page'] = (string)$this->uriBuilder->buildUriFromRoute('web_layout', ['id' => '__PAGE__']);
        }
        // "12 mails received" leads to Powermail's own mail list, on the folder that holds them and
        // filtered to this form: Extbase modules take their arguments without a namespace in TYPO3 14,
        // and Powermail's list reads `filter[form]` (MailRepository::getConstraintsForFindAllInPid()).
        if ($user !== null && $this->modules->isModuleRegistered('powermail_list') && $this->modules->accessGranted('powermail_list', $user)) {
            $links['mails'] = (string)$this->uriBuilder->buildUriFromRoute('powermail_list', ['id' => '__PID__', 'filter' => ['form' => '__FORM__']]);
        }
        if ($user !== null && $this->modules->accessGranted(self::JEV_MODULE, $user)) {
            $links['jevDecisions'] = (string)$this->uriBuilder->buildUriFromRoute(self::JEV_MODULE);
            $links['jevDecision'] = (string)$this->uriBuilder->buildUriFromRoute(self::JEV_MODULE . '.edit', ['decision' => '__DECISION__']);
        }

        $view->assignMultiple([
            'view' => $mode,
            'site' => $site?->getIdentifier() ?? '',
            'form' => $formUid,
            'urls' => (string)json_encode($urls, JSON_UNESCAPED_SLASHES),
            'links' => (string)json_encode($links, JSON_UNESCAPED_SLASHES),
            'hasSite' => $site !== null || $formUid > 0,
            'live' => $this->access->isLive(),
        ]);

        return $view->renderResponse('Module/Shell');
    }

    private function siteMenu(ModuleTemplate $view, ?Site $current, string $route): void
    {
        $available = $this->sites->available();
        if (count($available) < 2) {
            return;
        }
        $menu = $view->getDocHeaderComponent()->getMenuRegistry()->makeMenu();
        $menu->setIdentifier('powermailStudioSite');
        $menu->setLabel($this->labels->get('module.site'));
        foreach ($available as $site) {
            $menu->addMenuItem(
                $menu->makeMenuItem()
                    ->setTitle($this->siteLabel($site))
                    ->setHref((string)$this->uriBuilder->buildUriFromRoute($route, ['site' => $site->getIdentifier()]))
                    ->setActive($current?->getIdentifier() === $site->getIdentifier()),
            );
        }
        $view->getDocHeaderComponent()->getMenuRegistry()->addMenu($menu);
    }

    /** Settings view, right: the same values in Site Management, with every other setting of the site. */
    private function siteSettingsButton(ModuleTemplate $view, Site $site): void
    {
        try {
            $href = (string)$this->uriBuilder->buildUriFromRoute('site_configuration.editSettings', ['site' => $site->getIdentifier()]);
        } catch (\Throwable) {
            return;
        }
        $view->addButtonToButtonBar(
            $this->componentFactory->createLinkButton()
                ->setHref($href)
                ->setTitle($this->labels->get('module.siteSettings'))
                ->setShowLabelText(true)
                ->setIcon($this->iconFactory->getIcon('module-site-settings', IconSize::SMALL)),
            ButtonBar::BUTTON_POSITION_RIGHT,
            1,
        );
    }

    private function overviewUri(?Site $site): string
    {
        return (string)$this->uriBuilder->buildUriFromRoute(self::MODULE, array_filter(['site' => $site?->getIdentifier()]));
    }

    private function siteLabel(Site $site): string
    {
        $title = trim(Cast::string($site->getConfiguration()['websiteTitle'] ?? ''));

        return $title !== '' ? sprintf('%s (%s)', $title, $site->getIdentifier()) : $site->getIdentifier();
    }
}
