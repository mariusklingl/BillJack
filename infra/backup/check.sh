#!/usr/bin/env bash
# Weekly integrity check of the backup repository (restic check, with a sample of the data).
BJ_COMPONENT=check
# shellcheck source=infra/backup/lib.sh
. "$(dirname "$0")/lib.sh"

JOB=check
mkdir -p "$WORK_DIR" "$STATUS_DIR"
exec 9>"$WORK_DIR/.lock"
if ! flock -n 9; then
  log warn check-skipped reason=already-running
  exit 75
fi
if [ -z "${RESTIC_REPOSITORY:-}" ]; then
  write_status "$JOB" disabled repository-not-configured
  exit 0
fi

log info check-start
write_status "$JOB" running ""
prepare_repository existing "$JOB"
restic_cmd check --read-data-subset="${BACKUP_CHECK_READ_SUBSET:-5%}" --quiet \
  >/dev/null 2>"$WORK_DIR/.restic-error" ||
  { mask_urls <"$WORK_DIR/.restic-error" | head -n 5 >&2; fail "$JOB" repository-check-failed; }
log info check-ok
write_status "$JOB" ok ""
