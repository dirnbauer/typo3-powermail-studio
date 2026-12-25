<?php

declare(strict_types=1);

use Webconsulting\PowermailStudio\Backend\AjaxRouteRegistry;

/**
 * The twelve AJAX endpoints of Powermail Studio.
 * Each inherits the module's access; table, page and lock checks happen in the controller.
 */
return AjaxRouteRegistry::definitions();
