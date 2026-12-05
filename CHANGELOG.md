# Changelog

## 0.1.0 — unreleased

First version. A backend module for editors, **Content → Form Studio**, that creates and manages
Powermail forms without the list module.

- **Overview** per site: every form with its pages, fields and rules, the pages that show it, received
  mails and the last change. New from a template, rename, hide, duplicate, delete with the pages named
  that would lose their form.
- **Editor** with three views. *Build*: pages and fields in an outline (pointer and keyboard), a sketch
  or the preview with the site's own templates, an inspector for the selected field. *Logic*: rules as
  sentences ("Show *Phone* when *Call me back* is *Yes*") on powermail_cond's records; with webcon_jev,
  Jev's questions are a second source in the same sentence and each decision links to its editor.
  *Delivery*: the site's sender and receiver, and a Jev decision that chooses the receiver.
- **Settings** per site (`webconForms.*`): sender, receiver, the folders, what new forms start with.
  Admins save them.
- A form stays an ordinary Powermail form: no tables or columns of its own, every write goes through the
  DataHandler, a concurrent change is answered with a conflict instead of being overwritten.
- The interface is Lit in the backend's own style, without a build step, keyboard-operable and checked
  with axe against WCAG 2.2 A and AA in the light and the dark scheme.
- `webcon-forms:e2e-user create|remove` and `Build/e2e.sh`: the backend journey runs with an admin
  that exists only for the run (random password in a 0600 file, removed afterwards without a trace in
  `be_users`); refused in Production.
