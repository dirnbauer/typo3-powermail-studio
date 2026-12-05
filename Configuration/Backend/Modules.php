<?php

declare(strict_types=1);

use Webconsulting\WebconForms\Backend\Controller\ModuleController;

/**
 * Content → Form Studio: the forms of a site, the editor of one form, the site's settings.
 * Live workspace only in this version; the module says so.
 */
return [
    ModuleController::MODULE => [
        'parent' => 'content',
        'position' => ['bottom'],
        'access' => 'user',
        'workspaces' => 'live',
        'path' => '/module/content/forms',
        'iconIdentifier' => 'webcon-forms-module',
        // The forms of a site, not of a page: no page tree.
        'inheritNavigationComponentFromMainModule' => false,
        'labels' => 'webcon_forms.modules.forms',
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
