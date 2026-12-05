..  include:: /Includes.rst.txt
..  _configuration:

=============
Configuration
=============

..  _configuration-settings:

Site settings
=============

The settings belong to the site set **Powermail Studio** (``webconsulting/powermail-studio``). They
are edited in the module's own settings view (:guilabel:`Settings` in the overview's document header,
administrators only) or in :guilabel:`Site Management > Settings`; both write the same values into
:file:`config/sites/<site>/settings.yaml`.

Sender, receiver, subject, mail folder and confirmation page are mapped into
``plugin.tx_powermail.settings.setup``, below what a plugin's FlexForm sets, and only when they have a
value: a form whose page sets its own receiver keeps it.

..  confval:: powermailStudio.storagePid
    :name: powermailstudio-storagepid
    :type: int
    :default: 0

    Folder for new forms. Forms elsewhere in the site are listed too. Changing it is checked: the page
    has to exist and the administrator has to be allowed to create records in it.

..  confval:: powermailStudio.mailStoragePid
    :name: powermailstudio-mailstoragepid
    :type: int
    :default: 0

    Where Powermail stores received mails unless the plugin names a folder. ``0``: the page that shows
    the form.

..  confval:: powermailStudio.sender.name
    :name: powermailstudio-sender-name
    :type: string
    :default: ''

    Name of the default sender. One line, at most 255 characters. Part of the mail defaults (see
    :ref:`editors-mail-defaults`).

..  confval:: powermailStudio.sender.email
    :name: powermailstudio-sender-email
    :type: string
    :default: ''

    Address mails to visitors come from. Empty means "not set"; the overview then warns.

..  confval:: powermailStudio.receiver.email
    :name: powermailstudio-receiver-email
    :type: string
    :default: ''

    Where a submitted form is sent unless the form's page or a Jev decision says otherwise.

..  confval:: powermailStudio.receiver.subject
    :name: powermailstudio-receiver-subject
    :type: string
    :default: ''

    Subject of the mail to the receiver. One line, at most 255 characters.

..  confval:: powermailStudio.confirmationPage
    :name: powermailstudio-confirmationpage
    :type: int
    :default: 0

    Page shown after sending. ``0``: the form shows its own thank-you text.

..  confval:: powermailStudio.newForm.spamProtection
    :name: powermailstudio-newform-spamprotection
    :type: bool
    :default: true

    Whether new forms start with the spam protection field the installation offers.

..  confval:: powermailStudio.newForm.privacyCheckbox
    :name: powermailstudio-newform-privacycheckbox
    :type: bool
    :default: false

    Whether new forms start with a privacy checkbox. Needs :confval:`powermailstudio-newform-privacypage`.

..  confval:: powermailStudio.newForm.privacyPage
    :name: powermailstudio-newform-privacypage
    :type: int
    :default: 0

    The privacy page the checkbox refers to.

..  confval:: powermailStudio.preview.typeNum
    :name: powermailstudio-preview-typenum
    :type: int
    :default: 1764901

    Page type of the preview (see :ref:`administrators-preview`).

..  confval:: powermailStudio.preview.template
    :name: powermailstudio-preview-template
    :type: string
    :default: EXT:powermail_studio/Resources/Private/Templates/Preview/Form.fluid.html

    Fluid template of the preview. Point it at the site's single-element template to get its CSS.

..  _configuration-permissions:

Permissions
===========

The module is :guilabel:`Content > Powermail Studio`, access ``user``. An editor needs:

*   access to the module;
*   ``tables_modify`` on ``tx_powermail_domain_model_form``, ``_page`` and ``_field``;
*   for rules, ``tables_modify`` on the three powermail_cond tables;
*   the page permission "edit content" on the folder the forms are in, and the folder in a database
    mount.

What a user may not do, the module does not offer; every endpoint checks again, and the DataHandler
checks a third time. Site settings, the mail defaults included, are saved by administrators only.
