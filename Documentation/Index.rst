:navigation-title: Powermail Studio

..  include:: /Includes.rst.txt
..  _start:

================
Powermail Studio
================

:Extension key:
    powermail_studio

:Package name:
    webconsulting/powermail-studio

:Version:
    |release|

:Language:
    en, de

:Author:
    webconsulting GmbH

:License:
    This document is published under the
    `Creative Commons BY 4.0 <https://creativecommons.org/licenses/by/4.0/>`__
    license.

A backend module for editors, :guilabel:`Content > Powermail Studio`, to create and manage the
Powermail forms of a site: pages and fields, rules ("Show *Phone* when *Call me back* is *Yes*",
with powermail_cond) and the receiver chosen by a Jev decision (with webcon_jev).

A form stays an ordinary Powermail form. Powermail Studio has no tables or columns of its own,
every write goes through the DataHandler, and the list module can open everything it writes.

..  figure:: /Images/Overview.png
    :alt: The overview of a site's forms: the mail defaults, search and filter, and the table of forms with their icon buttons
    :zoom: lightbox
    :class: with-border with-shadow

    The overview: the site's mail defaults, search and filter, and every form with what it is used
    for.

..  card-grid::
    :columns: 1
    :columns-md: 2
    :gap: 4
    :class: pb-4

    ..  card:: :ref:`Introduction <introduction>`

        What Powermail Studio does, what stays Powermail's, and its limits.

    ..  card:: :ref:`Installation <installation>`

        Requirements, the Composer repositories, the site set and the folder for forms.

    ..  card:: :ref:`Configuration <configuration>`

        The site settings, and what editors need to be allowed.

    ..  card:: :ref:`Editors <editors>`

        The overview, the mail defaults, the editor with its three tabs, and the settings.

    ..  card:: :ref:`Administrators <administrators>`

        Mail defaults, record locks, where rule records go, translations and the preview.

    ..  card:: :ref:`Developers <developers>`

        The endpoints, the tests and what runs where, and the one-run backend admin.

..  toctree::
    :hidden:
    :titlesonly:

    Introduction/Index
    Installation/Index
    Configuration/Index
    Editors/Index
    Administrators/Index
    Developers/Index
    Changelog/Index
