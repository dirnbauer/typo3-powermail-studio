<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Backend;

use Webconsulting\PowermailStudio\Backend\Controller\ApiController;
use Webconsulting\PowermailStudio\Backend\Controller\ModuleController;

/**
 * Single source of truth for Powermail Studio's twelve AJAX endpoints.
 *
 * Consumed by both Configuration/Backend/AjaxRoutes.php and ModuleController so route names,
 * HTTP methods, paths and controller targets never drift apart.
 */
final readonly class AjaxRouteRegistry
{
    public const string PREFIX = 'powermail_studio_';

    /**
     * Short route name => allowed HTTP methods.
     *
     * @var array<non-empty-string, list<non-empty-string>>
     */
    public const array ENDPOINTS = [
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
        // Editor record lock: renewed while open, released when leaving.
        'renew' => ['POST'],
        'release' => ['POST'],
    ];

    /**
     * @return list<non-empty-string>
     */
    public static function names(): array
    {
        return array_keys(self::ENDPOINTS);
    }

    /**
     * @return array<string, array{path: string, target: string, methods: list<non-empty-string>, inheritAccessFromModule: string}>
     */
    public static function definitions(): array
    {
        $routes = [];
        foreach (self::ENDPOINTS as $name => $methods) {
            $routes[self::PREFIX . $name] = [
                'path' => '/powermail-studio/' . str_replace('_', '-', $name),
                'target' => ApiController::class . '::' . lcfirst(str_replace('_', '', ucwords($name, '_'))) . 'Action',
                'methods' => $methods,
                'inheritAccessFromModule' => ModuleController::MODULE,
            ];
        }

        return $routes;
    }
}
