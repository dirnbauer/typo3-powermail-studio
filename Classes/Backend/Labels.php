<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Backend;

use TYPO3\CMS\Core\Authentication\BackendUserAuthentication;
use TYPO3\CMS\Core\Localization\LanguageService;
use TYPO3\CMS\Core\Localization\LanguageServiceFactory;

/**
 * The extension's messages in the backend user's language.
 */
class Labels
{
    public const string FILE = 'LLL:EXT:powermail_studio/Resources/Private/Language/messages.xlf:';

    public function __construct(private readonly LanguageServiceFactory $languageServiceFactory) {}

    /**
     * @param list<string> $arguments
     */
    public function get(string $key, array $arguments = []): string
    {
        $text = $this->languageService()->sL(self::FILE . $key);
        if ($text === '') {
            return $key;
        }

        return $arguments === [] ? $text : vsprintf($text, $arguments);
    }

    /** The backend user's language: "de", "en", … */
    public function languageCode(): string
    {
        return $this->languageService()->getLocale()?->getLanguageCode() ?? 'en';
    }

    private function languageService(): LanguageService
    {
        $language = $GLOBALS['LANG'] ?? null;
        if ($language instanceof LanguageService) {
            return $language;
        }
        $user = $GLOBALS['BE_USER'] ?? null;

        return $user instanceof BackendUserAuthentication
            ? $this->languageServiceFactory->createFromUserPreferences($user)
            : $this->languageServiceFactory->create('default');
    }
}
