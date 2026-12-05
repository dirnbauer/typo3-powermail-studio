<?php

declare(strict_types=1);

use Webconsulting\WebconForms\Backend\Controller\ApiController;
use Webconsulting\WebconForms\Backend\Controller\ModuleController;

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
] as $name => $methods) {
    $routes['webcon_forms_' . $name] = [
        'path' => '/webcon-forms/' . str_replace('_', '-', $name),
        'target' => ApiController::class . '::' . lcfirst(str_replace('_', '', ucwords($name, '_'))) . 'Action',
        'methods' => $methods,
        'inheritAccessFromModule' => ModuleController::MODULE,
    ];
}

return $routes;
