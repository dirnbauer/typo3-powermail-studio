<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Http;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use TYPO3\CMS\Core\Authentication\BackendUserAuthentication;
use TYPO3\CMS\Core\Http\HtmlResponse;
use TYPO3\CMS\Core\Site\Entity\Site;
use TYPO3\CMS\Frontend\Cache\CacheInstruction;
use Webconsulting\PowermailStudio\Preview\PreviewToken;
use Webconsulting\PowermailStudio\Preview\PreviewUrl;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * Lets a request through to the preview page type only with a valid token for the form and the
 * backend user who is logged in, marks it as a preview for the renderer, switches the page cache
 * off and tells robots and caches to keep away.
 */
final readonly class PreviewGuard implements MiddlewareInterface
{
    public const string ATTRIBUTE = 'powermail_studio.preview';

    public function __construct(private PreviewToken $token) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $site = $request->getAttribute('site');
        if (!$site instanceof Site || !in_array('webconsulting/powermail-studio', $site->getSets(), true)) {
            return $handler->handle($request);
        }
        $query = $request->getQueryParams();
        $typeNum = Cast::int($site->getSettings()->get('powermailStudio.preview.typeNum', 1764901), 1764901);
        $isPreviewType = Cast::int($query['type'] ?? 0) === $typeNum;
        $hasToken = isset($query[PreviewUrl::PARAMETER_TOKEN]) || isset($query[PreviewUrl::PARAMETER_FORM]);
        if (!$isPreviewType && !$hasToken) {
            return $handler->handle($request);
        }

        $formUid = Cast::int($query[PreviewUrl::PARAMETER_FORM] ?? 0);
        $user = $GLOBALS['BE_USER'] ?? null;
        $userUid = $user instanceof BackendUserAuthentication ? Cast::int($user->user['uid'] ?? 0) : 0;
        if (!$isPreviewType || !$this->token->isValid(Cast::string($query[PreviewUrl::PARAMETER_TOKEN] ?? ''), $formUid, $userUid)) {
            return $this->private(new HtmlResponse('This preview link is not valid (any more). Open the preview again from Powermail Studio.', 403));
        }

        $cacheInstruction = $request->getAttribute('frontend.cache.instruction', new CacheInstruction());
        if ($cacheInstruction instanceof CacheInstruction) {
            $cacheInstruction->disableCache('powermail_studio: form preview');
            $request = $request->withAttribute('frontend.cache.instruction', $cacheInstruction);
        }

        return $this->private($handler->handle($request->withAttribute(self::ATTRIBUTE, $formUid)));
    }

    private function private(ResponseInterface $response): ResponseInterface
    {
        return $response
            ->withHeader('X-Robots-Tag', 'noindex, nofollow')
            ->withHeader('Cache-Control', 'no-store, private')
            ->withHeader('Referrer-Policy', 'no-referrer');
    }
}
