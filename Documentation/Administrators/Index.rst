..  include:: /Includes.rst.txt
..  _administrators:

==============
Administrators
==============

..  _administrators-mail-defaults:

Mail defaults
=============

Administrators set the site's sender and receiver on the overview, on the editor's
:guilabel:`Delivery` tab or in the settings view; editors read them (see :ref:`editors-mail-defaults`).

The server checks what is sent as the interface does: addresses look like addresses (an empty one
means "not set"), name and subject are one line of at most 255 characters (they end up in mail
headers), pages that change exist, and the folder for forms can take new records. A refusal answers
with the field named; nothing is written.

The values are written into the site's :file:`settings.yaml` line by line: comments, order and every
other key of the file stay, and a value equal to the set's default removes its line. A file that holds
the keys as a YAML tree instead of dotted keys is written by TYPO3's own writer, which drops comments,
as :guilabel:`Site Management > Settings` does.

..  _administrators-locks:

Record locks
============

Opening a form in the editor locks its record for other users, as FormEngine does (one row in
``sys_lockedrecords`` per user and form). A save, rename, hide or delete of a form someone else has
locked is refused (HTTP 423, the interface names the user).

The editor renews its lock every five minutes and releases it when it is left (``pagehide``, sent
with ``navigator.sendBeacon``). Only the lock's owner can release it; a release of a lock one does not
hold changes nothing. Locks older than two hours are ignored, as in the core, so a release that never
arrived does not block a form for long.

..  _administrators-rule-records:

Where rule records are stored
=============================

powermail_cond's tables may only be stored in folders (they do not set
``ignorePageTypeRestriction``, Powermail's do). For a form stored on a standard page, Powermail Studio
keeps the condition container, conditions and rules in the site's folder for forms
(``powermailStudio.storagePid``) and moves an existing container there when rules are added. Without
such a folder, rules for that form are refused with a message instead of being half-written.

..  _administrators-translations:

Translations
============

Structure is edited in the default language. On every save of a form with translations, Powermail
Studio runs the list module's inline "synchronize" per language: new form pages and fields are localized
(with TYPO3's "[Translate to …:]" prefix), translations of removed records are deleted, and
translations follow the new order. A field moved to another form page keeps its translation, which moves
to the translated form page. Texts of translations are edited in the list module.

..  _administrators-preview:

Preview
=======

The preview opens the form with the site's own Powermail templates on the page type
``powermailStudio.preview.typeNum``. Its address carries a token signed with the encryption key, valid
30 minutes, bound to the form and to the backend user who opened the editor. Without a valid token the
page type answers 403. Responses carry ``X-Robots-Tag: noindex, nofollow`` and
``Cache-Control: no-store``, and the page cache is off. Point ``powermailStudio.preview.template`` at the
site's single-element template to get its CSS. The preview is for looking: submitting it posts to the
normal page type.

Workspaces
==========

Powermail Studio works in the live workspace only. In another workspace the module says so and the
endpoints refuse every write.
