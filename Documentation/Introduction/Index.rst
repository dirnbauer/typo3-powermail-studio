..  include:: /Includes.rst.txt
..  _introduction:

============
Introduction
============

What it does
============

Powermail keeps a form in three tables (forms, pages, fields) and powermail_cond adds three more
for rules. Editing a form in the list module means opening records inside records. Powermail
Studio shows the same records as one thing:

*   an **overview** of every form of a site: where it is used, how many mails it received, whether it
    has rules or asks Jev, and who is editing it right now;
*   the site's **mail defaults**, the sender and receiver every form uses unless its content element sets its
    own, editable in place by administrators;
*   an **editor** with three tabs: *Build* (form pages and fields, reordered by pointer or keyboard, a
    sketch or the real preview, an inspector), *Logic* (rules as sentences) and *Delivery*
    (the mail defaults, and a Jev decision that chooses the receiver);
*   the **settings** of the site: sender, receiver, folders, and what new forms start with.

The module is in English and German, following the backend user's language.

What stays Powermail's
======================

A form made in Powermail Studio is an ordinary Powermail form: the plugin shows it, Powermail sends
its mails and stores them, the list module edits it. Powermail Studio adds no table, no column and no
TypoScript of its own except the site set's defaults (see :ref:`configuration`).

Every write is one DataHandler call, so permissions, history, record locks, the reference index and
translations behave as in the list module.

..  _introduction-limits:

Limits
======

*   **Live workspace only.** In a workspace the module says so and changes nothing.
*   **Texts of translations** are edited in the list module. Powermail Studio keeps translations in
    step with the structure (new, moved and removed fields), not their wording.
*   **Jev decisions** are made in webcon_jev's own module; Powermail Studio uses them and links there.
*   **No import or export** of forms.
*   **Mail defaults** are written into the site's :file:`settings.yaml`, by administrators only.
