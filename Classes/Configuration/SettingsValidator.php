<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Configuration;

/**
 * What the server checks before it writes site settings, for the settings view and for the mail
 * defaults on the overview and the Delivery tab alike. The address check is the interface's
 * (`isAddress()` in settings.js), so what the interface accepts while typing, the server accepts.
 *
 * Only what a request sends is checked: the mail defaults band sends four keys and is not refused
 * for a forms folder that went missing in the meantime.
 */
final readonly class SettingsValidator
{
    /** Something without spaces, an @, something, a dot, something: settings.js `EMAIL`. */
    public const string EMAIL_PATTERN = '/^[^\s@]+@[^\s@]+\.[^\s@]+$/u';

    /** Longer names and subjects are not useful in a mail header and are refused. */
    public const int MAX_LENGTH = 255;

    public static function isAddress(string $value): bool
    {
        return preg_match(self::EMAIL_PATTERN, $value) === 1;
    }

    /**
     * @param array<string, int|string|bool> $changes the flattened request (Settings::flattenInput)
     * @param Settings $current the site's settings before the change
     * @param \Closure(int): bool $pageExists
     * @param \Closure(int): bool $mayCreateIn whether the user may create records in this page
     *
     * @return array<string, string> setting key => problem: `email`, `line`, `length`, `page`, `storage`, `privacyPage`
     */
    public function validate(array $changes, Settings $current, \Closure $pageExists, \Closure $mayCreateIn): array
    {
        $problems = [];

        // An empty address means "not set": Powermail then uses what the page's plugin sets.
        foreach (['sender.email', 'receiver.email'] as $key) {
            if (array_key_exists($key, $changes)) {
                $value = (string)$changes[$key];
                if ($value !== '' && !self::isAddress($value)) {
                    $problems[$key] = 'email';
                }
            }
        }

        // Name and subject end up in mail headers: one line, of a sensible length.
        foreach (['sender.name', 'receiver.subject'] as $key) {
            if (array_key_exists($key, $changes)) {
                $value = (string)$changes[$key];
                if (preg_match('/[\r\n]/', $value) === 1) {
                    $problems[$key] = 'line';
                } elseif (mb_strlen($value) > self::MAX_LENGTH) {
                    $problems[$key] = 'length';
                }
            }
        }

        // Pages are checked when they change, so an old value does not block an unrelated save.
        if (array_key_exists('storagePid', $changes) && (int)$changes['storagePid'] !== $current->storagePid) {
            $uid = (int)$changes['storagePid'];
            if ($uid <= 0 || !$pageExists($uid)) {
                $problems['storagePid'] = 'page';
            } elseif (!$mayCreateIn($uid)) {
                $problems['storagePid'] = 'storage';
            }
        }
        $pages = ['mailStoragePid' => $current->mailStoragePid, 'confirmationPage' => $current->confirmationPage, 'newForm.privacyPage' => $current->privacyPage];
        foreach ($pages as $key => $before) {
            if (array_key_exists($key, $changes)) {
                $uid = (int)$changes[$key];
                if ($uid !== $before && $uid > 0 && !$pageExists($uid)) {
                    $problems[$key] = 'page';
                }
            }
        }

        // A privacy checkbox links to a privacy page.
        if (array_key_exists('newForm.privacyCheckbox', $changes) || array_key_exists('newForm.privacyPage', $changes)) {
            $checkbox = (bool)($changes['newForm.privacyCheckbox'] ?? $current->privacyCheckbox);
            $page = (int)($changes['newForm.privacyPage'] ?? $current->privacyPage);
            if ($checkbox && $page <= 0 && !isset($problems['newForm.privacyPage'])) {
                $problems['newForm.privacyPage'] = 'privacyPage';
            }
        }

        return $problems;
    }
}
