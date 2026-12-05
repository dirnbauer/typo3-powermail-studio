#!/usr/bin/env bash
# Removes the licensed in2code packages (Powermail 14 from in2code's Early Access Packagist) from a
# THROW-AWAY CI checkout, so GitHub Actions can install and check everything else without the
# in2code token. GitHub has no copy of the token: Early Access packages are licensed.
#
# It changes, in the checkout it runs in: the "in2code" repository and the requirement of
# in2code/powermail leave composer.json (there is no composer.lock in this repository).
#
# What CI then does not cover needs Powermail installed and runs locally: the functional tests
# (`composer ci:tests:functional`, real Powermail and powermail_cond TCA), the browser test of the
# interface and the backend journey (Build/e2e.sh), in the TYPO3 lab or in an install with the token.
# The same approach as webconsulting/webcon-jev.
#
# Usage: Build/Scripts/ci-drop-private-packages.sh [--force]
set -euo pipefail
cd "$(dirname "$0")/../.."

if [ "${1:-}" != "--force" ] && { [ "${CI:-}" != "true" ] || [ "${GITHUB_ACTIONS:-}" != "true" ]; }; then
  echo "Refusing to rewrite composer.json outside GitHub Actions (pass --force in a throw-away copy)." >&2
  exit 1
fi

composer config --unset repositories.in2code
composer remove --no-update --no-interaction in2code/powermail

if php -r '$c = json_decode((string)file_get_contents("composer.json"), true); exit(isset($c["require"]["in2code/powermail"]) || isset($c["repositories"]) ? 1 : 0);'; then :; else
  echo "composer.json still requires an in2code package or names its repository." >&2
  exit 1
fi
echo "Dropped in2code/powermail and the in2code repository from this checkout."
