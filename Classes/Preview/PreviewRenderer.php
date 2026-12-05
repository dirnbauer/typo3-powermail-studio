<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Preview;

use Psr\Http\Message\ServerRequestInterface;
use TYPO3\CMS\Core\Attribute\AsAllowedCallable;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Routing\PageArguments;
use TYPO3\CMS\Core\TypoScript\FrontendTypoScript;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use TYPO3\CMS\Frontend\ContentObject\ContentObjectRenderer;
use Webconsulting\PowermailStudio\Domain\FormRepository;
use Webconsulting\PowermailStudio\Http\PreviewGuard;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * USER object of the preview page type: renders the Powermail plugin for one form exactly as the
 * site renders a Powermail content element (tt_content.powermail_pi1), from a content record that
 * exists only in memory. Which form is decided by {@see PreviewGuard}, never by a parameter.
 */
final class PreviewRenderer
{
    public function __construct(
        private readonly FormRepository $forms,
        private readonly ConnectionPool $connectionPool,
    ) {}

    /**
     * @param array<string, mixed> $configuration
     */
    #[AsAllowedCallable]
    public function render(string $content, array $configuration, ServerRequestInterface $request): string
    {
        $formUid = Cast::int($request->getAttribute(PreviewGuard::ATTRIBUTE));
        $form = $this->forms->findForm($formUid);
        if ($form === null) {
            return '';
        }
        $typoScript = $request->getAttribute('frontend.typoscript');
        if (!$typoScript instanceof FrontendTypoScript) {
            return '';
        }
        $setup = $typoScript->getSetupArray();
        $contentSetup = Cast::map($setup['tt_content.'] ?? []);
        if (!isset($contentSetup['powermail_pi1'])) {
            return '';
        }

        $routing = $request->getAttribute('routing');
        $pageId = $routing instanceof PageArguments ? $routing->getPageId() : 0;
        $row = array_replace($this->emptyContentRow(), [
            'uid' => 0,
            'pid' => $pageId,
            'CType' => 'powermail_pi1',
            'header' => '',
            'header_layout' => '100',
            'sys_language_uid' => 0,
            'colPos' => 0,
            'layout' => 0,
            'frame_class' => 'default',
            'space_before_class' => '',
            'space_after_class' => '',
            'pi_flexform' => $this->flexForm($formUid, Cast::int($form['pid'] ?? 0)),
        ]);
        $cObj = GeneralUtility::makeInstance(ContentObjectRenderer::class);
        $cObj->setRequest($request);
        $cObj->start($row, 'tt_content');

        return $cObj->cObjGetSingle(Cast::string($contentSetup['powermail_pi1']), Cast::map($contentSetup['powermail_pi1.'] ?? []), 'tt_content.powermail_pi1');
    }

    /**
     * Every column of tt_content with its default: the site's content rendering (record
     * transformation, data processors) expects a complete record.
     *
     * @return array<string, mixed>
     */
    private function emptyContentRow(): array
    {
        $row = [];
        $columns = $this->connectionPool->getConnectionForTable('tt_content')->createSchemaManager()->introspectTable('tt_content')->getColumns();
        foreach ($columns as $column) {
            $default = $column->getDefault();
            $numeric = in_array($column->getType()::class, [
                \Doctrine\DBAL\Types\IntegerType::class,
                \Doctrine\DBAL\Types\SmallIntType::class,
                \Doctrine\DBAL\Types\BigIntType::class,
                \Doctrine\DBAL\Types\BooleanType::class,
                \Doctrine\DBAL\Types\FloatType::class,
                \Doctrine\DBAL\Types\DecimalType::class,
            ], true);
            $row[$column->getName()] = $default ?? ($numeric ? 0 : ($column->getNotnull() ? '' : null));
            if ($numeric && is_string($row[$column->getName()]) && is_numeric($row[$column->getName()])) {
                $row[$column->getName()] = (int)$row[$column->getName()];
            }
        }

        return $row;
    }

    private function flexForm(int $formUid, int $formPid): string
    {
        $fields = [
            'settings.flexform.main.form' => (string)$formUid,
            'settings.flexform.main.moresteps' => '0',
            'settings.flexform.main.confirmation' => '0',
            'settings.flexform.main.optin' => '0',
            'settings.flexform.main.pid' => (string)$formPid,
        ];
        $xml = '<?xml version="1.0" encoding="utf-8" standalone="yes" ?><T3FlexForms><data><sheet index="main"><language index="lDEF">';
        foreach ($fields as $name => $value) {
            $xml .= sprintf('<field index="%s"><value index="vDEF">%s</value></field>', htmlspecialchars($name), htmlspecialchars($value));
        }

        return $xml . '</language></sheet></data></T3FlexForms>';
    }
}
