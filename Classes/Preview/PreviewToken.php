<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Preview;

use TYPO3\CMS\Core\Crypto\HashAlgo;
use TYPO3\CMS\Core\Crypto\HashService;

/**
 * A short-lived signed token for the preview of one form, bound to one backend user:
 * "<expires>.<hmac(form|user|expires)>". Nothing is stored; the signature is the proof.
 */
final readonly class PreviewToken
{
    public const int LIFETIME = 1800;
    private const string SECRET = 'powermail_studio_preview';

    public function __construct(private HashService $hashService) {}

    public function issue(int $formUid, int $backendUserUid, ?int $now = null): string
    {
        $expires = ($now ?? time()) + self::LIFETIME;

        return $expires . '.' . $this->sign($formUid, $backendUserUid, $expires);
    }

    public function isValid(string $token, int $formUid, int $backendUserUid, ?int $now = null): bool
    {
        if ($formUid <= 0 || $backendUserUid <= 0 || preg_match('/^(\d{9,12})\.([a-f0-9]{64})$/', $token, $match) !== 1) {
            return false;
        }
        $expires = (int)$match[1];
        if ($expires < ($now ?? time())) {
            return false;
        }

        return hash_equals($this->sign($formUid, $backendUserUid, $expires), $match[2]);
    }

    private function sign(int $formUid, int $backendUserUid, int $expires): string
    {
        return $this->hashService->hmac($formUid . '|' . $backendUserUid . '|' . $expires, self::SECRET, HashAlgo::SHA256);
    }
}
