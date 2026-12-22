#!/usr/bin/env bash
# One backup run: consistent database dump + files folder -> encrypted restic snapshot.
#   - pg_dump (custom format) and a table-row-count manifest come from ONE database snapshot
#   - files.sha256 lists every stored file; stored files are immutable
#   - restic encrypts and deduplicates before anything leaves this container
# Writes status/backup.json and log lines; exit code 0 only when the snapshot was stored.
BJ_COMPONENT=backup
# shellcheck source=infra/backup/lib.sh
. "$(dirname "$0")/lib.sh"

JOB=backup
started_epoch=$(date +%s)
mkdir -p "$WORK_DIR" "$STATUS_DIR"

# One run at a time (scheduler and manual runs share the lock).
exec 9>"$WORK_DIR/.lock"
if ! flock -n 9; then
  log warn backup-skipped reason=already-running
  exit 75
fi

if [ -z "${RESTIC_REPOSITORY:-}" ]; then
  log warn backup-disabled reason=repository-not-configured
  write_status "$JOB" disabled repository-not-configured
  exit 0
fi

# BACKUP_PRUNE=false: this container never deletes anything at the target. For targets that only
# allow appending (restic rest-server --append-only, S3 with object lock); old snapshots are then
# removed from a second, trusted machine (handbook, "Backups gegen Löschen schützen").
case "${BACKUP_PRUNE:-true}" in
  true | false) ;;
  *)
    echo "error: BACKUP_PRUNE must be true or false" >&2
    fail "$JOB" prune-setting-invalid
    ;;
esac

log info backup-start
write_status "$JOB" running "" startedAt="$(now)"
prepare_repository init "$JOB"

bj_require_secret DB_BACKUP_PASSWORD 2>/dev/null || fail "$JOB" database-password-missing
export PGHOST=$DB_HOST PGPORT=5432 PGUSER=billjack_backup PGDATABASE=$DB_NAME
export PGPASSWORD=$DB_BACKUP_PASSWORD

current="$WORK_DIR/current"
rm -rf "$current"
mkdir -p "$current"
trap 'rm -rf "$current"' EXIT

# --- database: row counts and dump from the same snapshot --------------------------------
coproc PSQL { exec psql -X -q -A -t -v ON_ERROR_STOP=1 2>&1; }
psql_send() { printf '%s\n' "$1" >&"${PSQL[1]}"; }
psql_collect() { # reads the answer up to the sentinel line
  local line
  psql_send "SELECT '--done--';"
  while IFS= read -r line <&"${PSQL[0]}"; do
    [ "$line" = "--done--" ] && return 0
    printf '%s\n' "$line"
  done
  return 1
}

psql_send "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;"
psql_send "SELECT pg_export_snapshot();"
snapshot_id=$(psql_collect) || fail "$JOB" database-unreachable
case "$snapshot_id" in
  '' | *[!0-9A-Fa-f-]*) fail "$JOB" database-snapshot-failed ;;
  *) ;;
esac

psql_send "$TABLE_COUNTS_SQL"
psql_collect >"$current/tables.tsv" || fail "$JOB" database-count-failed
table_count=$(wc -l <"$current/tables.tsv" | tr -d ' ')
[ "$table_count" -gt 0 ] || fail "$JOB" database-empty

pg_dump --format=custom --compress=0 --no-owner --snapshot="$snapshot_id" \
  --file="$current/billjack.dump" || fail "$JOB" database-dump-failed

psql_send "COMMIT;"
psql_send '\q'
wait "$PSQL_PID" || true
unset PGPASSWORD

# --- files: manifest of hashes -------------------------------------------------------------
(cd "$FILES_DIR" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum) \
  >"$current/files.sha256" || fail "$JOB" files-manifest-failed
file_count=$(wc -l <"$current/files.sha256" | tr -d ' ')

jq -n --arg at "$(now)" --argjson tables "$table_count" --argjson files "$file_count" \
  '{format: 1, createdAt: $at, tables: $tables, files: $files}' >"$current/meta.json"

# --- snapshot ------------------------------------------------------------------------------
summary=$(restic_cmd backup --json --host billjack --tag billjack --exclude-caches \
  "$current" "$FILES_DIR" 2>"$WORK_DIR/.restic-error" | jq -c 'select(.message_type == "summary")') ||
  { mask_urls <"$WORK_DIR/.restic-error" | head -n 3 >&2; fail "$JOB" restic-backup-failed; }
restic_snapshot=$(jq -r '.snapshot_id // empty' <<<"$summary")
bytes_added=$(jq -r '.data_added // 0' <<<"$summary")
[ -n "$restic_snapshot" ] || fail "$JOB" restic-backup-failed

# --- retention -----------------------------------------------------------------------------
if [ "${BACKUP_PRUNE:-true}" = true ]; then
  forget_args=(--host billjack --tag billjack
    --keep-daily "${BACKUP_KEEP_DAILY:-7}"
    --keep-weekly "${BACKUP_KEEP_WEEKLY:-4}"
    --keep-monthly "${BACKUP_KEEP_MONTHLY:-12}")
  if [ "${BACKUP_KEEP_YEARLY:-10}" -gt 0 ]; then
    forget_args+=(--keep-yearly "${BACKUP_KEEP_YEARLY:-10}")
  fi
  restic_cmd forget --quiet --prune "${forget_args[@]}" >/dev/null 2>"$WORK_DIR/.restic-error" ||
    { mask_urls <"$WORK_DIR/.restic-error" | head -n 3 >&2; fail "$JOB" retention-failed "snapshot=${restic_snapshot:0:8}"; }
else
  log info retention-skipped reason=prune-disabled
fi

duration=$(($(date +%s) - started_epoch))
log info backup-ok "snapshot=${restic_snapshot:0:8}" "tables=$table_count" "files=$file_count" \
  "bytesAdded=$bytes_added" "seconds=$duration"
write_status "$JOB" ok "" "snapshot=${restic_snapshot:0:8}" "tables=$table_count" \
  "files=$file_count" "bytesAdded=$bytes_added" "durationSeconds=$duration"
