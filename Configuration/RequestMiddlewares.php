<?php

declare(strict_types=1);

use Webconsulting\PowermailStudio\Http\PreviewGuard;

return [
    'frontend' => [
        'webconsulting/powermail-studio/preview-guard' => [
            'target' => PreviewGuard::class,
            'after' => [
                'typo3/cms-frontend/site',
                'typo3/cms-frontend/backend-user-authentication',
                'typo3/cms-frontend/authentication',
            ],
            'before' => [
                'typo3/cms-frontend/page-resolver',
            ],
        ],
    ],
];
