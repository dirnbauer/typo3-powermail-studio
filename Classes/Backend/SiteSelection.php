<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Backend;

use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Core\Site\SiteFinder;
use Webconsulting\PowermailStudio\Configuration\SiteSettingsReader;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * The sites Powermail Studio offers (those with its set or a folder for forms, inside the user's
 * mounts) and the one the user worked with last, remembered in the user's settings.
 */
class SiteSelection
{
    private const string UC_KEY = 'powermail_studio';

    public function __construct(
        private readonly SiteFinder $siteFinder,
        private readonly Access $access,
        private readonly SiteSettingsReader $settingsReader,
    ) {}

    /**
     * @return list<Site>
     */
    public function available(): array
    {
        $user = $this->access->user();
        if ($user === null) {
            return [];
        }
        $sites = [];
        foreach ($this->siteFinder->getAllSites() as $site) {
            $settings = $this->settingsReader->forSite($site);
            if (!$settings->setActive && $settings->storagePid <= 0) {
                continue;
            }
            $anchor = $settings->storagePid > 0 ? $settings->storagePid : $site->getRootPageId();
            if ($user->isAdmin() || $user->isInWebMount($anchor) !== null || $user->isInWebMount($site->getRootPageId()) !== null) {
                $sites[] = $site;
            }
        }

        return $sites;
    }

    public function find(string $identifier): ?Site
    {
        foreach ($this->available() as $site) {
            if ($site->getIdentifier() === $identifier) {
                return $site;
            }
        }

        return null;
    }

    /** The requested site, else the remembered one, else the first. */
    public function current(ServerRequestInterface $request): ?Site
    {
        $requested = Cast::string($request->getQueryParams()['site'] ?? '');
        if ($requested !== '') {
            $site = $this->find($requested);
            if ($site !== null) {
                $this->remember($site);

                return $site;
            }
        }
        $user = $this->access->user();
        $remembered = Cast::string(Cast::map($user?->uc[self::UC_KEY] ?? [])['site'] ?? '');
        if ($remembered !== '') {
            $site = $this->find($remembered);
            if ($site !== null) {
                return $site;
            }
        }

        return $this->available()[0] ?? null;
    }

    public function remember(Site $site): void
    {
        $user = $this->access->user();
        if ($user === null) {
            return;
        }
        $stored = Cast::map($user->uc[self::UC_KEY] ?? []);
        if (($stored['site'] ?? null) === $site->getIdentifier()) {
            return;
        }
        $stored['site'] = $site->getIdentifier();
        $user->uc[self::UC_KEY] = $stored;
        $user->writeUC();
    }
}
