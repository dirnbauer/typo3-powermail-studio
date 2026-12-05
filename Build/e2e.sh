#!/usr/bin/env bash
#
# The backend journey (Tests/Acceptance/backend.e2e.mjs) with a backend admin that exists only for
# this run. From the lab root, on the host (DDEV running, Playwright in the lab's node_modules):
#
#   packages/webcon_forms/Build/e2e.sh [arguments for node --test]
#
# 1. powermail-studio:e2e-user create writes a random password into a 0600 file in a private
#    temporary folder of the container; the file is copied through a pipe into a private
#    temporary folder of the host (mktemp, mode 0700) and deleted in the container at once.
# 2. node --test runs the journey with POWERMAIL_STUDIO_E2E_USER and POWERMAIL_STUDIO_E2E_PASSWORD_FILE.
# 3. Always, also when the journey fails or is interrupted: powermail-studio:e2e-user remove, and
#    both temporary folders are deleted. The exit status is the journey's, or 1 if the removal
#    failed after a passing journey.
#
# A second admin of the same kind ("<user>-2", backend language German) is the other person who has
# a form open, for the check that the overview names who is editing and stops once the editor is
# closed; the journey also checks the German interface with it.
#
# E2E_ONLY=<file> runs another node test file with the same two admins instead of the journey (a
# stress test of one step, say); everything else stays the same.
#
# The passwords are never printed, logged or passed as arguments. BASE_URL, SITE and SCREENSHOTS
# are passed through to the journey; POWERMAIL_STUDIO_E2E_USER chooses the user name.

set -uo pipefail

lab_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$lab_root" || exit 1

user="${POWERMAIL_STUDIO_E2E_USER:-powermail-studio-e2e}"
second="${user}-2"
host_dir=''
container_dir=''

cleanup() {
    local status=$?
    trap - EXIT INT TERM
    if [ -n "$container_dir" ]; then
        ddev exec rm -rf "$container_dir" >/dev/null 2>&1
    fi
    for name in "$user" "$second"; do
        if ! ddev exec vendor/bin/typo3 powermail-studio:e2e-user remove --username="$name"; then
            echo "e2e.sh: the backend user \"$name\" could not be removed; run: ddev exec vendor/bin/typo3 powermail-studio:e2e-user remove --username=$name" >&2
            [ "$status" -eq 0 ] && status=1
        fi
    done
    if [ -n "$host_dir" ]; then
        rm -rf "$host_dir"
    fi
    exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

host_dir="$(mktemp -d "${TMPDIR:-/tmp}/powermail-studio-e2e.XXXXXX")" || exit 1
chmod 700 "$host_dir"
container_dir="$(ddev exec mktemp -d /tmp/powermail-studio-e2e.XXXXXX | tr -d '\r\n')"
if [ -z "$container_dir" ]; then
    echo 'e2e.sh: no temporary folder in the container (is DDEV running?).' >&2
    exit 1
fi

# The second admin works in German: the journey checks the German interface with it.
for entry in "$user:password:en" "$second:password-2:de"; do
    name="${entry%%:*}"
    rest="${entry#*:}"
    file="${rest%%:*}"
    language="${rest#*:}"
    ddev exec vendor/bin/typo3 powermail-studio:e2e-user create --username="$name" --password-file="$container_dir/$file" --language="$language" || exit 1
    (umask 077 && ddev exec cat "$container_dir/$file" > "$host_dir/$file") || exit 1
    if [ ! -s "$host_dir/$file" ]; then
        echo 'e2e.sh: a password file is empty after copying it from the container.' >&2
        exit 1
    fi
done
ddev exec rm -rf "$container_dir" >/dev/null 2>&1 && container_dir=''

POWERMAIL_STUDIO_E2E_USER="$user" POWERMAIL_STUDIO_E2E_PASSWORD_FILE="$host_dir/password" \
POWERMAIL_STUDIO_E2E_USER2="$second" POWERMAIL_STUDIO_E2E_PASSWORD_FILE2="$host_dir/password-2" \
    node --test "$@" ${E2E_ONLY:-packages/webcon_forms/Tests/Acceptance/backend.e2e.mjs}
