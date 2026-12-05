..  include:: /Includes.rst.txt
..  _developers:

==========
Developers
==========

How it is built
===============

*   :php:`ModuleController` renders TYPO3's module frame (document header buttons through the button
    bar, the site menu through the menu registry) and one element, ``<powermail-studio-app>``.
*   :php:`ApiController` holds the AJAX endpoints, all ``powermail_studio_*`` with the module's access:
    ``list``, ``get``, ``save``, ``create``, ``duplicate``, ``rename``, ``visibility``, ``delete``,
    ``validate``, ``settings_save``, and ``renew`` / ``release`` for the editor's lock.
*   :php:`FormReader` turns the records into one document, :php:`FormWriter` turns a document into one
    DataHandler data map and command map, :php:`RuleMapper` maps rules to powermail_cond's records
    both ways.
*   The interface is Lit, as ES modules without a build step (:file:`Resources/Public/JavaScript/`).

Words of the interface
======================

The elements keep their English words in ``LABELS`` and ``WORDS``. In the backend the app imports
TYPO3's label provider for the domain ``powermail_studio.interface``
(``import labels from '~labels/powermail_studio.interface'``), so every word comes from
:file:`Resources/Private/Language/interface.xlf` and :file:`de.interface.xlf` in the user's language.
Words with values in them are ICU messages, with plurals:
``{count, plural, one {1 rule} other {# rules}}``.

After changing a word in the code, write the English file anew and translate the change into German:

..  code-block:: bash

    node Build/Scripts/interface-labels.mjs > Resources/Private/Language/interface.xlf

German segments carry ``state="final"``: TYPO3 14 drops ``initial`` and ``translated`` segments while
``requireApprovedLocalizations`` is on (the default), and ignores a state on ``<target>``. The tests
load every label file with the core's loader to catch that.

Tests
=====

..  list-table::
    :header-rows: 1

    *   -   What
        -   Command
        -   Needs Powermail
        -   Runs in CI
    *   -   Unit tests (PHP)
        -   ``composer ci:tests:unit``
        -   no
        -   yes, PHP 8.4 and 8.5
    *   -   Static analysis (PHPStan level 8)
        -   ``composer ci:phpstan``
        -   no
        -   yes
    *   -   Interface unit tests, label files against TYPO3's ICU formatter
        -   ``composer ci:tests:javascript``
        -   no
        -   yes
    *   -   Functional tests (real Powermail and powermail_cond TCA, SQLite)
        -   ``composer ci:tests:functional``
        -   yes
        -   no, locally
    *   -   Interface in a browser (design harness, axe WCAG 2.2 A/AA)
        -   ``node --test Tests/Browser/interface.browser.mjs``
        -   no, but a served harness
        -   no, locally
    *   -   Backend journey (a real TYPO3 with Powermail)
        -   ``Build/e2e.sh``
        -   yes
        -   no, locally

Powermail 14 comes from in2code's Early Access Packagist and needs a licence token. The CI workflow
(:file:`.github/workflows/ci.yml`) therefore removes it from the runner's throw-away checkout
(:file:`Build/Scripts/ci-drop-private-packages.sh`) and runs everything that does not need it.

..  _developers-e2e-user:

The backend journey and its one-run admin
=========================================

:file:`Build/e2e.sh` runs :file:`Tests/Acceptance/backend.e2e.mjs` against a DDEV project: set the
mail defaults on the overview, create a form, add a field and a rule, save, check the rule in the
preview, check the lock from a second session, then rename, hide, show, duplicate and delete through
the row's icon buttons, and check the overview at four module widths.

It logs in as backend admins that exist only for the run:

..  code-block:: bash

    vendor/bin/typo3 powermail-studio:e2e-user create --password-file=/tmp/<private folder>/password
    vendor/bin/typo3 powermail-studio:e2e-user remove

``create`` writes a random password (44 characters) only into that file (mode 0600) and prints the
user name and the path; ``remove`` deletes the user with its sessions, locks, dashboard and shortcuts.
Both touch only users the command made (a marker in the description) and refuse to run in the
``Production`` context. :file:`Build/e2e.sh` creates two such users and removes them again, also when
the journey fails or is interrupted.
