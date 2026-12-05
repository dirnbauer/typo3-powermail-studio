# Changelog

## 0.1.0 — unreleased

First version. A backend module for editors, **Content → Powermail Studio**, that creates and manages
Powermail forms without the list module. Developed as "Form Studio" (`webconsulting/webcon-forms`,
`webcon_forms`) and renamed before the first release; nothing keeps the old names.

- **Overview** per site, in TYPO3's own frame: DocHeader with New form, Settings, reload and shortcut;
  the site's **mail defaults** in one band (administrators set sender and receiver in place, editors read
  them; a warning callout where an address is missing); search, a filter with counts and sorting by name,
  mails and last change, kept in the address; a table with pages and fields, rules and Jev, the pages that
  show the form (linked to the page module), received mails and the last change. Row actions are TYPO3
  icon buttons with names (Edit, Rename, Duplicate, Hide/Show, Delete); delete names the pages that would
  lose their form. Only TYPO3's own icons; the package registers none.
- **Editor** with three views. *Build*: pages and fields in an outline (pointer and keyboard), a sketch
  or the preview with the site's own templates, an inspector for the selected field. *Logic*: rules as
  sentences ("Show *Phone* when *Call me back* is *Yes*") on powermail_cond's records; with webcon_jev,
  Jev's questions are a second source in the same sentence and each decision links to its editor.
  *Delivery*: the mail defaults band (editable by administrators), and a Jev decision that chooses the
  receiver. Close, Save, Undo and Redo sit in the DocHeader.
- **Settings** per site (`powermailStudio.*`): sender, receiver, the folders, what new forms start with.
  Admins save them.
- A form stays an ordinary Powermail form: no tables or columns of its own, every write goes through the
  DataHandler, a concurrent change is answered with a conflict instead of being overwritten.
- The interface is Lit in the backend's own style, without a build step, keyboard-operable and checked
  with axe against WCAG 2.2 A and AA in the light and the dark scheme.
- `powermail-studio:e2e-user create|remove` and `Build/e2e.sh`: the backend journey runs with an admin
  that exists only for the run (random password in a 0600 file, removed afterwards without a trace in
  `be_users`); refused in Production.
