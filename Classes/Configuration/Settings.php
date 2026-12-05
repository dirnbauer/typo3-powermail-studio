<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Configuration;

use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Core\Site\Entity\SiteSettings;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * The site settings of the set webconsulting/powermail-studio (`powermailStudio.*`), typed.
 */
final readonly class Settings
{
    public const string PREFIX = 'powermailStudio.';

    /** Every setting the module reads and writes, with its type. */
    public const array KEYS = [
        'storagePid' => 'int',
        'mailStoragePid' => 'int',
        'sender.name' => 'string',
        'sender.email' => 'string',
        'receiver.email' => 'string',
        'receiver.subject' => 'string',
        'confirmationPage' => 'int',
        'newForm.spamProtection' => 'bool',
        'newForm.privacyCheckbox' => 'bool',
        'newForm.privacyPage' => 'int',
    ];

    public function __construct(
        public int $storagePid = 0,
        public int $mailStoragePid = 0,
        public string $senderName = '',
        public string $senderEmail = '',
        public string $receiverEmail = '',
        public string $receiverSubject = '',
        public int $confirmationPage = 0,
        public bool $spamProtection = true,
        public bool $privacyCheckbox = false,
        public int $privacyPage = 0,
        public bool $setActive = false,
    ) {}

    public static function fromSite(Site $site): self
    {
        $settings = $site->getSettings();
        $setActive = in_array('webconsulting/powermail-studio', $site->getSets(), true);

        return self::fromValues(static fn(string $key): mixed => $settings->has(self::PREFIX . $key) ? $settings->get(self::PREFIX . $key) : null, $setActive);
    }

    public static function fromSiteSettings(SiteSettings $settings, bool $setActive): self
    {
        return self::fromValues(static fn(string $key): mixed => $settings->has(self::PREFIX . $key) ? $settings->get(self::PREFIX . $key) : null, $setActive);
    }

    /**
     * @param \Closure(string): mixed $value
     */
    private static function fromValues(\Closure $value, bool $setActive): self
    {
        return new self(
            storagePid: Cast::int($value('storagePid')),
            mailStoragePid: Cast::int($value('mailStoragePid')),
            senderName: Cast::string($value('sender.name')),
            senderEmail: Cast::string($value('sender.email')),
            receiverEmail: Cast::string($value('receiver.email')),
            receiverSubject: Cast::string($value('receiver.subject')),
            confirmationPage: Cast::int($value('confirmationPage')),
            spamProtection: $value('newForm.spamProtection') === null ? true : Cast::bool($value('newForm.spamProtection')),
            privacyCheckbox: Cast::bool($value('newForm.privacyCheckbox')),
            privacyPage: Cast::int($value('newForm.privacyPage')),
            setActive: $setActive,
        );
    }

    /**
     * The shape the interface reads (the `settings` of the list response).
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'storagePid' => $this->storagePid,
            'mailStoragePid' => $this->mailStoragePid,
            'sender' => ['name' => $this->senderName, 'email' => $this->senderEmail],
            'receiver' => ['email' => $this->receiverEmail, 'subject' => $this->receiverSubject],
            'confirmationPage' => $this->confirmationPage,
            'newForm' => [
                'spamProtection' => $this->spamProtection,
                'privacyCheckbox' => $this->privacyCheckbox,
                'privacyPage' => $this->privacyPage,
            ],
            'setActive' => $this->setActive,
        ];
    }

    /**
     * Flatten what the interface sends (nested like toArray(), or already flat with dotted keys)
     * to the setting keys with their typed values. Unknown keys are dropped.
     *
     * @param array<string, mixed> $input
     *
     * @return array<string, int|string|bool>
     */
    public static function flattenInput(array $input): array
    {
        $flat = [];
        $walk = static function (array $values, string $prefix) use (&$walk, &$flat): void {
            foreach ($values as $key => $value) {
                $path = $prefix . $key;
                if (is_array($value)) {
                    $walk($value, $path . '.');
                } else {
                    $flat[$path] = $value;
                }
            }
        };
        $walk($input, '');

        $result = [];
        foreach (self::KEYS as $key => $type) {
            $candidate = $flat[$key] ?? $flat[self::PREFIX . $key] ?? null;
            if ($candidate === null) {
                continue;
            }
            $result[$key] = match ($type) {
                'int' => max(0, Cast::int($candidate)),
                'bool' => Cast::bool($candidate),
                default => trim(Cast::string($candidate)),
            };
        }

        return $result;
    }
}
