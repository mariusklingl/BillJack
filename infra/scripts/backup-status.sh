#!/bin/sh
# Prints the status of the last backup, check and restore-test runs (one JSON per job).
#
#   sh infra/scripts/backup-status.sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
# shellcheck source=infra/scripts/compose.sh
. "$here/compose.sh"

# The loop runs inside the container, so $f must not expand here.
# shellcheck disable=SC2016
compose exec -T backup sh -c 'for f in /var/lib/billjack/backup-status/*.json; do [ -e "$f" ] && cat "$f"; done; true'
