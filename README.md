# Powermail Studio (`powermail_studio`)

A backend module for editors — **Content → Powermail Studio** — to create and manage Powermail forms: pages and
fields, rules ("Show *Phone* when *Call me back* is *Yes*", powermail_cond) and Jev routing
(webcon_jev). TYPO3 ^14.3, PHP ^8.4, Powermail ^14.3; powermail_cond and webcon_jev are optional.

A form stays an ordinary Powermail form: no own tables or columns, every write goes through
DataHandler, the list module can open everything Powermail Studio writes.

The interface is in English and German, following the backend user's language. The manual is in
[`Documentation/`](Documentation/Index.rst).

## Install

The package is not on Packagist: Composer reads the public repository
`dirnbauer/typo3-powermail-studio` through a VCS repository entry. Powermail 14 comes from in2code's
Early Access Packagist, which needs in2code's licence token.

```json
{
    "repositories": [
        { "type": "vcs", "url": "https://github.com/dirnbauer/typo3-powermail-studio.git" },
        { "type": "composer", "url": "https://in2code.repo.packagist.com/<your account>/",
          "only": ["in2code/powermail", "in2code/powermail_cond"] }
    ]
}
```

```bash
composer require webconsulting/powermail-studio:^0.1
vendor/bin/typo3 extension:setup -e powermail_studio
```

Keep in2code's token in `COMPOSER_AUTH` or the user's `auth.json`, never in the project.

Add the site set **Powermail Studio** (`webconsulting/powermail-studio`) to the site and give it a folder
for new forms:

```bash
vendor/bin/typo3 powermail-studio:setup-storage --site=<identifier>            # creates "Forms", prints the setting
vendor/bin/typo3 powermail-studio:setup-storage --site=<identifier> --write-setting  # also writes it (rewrites settings.yaml without comments)
```

## Site settings (`powermailStudio.*`)

| Setting | Meaning |
|---|---|
| `storagePid` | folder for new forms; forms elsewhere in the site are still listed |
| `mailStoragePid` | where Powermail stores submissions unless the plugin names a folder |
| `sender.name`, `sender.email` | default sender (the "Mail defaults" band of the overview and the Delivery tab; administrators edit it there) |
| `receiver.email`, `receiver.subject` | default receiver and subject (same band) |
| `confirmationPage` | page shown after sending |
| `newForm.spamProtection`, `newForm.privacyCheckbox`, `newForm.privacyPage` | what new forms start with |
| `preview.typeNum`, `preview.template` | page type and Fluid template of the preview |

Sender, receiver, mail folder and confirmation page are mapped into
`plugin.tx_powermail.settings.setup`, below what a plugin's FlexForm sets, and only when they have a
value: existing forms keep their own values.

## What is where

| | |
|---|---|
| `Classes/Backend/Controller/ModuleController.php` | the module's three routes; renders `<powermail-studio-app>` |
| `Classes/Backend/Controller/ApiController.php` | the AJAX endpoints: the ten of the contract, and `renew`/`release` for the editor's lock |
| `Classes/Domain/FormReader.php` | records → `FormDocument` |
| `Classes/Domain/FormWriter.php` | `FormDocument` → DataHandler |
| `Classes/Domain/RuleMapper.php` | rule ↔ condition and rule records |
| `Classes/Domain/FormValidator.php` | the problem codes |
| `Classes/Domain/MetaProvider.php` | field types, validations, operators, Jev decisions from the live TCA |
| `Classes/Http/PreviewGuard.php`, `Classes/Preview/*` | the signed, uncached, unindexed preview |
| `Resources/Public/JavaScript/` | the interface (Lit, no build step) |
| `Resources/Private/Language/` | labels: `messages.xlf` (server), `interface.xlf` (the interface, written by `Build/Scripts/interface-labels.mjs`), each with `de.` |
| `Documentation/` | the manual (docs.typo3.org format) |

The contract is `docs/plans/2026-12-04-form-studio-spec.md` in the TYPO3 lab the module was built in.

## Tests and CI

| Check | Command | Needs Powermail | GitHub Actions |
|---|---|---|---|
| Unit tests (PHP) | `composer ci:tests:unit` | no | yes (PHP 8.4, 8.5) |
| PHPStan, level 8 | `composer ci:phpstan` | no | yes |
| Interface unit tests and label files (`node --test`) | `composer ci:tests:javascript` | no | yes |
| Lint (PHP, ES modules, XLIFF), `composer validate --strict`, `composer audit` | see `.github/workflows/ci.yml` | no | yes |
| Functional tests (SQLite, real Powermail and powermail_cond TCA) | `composer ci:tests:functional` | **yes** | no: run locally |
| Interface in a browser (design harness, axe WCAG 2.2 A/AA) | `node --test Tests/Browser/interface.browser.mjs` | no (a served harness) | no: run locally |
| Backend journey in a real TYPO3 | `Build/e2e.sh` | **yes** | no: run locally |

GitHub has no copy of in2code's token, so the workflow removes `in2code/powermail` and its repository
from the runner's throw-away checkout first (`Build/Scripts/ci-drop-private-packages.sh`, the approach
of `webconsulting/webcon-jev`) and runs every check that does not need Powermail. The workflow needs
no secret. The checks that need Powermail run where it is installed with
the token: in the TYPO3 lab, or in a clone with `composer install` against in2code's repository.

In a clone of this repository (`.Build/` holds the installed packages):

```bash
composer install
composer ci                   # lint, PHPStan, unit tests, interface unit tests
composer ci:tests:functional  # with Powermail installed
```

In the TYPO3 lab (`packages/webcon_forms`), from the lab root, inside the container:

```bash
vendor/bin/phpunit -c packages/webcon_forms/Build/phpunit/UnitTests.xml
vendor/bin/phpunit -c packages/webcon_forms/Build/phpunit/FunctionalTests.xml
vendor/bin/phpstan analyse -c packages/webcon_forms/Build/phpstan.neon
```

On the host: `node --test "packages/webcon_forms/Tests/JavaScript/*.test.mjs"` and the interface's browser test
(`Tests/Browser/`, see `Build/Harness/README.md`).

### The backend journey

`Tests/Acceptance/backend.e2e.mjs` sets the mail defaults on the overview, creates a form, adds a field
and a rule, checks the rule in the preview, checks from a second session that the overview names who
is editing and stops once the editor is closed, renames, hides, shows, duplicates and deletes through
the row's icon buttons, and checks the overview at four module widths. It logs in as backend admins
that exist only for the run. On the host, from the lab root, with DDEV running:

```bash
packages/webcon_forms/Build/e2e.sh
```

The script creates two admins with `powermail-studio:e2e-user create` (the second for the other session),
copies each password into a 0600 file in a private temporary folder outside the repositories, runs the journey with
`POWERMAIL_STUDIO_E2E_USER`/`_PASSWORD_FILE` and `…_USER2`/`…_PASSWORD_FILE2`, and always — also when the
journey fails or is interrupted — removes both users and deletes the files. `BASE_URL`, `SITE` and `SCREENSHOTS`
pass through to the journey. The journey deletes its form, which leaves its rows flagged `deleted=1`.

The command on its own, inside the container (refused in the Production context):

```bash
vendor/bin/typo3 powermail-studio:e2e-user create --password-file=/tmp/<private folder>/password
vendor/bin/typo3 powermail-studio:e2e-user remove
```

`create` writes a random password (44 characters from `random_bytes`) only into that file and prints
the user name and the path; called again, it gives the user a new password. `remove` deletes the
`be_users` row (no `deleted=1` left) with its sessions, record locks, dashboard and shortcuts;
`sys_log` and `sys_history` keep their rows. Both touch only users whose description starts with the
command's marker; `--username` chooses another name.

## Licence

[GNU General Public License, version 2 or later](LICENSE) (SPDX: `GPL-2.0-or-later`).

Copyright (C) 2026 webconsulting GmbH

This package contains no third-party material.

Security issues: see [SECURITY.md](SECURITY.md).
