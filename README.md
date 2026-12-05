# Form Studio (`webcon_forms`)

A backend module for editors — **Content → Form Studio** — to create and manage Powermail forms: pages and
fields, rules ("Show *Phone* when *Call me back* is *Yes*", powermail_cond) and Jev routing
(webcon_jev). TYPO3 ^14.3, PHP ^8.4, Powermail ^14.3; powermail_cond and webcon_jev are optional.

A form stays an ordinary Powermail form: no own tables or columns, every write goes through
DataHandler, the list module can open everything Form Studio writes.

## Install

```bash
composer require webconsulting/webcon-forms
vendor/bin/typo3 extension:setup -e webcon_forms
```

Add the site set **Form Studio** (`webconsulting/webcon-forms`) to the site and give it a folder
for new forms:

```bash
vendor/bin/typo3 webcon-forms:setup-storage --site=<identifier>            # creates "Forms", prints the setting
vendor/bin/typo3 webcon-forms:setup-storage --site=<identifier> --write-setting  # also writes it (rewrites settings.yaml without comments)
```

## Site settings (`webconForms.*`)

| Setting | Meaning |
|---|---|
| `storagePid` | folder for new forms; forms elsewhere in the site are still listed |
| `mailStoragePid` | where Powermail stores submissions unless the plugin names a folder |
| `sender.name`, `sender.email` | default sender |
| `receiver.email`, `receiver.subject` | default receiver and subject |
| `confirmationPage` | page shown after sending |
| `newForm.spamProtection`, `newForm.privacyCheckbox`, `newForm.privacyPage` | what new forms start with |
| `preview.typeNum`, `preview.template` | page type and Fluid template of the preview |

Sender, receiver, mail folder and confirmation page are mapped into
`plugin.tx_powermail.settings.setup`, below what a plugin's FlexForm sets, and only when they have a
value: existing forms keep their own values.

## What is where

| | |
|---|---|
| `Classes/Backend/Controller/ModuleController.php` | the module's three routes; renders `<webcon-forms-app>` |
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

On the host: `node --test packages/webcon_forms/Tests/JavaScript/`, the interface's browser test
(`Tests/Browser/`, see `Build/Harness/README.md`) and the backend proof
`Tests/Acceptance/backend.e2e.mjs` (needs `WEBCON_FORMS_E2E_USER` and
`WEBCON_FORMS_E2E_PASSWORD_FILE`).
