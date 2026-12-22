#!/usr/bin/env bash
# Restores a backup into the real database and the real files volume (service "restore").
#   restore.sh [--snapshot ID|latest] [--force]
# Refuses to run when the database already contains tables or the files folder is not empty,
# unless --force is given. With --force the database objects are replaced by the backup;
# files are only added (stored files are immutable and never overwritten).
# Run it through infra/scripts/restore.sh, which stops API and worker first.
BJ_COMPONENT=restore
# shellcheck source=infra/backup/lib.sh
. "$(dirname "$0")/lib.sh"

JOB=restore
snapshot_arg=latest
force=0
while [ $# -gt 0 ]; do
  case "$1" in
    --force) force=1 ;;
    --snapshot)
      [ $# -ge 2 ] || { echo "usage: restore.sh [--snapshot ID|latest] [--force]" >&2; exit 64; }
      snapshot_arg=$2
      shift
      ;;
    *) echo "usage: restore.sh [--snapshot ID|latest] [--force]" >&2; exit 64 ;;
  esac
  shift
done
case "$snapshot_arg" in
  latest | [0-9a-f]*) ;;
  *) echo "error: invalid snapshot id" >&2; exit 64 ;;
esac

mkdir -p "$WORK_DIR" "$STATUS_DIR"
exec 9>"$WORK_DIR/.lock"
flock -n 9 || { echo "error: a backup job is running right now; try again in a few minutes" >&2; exit 75; }

[ -n "${RESTIC_REPOSITORY:-}" ] || fail "$JOB" repository-not-configured
bj_require_secret DB_POSTGRES_PASSWORD || fail "$JOB" database-password-missing
export PGHOST=$DB_HOST PGPORT=5432 PGUSER=postgres PGDATABASE=$DB_NAME PGPASSWORD=$DB_POSTGRES_PASSWORD

log info restore-start "snapshot=$snapshot_arg" "force=$force"
write_status "$JOB" running ""

# --- the target must be empty --------------------------------------------------------------
tables_present=$(psql -X -q -A -t -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') AND schemaname !~ '^pg_'") ||
  fail "$JOB" database-unreachable
files_present=0
if [ -n "$(find "$FILES_DIR" -mindepth 1 -type f -print -quit 2>/dev/null)" ]; then files_present=1; fi
if [ "$force" -eq 0 ] && { [ "$tables_present" -gt 0 ] || [ "$files_present" -gt 0 ]; }; then
  cat >&2 <<'MSG'
error: the target is not empty (the database already has tables, or the files folder has files).
A restore is meant for a fresh environment: start only the database
  docker compose -f infra/compose.production.yml up -d postgres
and run the restore again. To replace an existing installation on purpose, add --force
(the database content is then replaced by the backup).
MSG
  write_status "$JOB" failed target-not-empty
  exit 3
fi

prepare_repository existing "$JOB"

scratch="$WORK_DIR/restore"
trap 'rm -rf "$scratch"' EXIT
rm -rf "$scratch"
mkdir -p "$scratch"

if [ "$snapshot_arg" = latest ]; then
  snapshot=$(restic_cmd snapshots --host billjack --tag billjack --latest 1 --json 2>/dev/null |
    jq -r '.[-1].short_id // empty') || true
else
  snapshot=$snapshot_arg
fi
[ -n "$snapshot" ] || fail "$JOB" no-snapshot
log info restore-fetch "snapshot=$snapshot"
restic_cmd restore "$snapshot" --target "$scratch/data" --quiet >/dev/null 2>"$WORK_DIR/.restic-error" ||
  { mask_urls <"$WORK_DIR/.restic-error" | head -n 3 >&2; fail "$JOB" restic-restore-failed "snapshot=$snapshot"; }

restored_current="$scratch/data$WORK_DIR/current"
restored_files="$scratch/data$FILES_DIR"
[ -s "$restored_current/billjack.dump" ] || fail "$JOB" dump-missing "snapshot=$snapshot"
mkdir -p "$restored_files"

# Verify the fetched backup before anything is changed.
verify_files "$restored_files" "$restored_current/files.sha256" ||
  fail "$JOB" file-hashes-differ "snapshot=$snapshot"
pg_restore --list "$restored_current/billjack.dump" >/dev/null ||
  fail "$JOB" dump-unreadable "snapshot=$snapshot"

# --- database -------------------------------------------------------------------------------
if [ "$force" -eq 1 ] && [ "$tables_present" -gt 0 ]; then
  # Replace the content in ONE transaction: drop every application schema, recreate the empty
  # `public` schema for the migrator role, then replay the dump. If anything fails, the old
  # content stays as it was.
  log warn restore-replacing-database
  schemas=$(psql -X -q -A -t -v ON_ERROR_STOP=1 -c "SELECT string_agg(format('%I', nspname), ' ') FROM pg_namespace WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'public') AND nspname !~ '^pg_'") ||
    fail "$JOB" database-unreachable
  {
    for schema in $schemas; do printf 'DROP SCHEMA IF EXISTS %s CASCADE;\n' "$schema"; done
    printf 'DROP SCHEMA public CASCADE;\nCREATE SCHEMA public AUTHORIZATION billjack_migrator;\n'
    pg_restore --no-owner --role=billjack_migrator -f - "$restored_current/billjack.dump"
  } | PGOPTIONS='-c client_min_messages=warning' psql -X -q -1 -v ON_ERROR_STOP=1 -d "$DB_NAME" >/dev/null ||
    fail "$JOB" database-restore-failed "snapshot=$snapshot"
else
  restore_dump -d "$DB_NAME" "$restored_current/billjack.dump" ||
    fail "$JOB" database-restore-failed "snapshot=$snapshot"
fi

# --- files (added, never overwritten) ------------------------------------------------------
(cd "$restored_files" && find . -type f -print0) | while IFS= read -r -d '' file; do
  if [ ! -e "$FILES_DIR/$file" ]; then
    mkdir -p "$FILES_DIR/$(dirname "$file")"
    cp -p "$restored_files/$file" "$FILES_DIR/$file"
  fi
done

# --- verify the result ----------------------------------------------------------------------
compare_counts "$restored_current/tables.tsv" ||
  fail "$JOB" row-counts-differ "snapshot=$snapshot"
verify_files "$FILES_DIR" "$restored_current/files.sha256" ||
  fail "$JOB" file-hashes-differ "snapshot=$snapshot"

tables=$(wc -l <"$restored_current/tables.tsv" | tr -d ' ')
files=$(wc -l <"$restored_current/files.sha256" | tr -d ' ')
log info restore-ok "snapshot=$snapshot" "tables=$tables" "files=$files"
write_status "$JOB" ok "" "snapshot=$snapshot" "tables=$tables" "files=$files"
echo "Restore finished: $tables tables and $files files match the backup."
