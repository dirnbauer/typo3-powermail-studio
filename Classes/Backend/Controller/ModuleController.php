<?php

declare(strict_types=1);

namespace Webconsulting\WebconForms\Backend\Controller;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Backend\Attribute\AsController;
use TYPO3\CMS\Backend\Module\ModuleProvider;
use TYPO3\CMS\Backend\Routing\UriBuilder;
use TYPO3\CMS\Backend\Template\Components\ButtonBar;
use TYPO3\CMS\Backend\Template\Components\ComponentFactory;
use TYPO3\CMS\Backend\Template\ModuleTemplate;
use TYPO3\CMS\Backend\Template\ModuleTemplateFactory;
use TYPO3\CMS\Core\Imaging\IconFactory;
use TYPO3\CMS\Core\Imaging\IconSize;
use TYPO3\CMS\Core\Site\Entity\Site;
use Webconsulting\WebconForms\Backend\Access;
use Webconsulting\WebconForms\Backend\Labels;
use Webconsulting\WebconForms\Backend\SiteSelection;
use Webconsulting\WebconForms\Domain\FormReader;
use Webconsulting\WebconForms\Support\Cast;

/**
 * Content → Form Studio. Renders the shell the interface lives in (spec 4 and 6): the DocHeader with
 * the site selector, and `<webcon-forms-app>` with the AJAX routes and the module's own links.
 * No data in the HTML; the element loads it.
 */
#[AsController]
final readonly class ModuleController
{
    public const string MODULE = 'webcon_forms';

    /** webcon_jev's module for the decisions a rule can ask, and its route for one decision. */
    private const string JEV_MODULE = 'webcon_jev_decisions';

    /** The AJAX routes the interface calls (api.js ROUTES). */
    private const array ROUTES = ['list', 'get', 'save', 'create', 'duplicate', 'rename', 'visibility', 'delete', 'validate', 'settings_save'];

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
    ) {}

    public function overviewAction(ServerRequestInterface $request): ResponseInterface
    {
        $view = $this->moduleTemplateFactory->create($request);
        $site = $this->sites->current($request);
        $view->setTitle($this->labels->get('module.title'));
        $view->getDocHeaderComponent()->setShortcutContext(self::MODULE, $this->labels->get('module.title'), array_filter(['site' => $site?->getIdentifier()]));
        $this->siteMenu($view, $site, self::MODULE);
        if ($site !== null) {
            $this->settingsButton($view, $site);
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
        $view->addButtonToButtonBar(
            $this->componentFactory->createLinkButton()
                ->setHref($this->overviewUri($site))
                ->setTitle($this->labels->get('module.back'))
                ->setShowLabelText(true)
                ->setIcon($this->iconFactory->getIcon('actions-view-go-back', IconSize::SMALL)),
            ButtonBar::BUTTON_POSITION_LEFT,
            1,
        );

        return $this->render($view, 'editor', $site, $formUid);
    }

    public function settingsAction(ServerRequestInterface $request): ResponseInterface
    {
        $view = $this->moduleTemplateFactory->create($request);
        $site = $this->sites->current($request);
        $view->setTitle($this->labels->get('module.settings'), $this->labels->get('module.title'));
        $this->siteMenu($view, $site, self::MODULE . '.settings');
        if ($site !== null) {
            $this->settingsButton($view, $site);
        }

        return $this->render($view, 'settings', $site, 0);
    }

    private function render(ModuleTemplate $view, string $mode, ?Site $site, int $formUid): ResponseInterface
    {
        $urls = [];
        foreach (self::ROUTES as $route) {
            $urls['webcon_forms_' . $route] = (string)$this->uriBuilder->buildUriFromRoute('ajax_webcon_forms_' . $route);
        }
        $links = [
            'overview' => $this->overviewUri($site),
            'edit' => str_replace('__FORM__', '__FORM__', (string)$this->uriBuilder->buildUriFromRoute(self::MODULE . '.edit', ['form' => '__FORM__'])),
            'settings' => (string)$this->uriBuilder->buildUriFromRoute(self::MODULE . '.settings', array_filter(['site' => $site?->getIdentifier()])),
        ];
        // Decisions are made in webcon_jev's own module (spec 1). Whoever may open it gets the way
        // there from the rules; everybody else picks from the decisions that exist.
        $user = $this->access->user();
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
        $menu->setIdentifier('webconFormsSite');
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

    private function settingsButton(ModuleTemplate $view, Site $site): void
    {
        if (!$this->access->isAdmin()) {
            return;
        }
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
                ->setIcon($this->iconFactory->getIcon('actions-cog', IconSize::SMALL)),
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
