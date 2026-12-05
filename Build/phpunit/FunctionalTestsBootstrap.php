<?php

declare(strict_types=1);

/*
 * The lab's autoloader with this package's test namespace, then the testing framework's own
 * bootstrap (directories for the test instances below the lab's public/typo3temp/).
 */
(static function (): void {
    $loader = require __DIR__ . '/../../../../vendor/autoload.php';
    $loader->addPsr4('Webconsulting\\PowermailStudio\\Tests\\', __DIR__ . '/../../Tests/');
    $testbase = new \TYPO3\TestingFramework\Core\Testbase();
    $testbase->defineOriginalRootPath();
    $testbase->createDirectory(ORIGINAL_ROOT . 'typo3temp/var/tests');
    $testbase->createDirectory(ORIGINAL_ROOT . 'typo3temp/var/transient');
})();
