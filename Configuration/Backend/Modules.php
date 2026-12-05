<?php

declare(strict_types=1);

use Webconsulting\PowermailStudio\Backend\Controller\ModuleController;

/**
 * Content → Powermail Studio: the forms of a site, the editor of one form, the site's settings.
 * Live workspace only in this version; the module says so.
 */
return [
    ModuleController::MODULE => [
        'parent' => 'content',
        'position' => ['bottom'],
        'access' => 'user',
        'workspaces' => 'live',
        'path' => '/module/content/powermail-studio',
        'iconIdentifier' => 'module-taskcenter',
        // The forms of a site, not of a page: no page tree.
        'inheritNavigationComponentFromMainModule' => false,
        'labels' => 'powermail_studio.modules.studio',
        'routes' => [
            '_default' => [
                'target' => ModuleController::class . '::overviewAction',
            ],
            'edit' => [
                'path' => '/edit',
                'target' => ModuleController::class . '::editAction',
            ],
            'settings' => [
                'path' => '/settings',
                'target' => ModuleController::class . '::settingsAction',
            ],
        ],
    ],
];
