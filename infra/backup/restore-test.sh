#!/usr/bin/env bash
# Restore test: restores the newest snapshot into a throw-away PostgreSQL (own cluster inside
# this container, socket only) and a throw-away folder, then compares
#   - the row count of every table with the manifest taken when the backup was made
#   - the SHA-256 of every stored file with files.sha256
# Nothing of the live system is touched. Result: status/restore-test.json.
BJ_COMPONENT=restore-test
# shellcheck source=infra/backup/lib.sh
. "$(dirname "$0")/lib.sh"

JOB=restore-test
mkdir -p "$WORK_DIR" "$STATUS_DIR"
exec 9>"$WORK_DIR/.lock"
if ! flock -n 9; then
  log warn restore-test-skipped reason=already-running
  exit 75
fi
if [ -z "${RESTIC_REPOSITORY:-}" ]; then
  write_status "$JOB" disabled repository-not-configured
  exit 0
fi

started_epoch=$(date +%s)
log info restore-test-start
write_status "$JOB" running ""
prepare_repository existing "$JOB"

scratch="$WORK_DIR/restore-test"
sock=/tmp/billjack-restore-test-pg
cleanup() {
  if [ -d "$scratch/pgdata" ]; then
    pg_ctl -D "$scratch/pgdata" -m immediate stop >/dev/null 2>&1 || true
  fi
  rm -rf "$scratch" "$sock"
}
trap cleanup EXIT
rm -rf "$scratch" "$sock"
mkdir -p "$scratch/files" "$sock"

snapshot=$(restic_cmd snapshots --host billjack --tag billjack --latest 1 --json 2>/dev/null |
  jq -r '.[-1].short_id // empty') || true
[ -n "$snapshot" ] || fail "$JOB" no-snapshot
restic_cmd restore "$snapshot" --target "$scratch/data" --quiet >/dev/null 2>"$WORK_DIR/.restic-error" ||
  { mask_urls <"$WORK_DIR/.restic-error" | head -n 3 >&2; fail "$JOB" restic-restore-failed "snapshot=$snapshot"; }

restored_current="$scratch/data$WORK_DIR/current"
restored_files="$scratch/data$FILES_DIR"
[ -s "$restored_current/billjack.dump" ] || fail "$JOB" dump-missing "snapshot=$snapshot"
mkdir -p "$restored_files"

# --- throw-away database --------------------------------------------------------------------
export PGHOST=$sock PGUSER=postgres PGDATABASE=postgres
unset PGPASSWORD
initdb -D "$scratch/pgdata" -U postgres --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null ||
  fail "$JOB" scratch-database-failed "snapshot=$snapshot"
pg_ctl -D "$scratch/pgdata" -w -s \
  -o "-c listen_addresses= -c unix_socket_directories=$sock -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c shared_buffers=64MB -c max_connections=10" \
  start >/dev/null || fail "$JOB" scratch-database-failed "snapshot=$snapshot"
psql -X -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $DB_NAME" >/dev/null ||
  fail "$JOB" scratch-database-failed "snapshot=$snapshot"
export PGDATABASE=$DB_NAME
POSTGRES_USER=postgres POSTGRES_DB=$DB_NAME \
  BILLJACK_MIGRATOR_PASSWORD=$(head -c 18 /dev/urandom | base64 | tr -d '/+=\n') \
  BILLJACK_APP_PASSWORD=$(head -c 18 /dev/urandom | base64 | tr -d '/+=\n') \
  sh /opt/billjack/roles/10-roles.sh >/dev/null || fail "$JOB" scratch-roles-failed "snapshot=$snapshot"

restore_dump -d "$DB_NAME" "$restored_current/billjack.dump" ||
  fail "$JOB" database-restore-failed "snapshot=$snapshot"

# --- compare --------------------------------------------------------------------------------
compare_counts "$restored_current/tables.tsv" ||
  fail "$JOB" row-counts-differ "snapshot=$snapshot"
verify_files "$restored_files" "$restored_current/files.sha256" ||
  fail "$JOB" file-hashes-differ "snapshot=$snapshot"

tables=$(wc -l <"$restored_current/tables.tsv" | tr -d ' ')
files_expected=$(wc -l <"$restored_current/files.sha256" | tr -d ' ')
files_found=$(find "$restored_files" -type f | wc -l | tr -d ' ')
extra=$((files_found - files_expected))
duration=$(($(date +%s) - started_epoch))
log info restore-test-ok "snapshot=$snapshot" "tables=$tables" "files=$files_expected" \
  "filesAddedLater=$extra" "seconds=$duration"
write_status "$JOB" ok "" "snapshot=$snapshot" "tables=$tables" "files=$files_expected" \
  "filesAddedLater=$extra" "durationSeconds=$duration"
