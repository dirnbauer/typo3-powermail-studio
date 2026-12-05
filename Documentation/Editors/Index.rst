..  include:: /Includes.rst.txt
..  _editors:

=======
Editors
=======

:guilabel:`Content > Powermail Studio`. The module is a plain TYPO3 backend module, with a module
menu icon of TYPO3's own (``module-taskcenter``, stacked fields): TYPO3's document
header, tables, buttons and icons, the backend's light or dark scheme, and the user's language,
English or German. With more than one site that has forms, the site is chosen in the document
header's menu.

..  _editors-form-pages:

Form pages and pages of the site
================================

Two different things are called "page" around a form, and the module never mixes them:

*   A **form page** ("Formularseite") is a part of the form: a heading and the fields under it.
    Powermail renders each form page as a fieldset with its heading. Visitors see them one below
    the other; when the content element that shows the form has "Do you want to split each page
    (step by step)?" switched on (tab "Main Settings"; in German "Mehrschrittformular aktivieren"),
    they see one form page at a time, with a button for each form page at the top and buttons to go
    back and forward below it.
*   A **page of the site** is a place on the website where a content element shows the form. These
    appear under :guilabel:`Used on`.

..  _editors-overview:

The overview
============

..  figure:: /Images/Overview.png
    :alt: The overview with the mail defaults band, search, filter and the table of forms
    :zoom: lightbox
    :class: with-border with-shadow

    The forms of a site. Search, filter and sorting stay in the address, so a reload and a
    bookmark keep them.

Top to bottom:

**Document header.** :guilabel:`New form` on the left; :guilabel:`Settings` (administrators), reload
and the shortcut on the right.

**Mail defaults.** Where mail goes for every form that does not set its own; see
:ref:`editors-mail-defaults`.

**Search and filter.** The search field finds forms by name (case and accents do not matter). The
filter shows :guilabel:`All`, :guilabel:`In use`, :guilabel:`Not used` or :guilabel:`Hidden`, each
with its count; a filter that would show nothing is left out. The number of forms shown stands at
the end of the row.

**The table.** One row per form:

..  list-table::
    :header-rows: 1

    *   -   Column
        -   What it shows
    *   -   Name
        -   A link that opens the editor. Below it, only what is unusual: who is editing the form
            right now, and the folder, for a form that is not in the folder most of the site's
            forms are in.
    *   -   Form pages and fields
        -   "1 form page · 6 fields"
    *   -   Logic
        -   "2 rules" and "Jev" when the form has them
    *   -   Used on
        -   The pages of the site that show the form, each a link to the page module where the user
            may open it; "4 languages" when it is shown in more than one. Several pages with the same
            title are one line ("Element Library (4 pages)") that opens the list of them, each with its
            link and its path
    *   -   Mails
        -   How many mails the form received, and the date of the last one
    *   -   Changed
        -   The date of the last change; the full date and time on hover

:guilabel:`Name`, :guilabel:`Mails` and :guilabel:`Changed` sort; a second click turns the order
round.

..  _editors-actions:

Row actions
-----------

Each row ends with two groups of icon buttons, TYPO3's own icons. Each button says what it does and to
which form, on hover and to screen readers ("Delete “Contact form”").

..  list-table::
    :header-rows: 1

    *   -   Button
        -   Icon
        -   What happens
    *   -   Edit
        -   ``actions-open``
        -   Opens the editor (as the name does).
    *   -   Rename
        -   ``actions-rename``
        -   The name becomes a field in the row. :kbd:`Enter` saves, :kbd:`Escape` cancels.
    *   -   Duplicate
        -   ``actions-duplicate``
        -   A copy named "… (copy)", with its rules. Translations are not copied.
    *   -   Hide / Show
        -   ``actions-toggle-on`` / ``actions-toggle-off``
        -   A hidden form is not shown on any page. Its row icon carries TYPO3's hidden overlay.
    *   -   Delete
        -   ``actions-delete``
        -   Asks first and names the pages that would show nothing in its place. Received mails
            stay.

..  figure:: /Images/OverviewNarrow.png
    :alt: The overview in a narrow module: columns folded under the form's name, the button groups stacked
    :zoom: lightbox
    :class: with-border with-shadow

    In a narrow module the table folds columns under the name, one after the other ("Form pages and
    fields" and "Logic", then "Used on", then "Changed"), and at last stacks the two button groups.
    It never scrolls sideways.

..  _editors-new-form:

A new form
----------

:guilabel:`New form` in the document header opens a panel under the heading: a name, and what the
form starts from: an empty form, or one of Desiderio's templates when Desiderio is installed (in
German for a German backend user). :kbd:`Escape` closes the panel. :guilabel:`Create form` creates
the form in the site's folder for forms and opens the editor.

..  figure:: /Images/NewForm.png
    :alt: The new form panel with a name and the templates to start from
    :zoom: lightbox
    :class: with-border with-shadow

..  _editors-mail-defaults:

Mail defaults
=============

The band above the table says who mails come from and where they go, for every form whose content element sets
no sender or receiver of its own: :guilabel:`From`, :guilabel:`To`, :guilabel:`Subject`.

*   **Administrators** see :guilabel:`Edit`. It turns the band into four fields (sender name, sender
    address, receiver address, subject) with :guilabel:`Save` and :guilabel:`Cancel`. Addresses are
    checked while typing, the server checks again; saving does not leave the overview, and the band
    says :guilabel:`Saved`.
*   **Editors** read the values; they have no button.
*   Where the sender or the receiver address is **missing**, the band is a warning. Administrators read
    what is missing and "Set it here." next to :guilabel:`Set mail defaults`; editors are asked to
    turn to an administrator.

..  figure:: /Images/OverviewMailDefaultsMissing.png
    :alt: The mail defaults as a warning, with the button to set them
    :zoom: lightbox
    :class: with-border with-shadow

The same band is on the editor's :guilabel:`Delivery` tab, so the defaults can be set where their
absence is noticed. The values are the site settings ``powermailStudio.sender.*`` and
``powermailStudio.receiver.*`` (see :ref:`configuration-settings`).

..  _editors-editor:

The editor
==========

The document header holds :guilabel:`Close` (back to the overview), :guilabel:`Save`, and
:guilabel:`Undo` and :guilabel:`Redo` as icon buttons. Save is enabled when there is something to save
and nothing blocks it; problems are counted next to the tabs. Leaving with unsaved changes asks first.

Build
-----

..  figure:: /Images/EditorBuild.png
    :alt: The Build tab: form pages and fields on the left, the form in the middle, the inspector on the right
    :zoom: lightbox
    :class: with-border with-shadow

Under the tabs, one sentence says what a form page is and how the content elements that show this
form display them (one below the other, as steps, or some of each).

Form pages and their fields on the left, the form in the middle, the selected field or form page on
the right.

*   Each **form page** has a header: "Form page 1" with TYPO3's form-page icon, its heading, and how
    many fields it has; its fields stand indented under it. Drag a form page by its header to change
    the order, or focus its handle and use :kbd:`Space` and the arrow keys.
*   The **sketch** shows each form page as its own block, "Form page 1 of 2", with a gap between
    them; where a content element shows the form as steps, it also shows the back and forward
    buttons Powermail puts under each form page.

*   **Reorder** a field by dragging its handle, or with the keyboard: focus the handle, :kbd:`Space`
    lifts, the arrow keys move, :kbd:`Space` drops, :kbd:`Escape` puts it back.
*   :guilabel:`Add field` and :guilabel:`Add form page` (a new section of the form with its own
    heading). An empty form page says so and offers :guilabel:`Add field`. Removing a form page says
    how many fields go with it. A choice field starts with two options.
*   The middle shows a **sketch** of the form, or the **preview**: the saved form with the site's own
    templates. With unsaved changes the preview says so.
*   The **inspector** holds the field's label, type, whether it is required, what it must be, the
    options of a choice field, and under :guilabel:`Advanced` the variable name mails and exports
    know the field by. :guilabel:`Show only when …` starts a rule for the field.

Logic
-----

..  figure:: /Images/EditorLogic.png
    :alt: A rule as a sentence: Show Company name when Topic is Sales
    :zoom: lightbox
    :class: with-border with-shadow

Rules read as sentences: "Show *Company name* when *Topic* is *Sales*". Every part is a select
field. A rule can read fields of the form or, with webcon_jev, one of Jev's answers. Rules that cannot
work (a deleted field, a rule that reads what it hides, rules in a circle) are named before saving.
Under the rules, the Jev decisions the form asks are listed, each a link to its editor.

Used on
-------

..  figure:: /Images/EditorUsedOn.png
    :alt: The form panel: every page of the site that shows the form, with its path, its languages and links
    :zoom: lightbox
    :class: with-border with-shadow

With nothing selected, the right column shows the form: its name, a note, and every page of the site
that shows it, one row each: the title as a link to that page in the page module, the path that tells
pages of the same name apart, the languages the form is shown in there, and TYPO3's view icon to open
the page in the frontend in a new tab. A page the user may not open has no link. "12 mails received"
leads to Powermail's mail list for the folder that holds them, for users who may open it.

Delivery
--------

..  figure:: /Images/EditorDelivery.png
    :alt: The Delivery tab with the mail defaults band and the Jev routing
    :zoom: lightbox
    :class: with-border with-shadow

The site's mail defaults (see :ref:`editors-mail-defaults`) and, with webcon_jev, a decision that
chooses the receiver; below its confidence threshold the form's own receiver gets the mail.

..  _editors-locks:

Who is editing
==============

Opening a form in the editor locks it for others, as TYPO3 does with records: the overview shows
"Anna is editing" with TYPO3's user icon in that form's row, and renaming, hiding, saving or
deleting it is refused while the lock holds.

The lock goes when the editor is left: :guilabel:`Close`, the browser's back button, another module,
or closing the tab. While the editor stays open it renews the lock every five minutes. If a release
does not arrive (the browser crashed, the network went away), the lock expires after two hours, as
in TYPO3.

..  _editors-settings:

Settings
========

..  figure:: /Images/Settings.png
    :alt: The settings view with sender, receiver, folders and what new forms start with
    :zoom: lightbox
    :class: with-border with-shadow

:guilabel:`Settings` in the overview's document header (administrators): sender and receiver, the
folders for forms and received mails, the page of the site shown after sending, and what new forms start with.
:guilabel:`Save` is in the document header, :guilabel:`Edit in Site Management` on the right leads to
the same values among all settings of the site. Wrong values are named at their field and nothing is
saved. See :ref:`configuration-settings`.
