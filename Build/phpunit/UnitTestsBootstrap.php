<?php

declare(strict_types=1);

/*
 * The lab's autoloader, plus this package's test namespace (a path package's autoload-dev is not
 * part of the root project's autoloader).
 */
(static function (): void {
    $loader = require __DIR__ . '/../../../../vendor/autoload.php';
    $loader->addPsr4('Webconsulting\\PowermailStudio\\Tests\\', __DIR__ . '/../../Tests/');
})();
