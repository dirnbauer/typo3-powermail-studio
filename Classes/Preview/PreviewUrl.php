<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Preview;

use TYPO3\CMS\Core\Exception\SiteNotFoundException;
use TYPO3\CMS\Core\Site\SiteFinder;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * The URL of a form's preview: the site's root page with the preview page type, the form and a
 * token for the current backend user.
 */
final readonly class PreviewUrl
{
    public const string PARAMETER_FORM = 'powermail_studio_form';
    public const string PARAMETER_TOKEN = 'powermail_studio_token';

    public function __construct(
        private SiteFinder $siteFinder,
        private PreviewToken $token,
    ) {}

    public function forForm(int $formUid, int $formPid, int $backendUserUid): string
    {
        if ($formUid <= 0 || $backendUserUid <= 0) {
            return '';
        }
        try {
            $site = $this->siteFinder->getSiteByPageId($formPid);
        } catch (SiteNotFoundException) {
            return '';
        }
        if (!in_array('webconsulting/powermail-studio', $site->getSets(), true)) {
            return '';
        }

        $typeNum = Cast::int($site->getSettings()->get('powermailStudio.preview.typeNum', 1764901), 1764901);

        return (string)$site->getRouter()->generateUri($site->getRootPageId(), [
            'type' => $typeNum,
            self::PARAMETER_FORM => $formUid,
            self::PARAMETER_TOKEN => $this->token->issue($formUid, $backendUserUid),
        ]);
    }
}
