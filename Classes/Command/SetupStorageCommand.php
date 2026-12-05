<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Command;

use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;
use TYPO3\CMS\Core\Core\Bootstrap;
use TYPO3\CMS\Core\Database\Connection;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Database\Query\Restriction\DeletedRestriction;
use TYPO3\CMS\Core\DataHandling\DataHandler;
use TYPO3\CMS\Core\Domain\Repository\PageRepository;
use TYPO3\CMS\Core\Exception\SiteNotFoundException;
use TYPO3\CMS\Core\Site\SiteFinder;
use TYPO3\CMS\Core\Site\SiteSettingsService;
use TYPO3\CMS\Core\Utility\GeneralUtility;
use Webconsulting\PowermailStudio\Configuration\Settings;
use Webconsulting\PowermailStudio\Support\Cast;

/**
 * Gives a site its folder for forms: a sysfolder "Forms" below the site's root page, created
 * through DataHandler. Repeatable: an existing folder (the one the setting names, or a "Forms"
 * folder below the root) is reused. Existing forms are not moved.
 *
 * The setting powermailStudio.storagePid is written only with --write-setting: TYPO3's site writer
 * rewrites settings.yaml and drops its comments, so by default the command prints the line.
 */
#[AsCommand(name: 'powermail-studio:setup-storage', description: 'Create the folder for forms of a site and report the setting that points at it.')]
final class SetupStorageCommand extends Command
{
    public function __construct(
        private readonly SiteFinder $siteFinder,
        private readonly ConnectionPool $connectionPool,
        private readonly SiteSettingsService $siteSettingsService,
    ) {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this
            ->addOption('site', null, InputOption::VALUE_REQUIRED, 'Site identifier')
            ->addOption('title', null, InputOption::VALUE_REQUIRED, 'Title of the folder', 'Forms')
            ->addOption('write-setting', null, InputOption::VALUE_NONE, 'Write powermailStudio.storagePid into the site settings (rewrites settings.yaml without its comments)');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);
        $identifier = Cast::string($input->getOption('site'));
        try {
            $site = $this->siteFinder->getSiteByIdentifier($identifier);
        } catch (SiteNotFoundException) {
            $io->error(sprintf('There is no site "%s".', $identifier));

            return Command::FAILURE;
        }
        Bootstrap::initializeBackendAuthentication();

        $settings = Settings::fromSite($site);
        $title = Cast::string($input->getOption('title'), 'Forms');
        $folder = $settings->storagePid > 0 ? $this->page($settings->storagePid) : null;
        if ($folder !== null) {
            $io->writeln(sprintf('The site "%s" already stores forms in page %d "%s"; nothing created.', $identifier, $settings->storagePid, Cast::string($folder['title'] ?? '')));
            $uid = $settings->storagePid;
        } else {
            $uid = $this->existingFolder($site->getRootPageId(), $title);
            if ($uid > 0) {
                $io->writeln(sprintf('Reusing the folder %d "%s" below the root page %d.', $uid, $title, $site->getRootPageId()));
            } else {
                $uid = $this->createFolder($site->getRootPageId(), $title, $io);
                if ($uid <= 0) {
                    return Command::FAILURE;
                }
                $io->writeln(sprintf('Created the folder %d "%s" below the root page %d.', $uid, $title, $site->getRootPageId()));
            }
        }

        if ($settings->storagePid === $uid) {
            $io->writeln(sprintf('powermailStudio.storagePid is %d already.', $uid));
        } elseif ($input->getOption('write-setting')) {
            $local = $this->siteSettingsService->getLocalSettings($site)->getAll();
            $local['powermailStudio']['storagePid'] = $uid;
            $this->siteSettingsService->writeSettings($site, $local);
            $io->writeln(sprintf('Wrote powermailStudio.storagePid: %d into config/sites/%s/settings.yaml.', $uid, $identifier));
        } else {
            $io->writeln(sprintf('Add to config/sites/%s/settings.yaml:  powermailStudio.storagePid: %d', $identifier, $uid));
        }
        if (!$settings->setActive) {
            $io->warning(sprintf('The site "%s" does not use the set webconsulting/powermail-studio yet; add it to its dependencies.', $identifier));
        }

        return Command::SUCCESS;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function page(int $uid): ?array
    {
        $query = $this->connectionPool->getQueryBuilderForTable('pages');
        $query->getRestrictions()->removeAll()->add(new DeletedRestriction());
        $row = $query->select('uid', 'title')->from('pages')
            ->where(
                $query->expr()->eq('uid', $query->createNamedParameter($uid, Connection::PARAM_INT)),
                $query->expr()->eq('sys_language_uid', 0),
            )
            ->executeQuery()->fetchAssociative();

        return is_array($row) ? Cast::map($row) : null;
    }

    private function existingFolder(int $rootPageId, string $title): int
    {
        $query = $this->connectionPool->getQueryBuilderForTable('pages');
        $query->getRestrictions()->removeAll()->add(new DeletedRestriction());

        return Cast::int($query->select('uid')->from('pages')
            ->where(
                $query->expr()->eq('pid', $query->createNamedParameter($rootPageId, Connection::PARAM_INT)),
                $query->expr()->eq('doktype', $query->createNamedParameter(PageRepository::DOKTYPE_SYSFOLDER, Connection::PARAM_INT)),
                $query->expr()->eq('title', $query->createNamedParameter($title)),
                $query->expr()->eq('sys_language_uid', 0),
            )
            ->orderBy('uid')->setMaxResults(1)
            ->executeQuery()->fetchOne());
    }

    private function createFolder(int $rootPageId, string $title, SymfonyStyle $io): int
    {
        $data = ['pages' => ['NEW_forms' => [
            'pid' => $rootPageId,
            'title' => $title,
            'doktype' => PageRepository::DOKTYPE_SYSFOLDER,
            'hidden' => 0,
            'nav_hide' => 1,
        ]]];
        $dataHandler = GeneralUtility::makeInstance(DataHandler::class);
        $dataHandler->start($data, []);
        $dataHandler->process_datamap();
        if ($dataHandler->errorLog !== []) {
            $io->error(implode("\n", array_map(Cast::string(...), $dataHandler->errorLog)));

            return 0;
        }

        return Cast::int($dataHandler->substNEWwithIDs['NEW_forms'] ?? 0);
    }
}
