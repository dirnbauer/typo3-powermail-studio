# Changelog

## 0.1.1 — 2026-12-23

- Clarify German form labels and shorten warnings about multiple items.

## 0.1.0 — 2026-12-09

First version. A backend module for editors, **Content → Powermail Studio**, that creates and manages
Powermail forms without the list module. Developed as "Form Studio" (`webconsulting/webcon-forms`,
`webcon_forms`) and renamed before the first release; nothing keeps the old names.

- **Overview** per site, in TYPO3's own frame: DocHeader with New form, Settings, reload and shortcut;
  the site's **mail defaults** in one band (administrators set sender and receiver in place, editors read
  them; a warning callout where an address is missing); search, a filter with counts and sorting by name,
  mails and last change, kept in the address; a table with pages and fields, rules and Jev, the pages that
  show the form (linked to the page module), received mails and the last change. Row actions are TYPO3
  icon buttons with names (Edit, Rename, Duplicate, Hide/Show, Delete); delete names the pages that would
  lose their form. Only TYPO3's own icons; the package registers none. In a narrow module columns fold
  under the form's name instead of hiding the row actions.
- **Editor** with three views. *Build*: pages and fields in an outline (pointer and keyboard), a sketch
  or the preview with the site's own templates, an inspector for the selected field. *Logic*: rules as
  sentences ("Show *Phone* when *Call me back* is *Yes*") on powermail_cond's records; with webcon_jev,
  Jev's questions are a second source in the same sentence and each decision links to its editor.
  *Delivery*: the mail defaults band (editable by administrators), and a Jev decision that chooses the
  receiver. Close, Save, Undo and Redo sit in the DocHeader.
- **Form pages and pages of the site** are named apart everywhere ("form page" / "Formularseite"; "page
  of the site" / "Seite der Website"). In *Build* each form page has a header ("Form page 1", its heading,
  its number of fields) and moves by it; a sentence under the tabs says how Powermail shows form pages
  (one below the other, or as steps when the content element has "moresteps" on) and how this form's
  content elements show them; the sketch shows each form page as a block, with Powermail's step buttons
  where steps are on.
- **Where a form is used** is a list of links: each page of the site with its path, its languages, a link
  to the page module (where the user may open it) and one to the frontend; the overview's "Element
  Library (4 pages)" opens that list. "12 mails received" leads to Powermail's mail list.
- The module menu uses TYPO3's `module-taskcenter` icon, drawn like its neighbours.
- **Settings** per site (`powermailStudio.*`): sender, receiver, the folders, what new forms start with.
  Admins save them.
- A form stays an ordinary Powermail form: no tables or columns of its own, every write goes through the
  DataHandler, a concurrent change is answered with a conflict instead of being overwritten.
- The interface is Lit in the backend's own style, without a build step, keyboard-operable and checked
  with axe against WCAG 2.2 A and AA in the light and the dark scheme.
- **Record locks** as in TYPO3: opening a form locks it, the overview names who is editing it, and
  leaving the editor (Close, back, another module, closing the tab) releases the lock; an open editor
  renews it.
- **English and German**: every word of the interface comes from XLIFF files through TYPO3's label
  provider (`~labels/powermail_studio.interface`), with ICU plurals; Desiderio's templates follow the
  editor's language.
- **Site settings are checked** on the server (addresses, one-line name and subject, pages that exist)
  and written into `settings.yaml` without losing its comments.
- `powermail-studio:e2e-user create|remove` and `Build/e2e.sh`: the backend journey runs with admins
  that exist only for the run (random password in a 0600 file, removed afterwards without a trace in
  `be_users`); refused in Production.
- Manual in `Documentation/` (docs.typo3.org format), `LICENSE` (GPL-2.0), `SECURITY.md`, and a CI
  workflow that runs without in2code's token (lint, PHPStan, unit and interface tests).
