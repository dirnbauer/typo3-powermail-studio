<?php

declare(strict_types=1);

/**
 * The interface's ES modules import `lit` and TYPO3's backend modules, both published by core.
 */
return [
    'dependencies' => ['core', 'backend'],
    'imports' => [
        '@webconsulting/powermail-studio/' => 'EXT:powermail_studio/Resources/Public/JavaScript/',
    ],
];
