<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Configuration;

use Symfony\Component\Yaml\Exception\ParseException;
use Symfony\Component\Yaml\Yaml;
use TYPO3\CMS\Core\Core\Environment;
use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Core\Site\SiteSettingsService;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * Writes the module's settings into `config/sites/<site>/settings.yaml`, the one place they live
 * (Site Management → Settings reads and writes the same file).
 *
 * TYPO3's own writer (`SiteWriter::writeSettings()`) dumps the whole file anew: comments go, and
 * dotted keys (`powermailStudio.sender.email: …`) become a tree. Where the file keeps the keys
 * dotted, this class changes only their lines and leaves every other line as it was; a value equal
 * to the set's default is removed, as the core's writer does. Where the file holds the module's
 * keys as a tree, or the changed file would not read back as intended, the core's writer is used.
 */
class SettingsFile
{
    public function __construct(
        private readonly SiteSettingsService $siteSettingsService,
        private readonly SiteConfigurationCache $siteConfigurationCache,
    ) {}

    /**
     * @param array<string, int|string|bool> $values setting keys without prefix (Settings::KEYS) => value
     */
    public function write(Site $site, array $values): void
    {
        if ($values === []) {
            return;
        }
        $defaults = $this->siteSettingsService->getSetSettings($site);
        $changes = [];
        foreach ($values as $key => $value) {
            $identifier = Settings::PREFIX . $key;
            $changes[$identifier] = [
                'value' => $value,
                'default' => $defaults->has($identifier) && $defaults->get($identifier) === $value,
            ];
        }

        $file = Environment::getConfigPath() . '/sites/' . $site->getIdentifier() . '/settings.yaml';
        $content = is_file($file) ? (string)file_get_contents($file) : '';
        $patched = self::patch($content, $changes);
        if ($patched === null) {
            $this->writeWithCore($site, $values);

            return;
        }
        if ($patched !== $content) {
            if (!GeneralUtility::writeFile($file, $patched, true)) {
                throw new \RuntimeException('Unable to write ' . $file, 1764921001);
            }
            // The site configuration is cached in "core": that entry is built again from the files at
            // once (SiteConfigurationCache), so the window in which a parallel request can store the
            // old configuration again is as short as it gets; SiteSettingsReader heals what is left.
            $this->siteConfigurationCache->refresh();
        }
    }

    /**
     * The file with the given keys changed, or null when the lines cannot be changed safely.
     *
     * @param array<string, array{value: int|string|bool, default: bool}> $changes full identifier => new value, and whether it is the default
     */
    public static function patch(string $content, array $changes): ?string
    {
        try {
            $before = $content === '' ? [] : Yaml::parse($content);
        } catch (ParseException) {
            return null;
        }
        if ($before === null) {
            $before = [];
        }
        if (!is_array($before)) {
            return null;
        }
        // A tree (`powermailStudio: { sender: … }`) has no line per key.
        if (array_key_exists(rtrim(Settings::PREFIX, '.'), $before)) {
            return null;
        }

        $lines = $content === '' ? [] : explode("\n", rtrim($content, "\n"));
        foreach ($changes as $identifier => $change) {
            $pattern = '/^(["\']?)' . preg_quote($identifier, '/') . '\1\s*:(\s|$)/';
            $at = null;
            foreach ($lines as $index => $line) {
                if (preg_match($pattern, $line) === 1) {
                    $at = $index;
                    break;
                }
            }
            if ($change['default']) {
                if ($at !== null) {
                    array_splice($lines, $at, 1);
                }
                continue;
            }
            $line = $identifier . ': ' . Yaml::dump($change['value']);
            if ($at !== null) {
                $lines[$at] = $line;
                continue;
            }
            // A new key goes after the module's last key, or at the end.
            $last = null;
            foreach ($lines as $index => $existing) {
                if (preg_match('/^(["\']?)' . preg_quote(Settings::PREFIX, '/') . '/', $existing) === 1) {
                    $last = $index;
                }
            }
            if ($last === null) {
                $lines[] = $line;
            } else {
                array_splice($lines, $last + 1, 0, [$line]);
            }
        }
        $patched = $lines === [] ? '' : implode("\n", $lines) . "\n";

        // Read it back: the changed keys have their new values, everything else is untouched.
        try {
            $after = $patched === '' ? [] : Yaml::parse($patched);
        } catch (ParseException) {
            return null;
        }
        $after = Cast::map($after ?? []);
        foreach ($changes as $identifier => $change) {
            if ($change['default'] ? array_key_exists($identifier, $after) : ($after[$identifier] ?? null) !== $change['value']) {
                return null;
            }
            unset($before[$identifier], $after[$identifier]);
        }

        return $before === $after ? $patched : null;
    }

    /**
     * The core's way, as Site Management → Settings saves: all settings, minified against the sets.
     *
     * @param array<string, int|string|bool> $values
     */
    private function writeWithCore(Site $site, array $values): void
    {
        $current = $this->siteSettingsService->getUncachedSettings($site);
        $merged = [];
        foreach ($current->getIdentifiers() as $identifier) {
            $key = substr($identifier, strlen(Settings::PREFIX));
            $merged[$identifier] = str_starts_with($identifier, Settings::PREFIX) && array_key_exists($key, $values)
                ? $values[$key]
                : $current->get($identifier);
        }
        $newSettings = $this->siteSettingsService->createSettingsFromFormData($site, $merged);
        $diff = $this->siteSettingsService->computeSettingsDiff($site, $newSettings);
        $this->siteSettingsService->writeSettings($site, $diff->asArray());
    }
}
