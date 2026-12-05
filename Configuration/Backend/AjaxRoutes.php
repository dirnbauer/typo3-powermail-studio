<?php

declare(strict_types=1);

use Webconsulting\PowermailStudio\Backend\Controller\ApiController;
use Webconsulting\PowermailStudio\Backend\Controller\ModuleController;

/**
 * The ten endpoints of the contract (docs/plans/2026-12-04-form-studio-spec.md, section 3.1).
 * Each inherits the module's access; table, page and lock checks happen in the controller.
 */
$routes = [];
foreach ([
    'list' => ['GET'],
    'get' => ['GET'],
    'save' => ['POST'],
    'create' => ['POST'],
    'duplicate' => ['POST'],
    'rename' => ['POST'],
    'visibility' => ['POST'],
    'delete' => ['POST'],
    'validate' => ['POST'],
    'settings_save' => ['POST'],
    // The editor's lock: renewed while it is open, released when it is left (spec 3.1 addendum).
    'renew' => ['POST'],
    'release' => ['POST'],
] as $name => $methods) {
    $routes['powermail_studio_' . $name] = [
        'path' => '/powermail-studio/' . str_replace('_', '-', $name),
        'target' => ApiController::class . '::' . lcfirst(str_replace('_', '', ucwords($name, '_'))) . 'Action',
        'methods' => $methods,
        'inheritAccessFromModule' => ModuleController::MODULE,
    ];
}

return $routes;
