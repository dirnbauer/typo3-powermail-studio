<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Configuration;

use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Core\Site\SiteSettingsService;

/**
 * The module's settings of a site as they are in its settings.yaml now.
 *
 * TYPO3 keeps the resolved site configuration in the "core" cache (`sites-configuration`) without
 * checking the file's time. A write flushes that cache (SettingsFile, as the core's own writer does),
 * but a request that read the old file just before the write can store the old configuration again
 * just after the flush; every later request then reads stale settings until the next flush. Seen in
 * the lab while the frontend was being crawled: the mail defaults were saved, and the next list call
 * returned the old ones.
 *
 * So the module reads its settings from the file, and when the cached configuration disagrees it
 * has the site configuration built again (SiteConfigurationCache), which heals the frontend
 * (Powermail's TypoScript reads the cached settings) for every request after it.
 */
class SiteSettingsReader
{
    public function __construct(
        private readonly SiteSettingsService $siteSettingsService,
        private readonly SiteConfigurationCache $siteConfigurationCache,
    ) {}

    public function forSite(Site $site): Settings
    {
        $setActive = in_array('webconsulting/powermail-studio', $site->getSets(), true);
        $fresh = Settings::fromSiteSettings($this->siteSettingsService->getUncachedSettings($site), $setActive);
        if ($fresh != Settings::fromSite($site)) {
            $this->siteConfigurationCache->refresh();
        }

        return $fresh;
    }
}
