#!/bin/sh
# Restores the newest (or a chosen) backup into a FRESH installation.
#
#   sh infra/scripts/restore.sh [--snapshot ID|latest] [--force]
#
# Fresh installation = new server, .env and secrets in place (the same RESTIC_PASSWORD and
# SECRETS_MASTER_KEY as before!), and only the database started – no migration yet:
#   docker compose -f infra/compose.production.yml up -d postgres
# The script refuses to touch a database that already has tables, or a files folder with files;
# --force overrides that on purpose (the database content is then replaced by the backup).
# Afterwards start everything: docker compose -f infra/compose.production.yml up -d
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
# shellcheck source=infra/scripts/compose.sh
. "$here/compose.sh"

force=0
for arg in "$@"; do
  if [ "$arg" = "--force" ]; then force=1; fi
done

if [ "$force" -eq 1 ]; then
  echo "--force: stopping web server, API and worker so nothing writes during the restore …"
  compose stop caddy api worker || true
fi

echo "Starting the database …"
compose up -d --wait postgres

echo "Restoring …"
status=0
compose --profile tools run --rm -T restore /opt/billjack/backup/restore.sh "$@" || status=$?

if [ "$status" -eq 0 ]; then
  cat <<'NEXT'

The restore is complete and verified. Start BillJack:
  docker compose -f infra/compose.production.yml up -d
(The migration service runs first and finds the schema already up to date.)
NEXT
fi
exit "$status"
