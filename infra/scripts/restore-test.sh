#!/bin/sh
# Restore test: restores the newest backup into a throw-away environment and compares row
# counts and file hashes. The live system is not touched. Also runs monthly on its own.
#
#   sh infra/scripts/restore-test.sh
#
# Result: exit code 0 = identical, and infra status file restore-test.json in the backup-status
# volume (see `sh infra/scripts/backup-status.sh`).
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
# shellcheck source=infra/scripts/compose.sh
. "$here/compose.sh"

compose run --rm --no-deps -T backup /opt/billjack/backup/restore-test.sh
