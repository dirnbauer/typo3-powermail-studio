# Powermail Studio for integrators

## Permissions

Editors need module access to **Content → Powermail Studio**, write access (`tables_modify`) to
`tx_powermail_domain_model_form`, `_page` and `_field`, and the page permission "edit content" on the
folder the forms are in. For rules they also need `tables_modify` on the three powermail_cond tables.
What a user may not do the module does not offer; every endpoint checks again, and DataHandler
checks a third time. Site settings can only be saved by administrators (they are written into
`config/sites/<site>/settings.yaml`).

## Mail defaults

The overview and the editor's Delivery tab show the site's sender and receiver
(`powermailStudio.sender.*`, `powermailStudio.receiver.*`) in one band; where an address is missing,
the band is a warning callout. Administrators edit the four values in place (sender name and address,
receiver address, subject); editors read them. The server checks what is sent as the interface does
(`SettingsValidator`: addresses, one line and at most 255 characters for name and subject, pages that
exist, a writable forms folder) and answers 400 with the field named. The values are written into the
site's `settings.yaml` line by line (`SettingsFile`): comments and every other key stay; a value equal
to the set's default removes its line. A file that holds the keys as a YAML tree is written by TYPO3's
own writer instead, which drops comments, as Site Management → Settings does.

Powermail Studio works in the live workspace only.

## Record locks

Opening a form in the editor locks its record for other users, as FormEngine does. A save, rename,
hide or delete of a form someone else has locked is refused (HTTP 423, the interface names the
user). Locks older than two hours are ignored, as in the core.

## Where rule records are stored

powermail_cond's tables may only be stored in folders (they do not set
`ignorePageTypeRestriction`, Powermail's do). For a form stored on a standard page, Powermail Studio keeps
the condition container, conditions and rules in the site's folder for forms (`powermailStudio.storagePid`)
and moves an existing container there when rules are added. Without such a folder, rules for that
form are refused with a message instead of being half-written.

## Translations

Structure is edited in the default language. On every save of a form with translations, Powermail Studio
runs the list module's inline "synchronize" per language: new pages and fields are localized
(with the core's "[Translate to …]" prefix), translations of removed ones are deleted, and the
translations follow the new order. A field moved to another page keeps its translation, which moves
to the translated page. Texts of translations are edited in the list module.

## Preview

`meta.preview.url` opens the form with the site's own Powermail templates on the page type
`powermailStudio.preview.typeNum`. The URL carries a token signed with the encryption key, valid 30
minutes, bound to the form and the backend user who opened the editor. Without a valid token the
page type answers 403. Responses are `X-Robots-Tag: noindex, nofollow` and `Cache-Control: no-store`,
and the page cache is off. Point `powermailStudio.preview.template` at the site's single-element template
to get its CSS (the lab uses Desiderio's `ElementPreview.fluid.html`). The preview is for looking:
submitting it posts to the normal page type.
