<?php

declare(strict_types=1);

/*
 * The lab's autoloader, plus this package's test namespace (a path package's autoload-dev is not
 * part of the root project's autoloader).
 */
(static function (): void {
    // In the TYPO3 lab (packages/webcon_forms) the lab's autoloader, in a clone on its own .Build/vendor.
    $candidates = [__DIR__ . '/../../../../vendor/autoload.php', __DIR__ . '/../../.Build/vendor/autoload.php'];
    $autoload = current(array_filter($candidates, 'is_file'));
    if ($autoload === false) {
        throw new \RuntimeException('No autoloader: run composer install in the lab or in this repository.', 1764950001);
    }
    $loader = require $autoload;
    $loader->addPsr4('Webconsulting\\PowermailStudio\\Tests\\', __DIR__ . '/../../Tests/');
})();
