..  include:: /Includes.rst.txt
..  _installation:

============
Installation
============

Requirements
============

..  list-table::
    :header-rows: 1

    *   -   Package
        -   Version
        -   Why
    *   -   TYPO3
        -   14.3 LTS
        -
    *   -   PHP
        -   8.4+
        -
    *   -   ``in2code/powermail``
        -   ^14.3
        -   The forms themselves. Powermail 14 for TYPO3 v14 comes from in2code's Early Access
            Packagist, which needs a licence token
    *   -   ``in2code/powermail_cond``
        -   optional
        -   The rules (the *Logic* tab). Without it the tab says so
    *   -   ``webconsulting/webcon-jev``
        -   optional
        -   Jev as a rule source and the receiver chosen by a Jev decision
    *   -   ``webconsulting/desiderio``
        -   optional
        -   Six ready-made templates for new forms (contact, newsletter, callback, appointment,
            support, project), in English and German

Install
=======

The package is not on Packagist. Composer reads the public GitHub repository through a VCS
repository entry, and Powermail through in2code's repository, which needs in2code's licence token:

..  code-block:: json
    :caption: composer.json of the project

    {
        "repositories": [
            { "type": "vcs", "url": "https://github.com/dirnbauer/typo3-powermail-studio.git" },
            { "type": "composer", "url": "https://in2code.repo.packagist.com/<your account>/",
              "only": ["in2code/powermail", "in2code/powermail_cond"] }
        ]
    }

..  code-block:: bash

    composer require webconsulting/powermail-studio:^0.1
    vendor/bin/typo3 extension:setup -e powermail_studio

Keep in2code's token out of the repository (``COMPOSER_AUTH`` or the user's :file:`auth.json`).

Set up a site
=============

Add the site set **Powermail Studio** (``webconsulting/powermail-studio``) to the site, and give it a
folder for new forms:

..  code-block:: bash

    vendor/bin/typo3 powermail-studio:setup-storage --site=<identifier>
    vendor/bin/typo3 powermail-studio:setup-storage --site=<identifier> --write-setting

The first call creates the folder "Forms" below the site's root page (through the DataHandler, once)
and prints the setting that points at it. The second also writes the setting; it rewrites
:file:`settings.yaml` through TYPO3's writer, which drops comments, so add the line by hand where the
file has comments.

Existing forms stay where they are and are listed anyway.

Then give editors access to the module (see :ref:`configuration-permissions`).
