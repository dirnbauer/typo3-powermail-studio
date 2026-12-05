# Powermail Studio (`powermail_studio`)

A backend module for editors — **Content → Powermail Studio** — to create and manage Powermail forms: pages and
fields, rules ("Show *Phone* when *Call me back* is *Yes*", powermail_cond) and Jev routing
(webcon_jev). TYPO3 ^14.3, PHP ^8.4, Powermail ^14.3; powermail_cond and webcon_jev are optional.

A form stays an ordinary Powermail form: no own tables or columns, every write goes through
DataHandler, the list module can open everything Powermail Studio writes.

## Install

```bash
composer require webconsulting/powermail-studio
vendor/bin/typo3 extension:setup -e powermail_studio
```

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
| `Classes/Backend/Controller/ApiController.php` | the ten AJAX endpoints (spec 3.1) |
| `Classes/Domain/FormReader.php` | records → `FormDocument` |
| `Classes/Domain/FormWriter.php` | `FormDocument` → DataHandler |
| `Classes/Domain/RuleMapper.php` | rule ↔ condition and rule records |
| `Classes/Domain/FormValidator.php` | the problem codes |
| `Classes/Domain/MetaProvider.php` | field types, validations, operators, Jev decisions from the live TCA |
| `Classes/Http/PreviewGuard.php`, `Classes/Preview/*` | the signed, uncached, unindexed preview |
| `Resources/Public/JavaScript/` | the interface (Lit, no build step) |

The contract is `docs/plans/2026-12-04-form-studio-spec.md` in the lab.

## Tests

From the lab root, inside the container:

```bash
vendor/bin/phpunit -c packages/webcon_forms/Build/phpunit/UnitTests.xml
vendor/bin/phpunit -c packages/webcon_forms/Build/phpunit/FunctionalTests.xml   # SQLite, real Powermail TCA
vendor/bin/phpstan analyse -c packages/webcon_forms/Build/phpstan.neon
```

On the host: `node --test packages/webcon_forms/Tests/JavaScript/` and the interface's browser test
(`Tests/Browser/`, see `Build/Harness/README.md`).

The backend journey `Tests/Acceptance/backend.e2e.mjs` (create a form, add a field and a rule, check
the rule in the frontend, rename and delete the form) logs in as a backend admin that exists only for
the run. On the host, from the lab root, with DDEV running:

```bash
packages/webcon_forms/Build/e2e.sh
```

The script creates the admin with `powermail-studio:e2e-user create`, copies its password into a 0600
file in a private temporary folder outside the repositories, runs the journey with
`POWERMAIL_STUDIO_E2E_USER` and `POWERMAIL_STUDIO_E2E_PASSWORD_FILE`, and always — also when the journey
fails or is interrupted — removes the user and deletes the file. `BASE_URL`, `SITE` and `SCREENSHOTS`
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
