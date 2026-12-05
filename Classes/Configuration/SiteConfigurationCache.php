<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Configuration;

use TYPO3\CMS\Core\Cache\CacheManager;
use TYPO3\CMS\Core\Site\SiteFinder;

/**
 * Makes TYPO3 read the site configuration from the files again, without flushing the whole "core"
 * cache.
 *
 * The core's settings writer flushes all of "core" (SiteSettingsService::writeSettings()). The next
 * request then rebuilds everything in it, the TCA schema too, and in the lab that cold bootstrap failed
 * for a logged-in administrator: EXT:form's FormPersistenceManager was built with the admin panel's
 * event dispatcher during TcaSchemaFactory::rebuild() and threw a TypeError — the preview answered 500
 * right after a save of the mail defaults. Only the resolved site configuration depends on
 * settings.yaml (the site settings' own entry is keyed by the configuration and changes by itself), so
 * only that entry is removed and built again at once.
 */
class SiteConfigurationCache
{
    /** SiteConfiguration::CACHE_IDENTIFIER, private in the core. */
    private const string ENTRY = 'sites-configuration';

    public function __construct(
        private readonly CacheManager $cacheManager,
        private readonly SiteFinder $siteFinder,
    ) {}

    public function refresh(): void
    {
        $this->cacheManager->getCache('core')->remove(self::ENTRY);
        $this->siteFinder->getAllSites(false);
    }
}
