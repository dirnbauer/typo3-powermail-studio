<?php

declare(strict_types=1);

/*
 * The lab's autoloader with this package's test namespace, then the testing framework's own
 * bootstrap (directories for the test instances below the lab's public/typo3temp/).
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
    $testbase = new \TYPO3\TestingFramework\Core\Testbase();
    $testbase->defineOriginalRootPath();
    $testbase->createDirectory(ORIGINAL_ROOT . 'typo3temp/var/tests');
    $testbase->createDirectory(ORIGINAL_ROOT . 'typo3temp/var/transient');
})();
