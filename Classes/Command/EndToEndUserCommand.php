<?php

declare(strict_types=1);

namespace Webconsulting\PowermailStudio\Command;

use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputArgument;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Input\InputOption;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Console\Style\SymfonyStyle;
use Webconsulting\PowermailStudio\Exception\EndToEndUserException;
use Webconsulting\PowermailStudio\Support\Cast;
use Webconsulting\PowermailStudio\Testing\EndToEndUser;

/**
 * A backend admin for one run of the end-to-end journey (Tests/Acceptance/backend.e2e.mjs),
 * see Build/e2e.sh:
 *
 *   powermail-studio:e2e-user create --password-file=<file>   random password into <file> (0600), nothing else printed
 *   powermail-studio:e2e-user remove                          the user and what its login left, gone
 *
 * Refuses the Production context, without an override. Both directions are repeatable: create
 * gives an existing marked user a new password, remove without a user does nothing.
 */
#[AsCommand(name: 'powermail-studio:e2e-user', description: 'Create or remove the temporary backend admin of a Powermail Studio end-to-end run (never in Production).')]
final class EndToEndUserCommand extends Command
{
    public function __construct(private readonly EndToEndUser $endToEndUser)
    {
        parent::__construct();
    }

    protected function configure(): void
    {
        $this
            ->addArgument('action', InputArgument::REQUIRED, '"create" or "remove"')
            ->addOption('username', null, InputOption::VALUE_REQUIRED, 'User name', EndToEndUser::DEFAULT_USERNAME)
            ->addOption('password-file', null, InputOption::VALUE_REQUIRED, 'create: the file that receives the password (mode 0600; its folder must exist)')
            ->addOption('language', null, InputOption::VALUE_REQUIRED, 'create: the backend language of the user ("en", "de", …)', 'en')
            ->addOption('adopt-uid', null, InputOption::VALUE_REQUIRED, 'remove: also remove this unmarked legacy user, if it has the user name', '0');
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        $io = new SymfonyStyle($input, $output);
        $action = Cast::string($input->getArgument('action'));
        $username = Cast::string($input->getOption('username'), EndToEndUser::DEFAULT_USERNAME);
        try {
            return match ($action) {
                'create' => $this->create($username, Cast::string($input->getOption('password-file')), Cast::string($input->getOption('language'), 'en'), $io),
                'remove' => $this->remove($username, Cast::int($input->getOption('adopt-uid')), $io),
                default => throw new EndToEndUserException(sprintf('Unknown action "%s": use "create" or "remove".', $action)),
            };
        } catch (EndToEndUserException $exception) {
            $io->error($exception->getMessage());

            return Command::FAILURE;
        }
    }

    private function create(string $username, string $passwordFile, string $language, SymfonyStyle $io): int
    {
        $result = $this->endToEndUser->create($username, $passwordFile, null, $language);
        $io->writeln(sprintf(
            '%s the backend admin "%s"; its password is in %s.',
            $result['created'] ? 'Created' : 'Gave a new password to',
            $username,
            $passwordFile,
        ));

        return Command::SUCCESS;
    }

    private function remove(string $username, int $adoptUid, SymfonyStyle $io): int
    {
        $removed = $this->endToEndUser->remove($username, $adoptUid);
        if ($removed === []) {
            $io->writeln(sprintf('There is no backend user "%s"; nothing removed.', $username));
        }
        foreach ($removed as $user) {
            $traces = [];
            foreach ($user['traces'] as $table => $rows) {
                $traces[] = sprintf('%d %s', $rows, $table);
            }
            $io->writeln(sprintf(
                'Removed the backend user "%s" (uid %d) with %d be_sessions, %s.',
                $username,
                $user['uid'],
                $user['sessions'],
                implode(', ', $traces),
            ));
        }

        return Command::SUCCESS;
    }
}
