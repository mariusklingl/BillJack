#!/bin/sh
# Runs one backup right now (in addition to the daily one), for example before an update.
#
#   sh infra/scripts/backup-now.sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
# shellcheck source=infra/scripts/compose.sh
. "$here/compose.sh"

compose run --rm -T backup /opt/billjack/backup/backup.sh
