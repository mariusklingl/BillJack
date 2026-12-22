#!/usr/bin/env bash
# Long-running scheduler of the backup container (no cron, no root needed).
#   daily    backup, after BACKUP_HOUR_UTC (retried hourly after a failure)
#   weekly   restic check, on BACKUP_CHECK_WEEKDAY (1 = Monday … 7 = Sunday), after the backup
#   monthly  restore test, on BACKUP_RESTORE_TEST_DAY, after the backup
# A job that already succeeded today (this month for the restore test) is not repeated, also
# not after a container restart: the decision is read from the status files.
BJ_COMPONENT=scheduler
# shellcheck source=infra/backup/lib.sh
. "$(dirname "$0")/lib.sh"

here=$(dirname "$0")
retry_seconds=$((${BACKUP_RETRY_MINUTES:-60} * 60))
declare -A last_attempt=()
stopping=0
trap 'stopping=1' TERM INT

# ran_since JOB PREFIX – did JOB succeed at a time starting with PREFIX (a date or month)?
succeeded_in() {
  local job=$1 prefix=$2 at
  at=$(status_field "$job" lastSuccessAt)
  [[ "$at" == "$prefix"* ]]
}

# due JOB – not within the retry pause after an attempt.
retry_ok() {
  local job=$1 last=${last_attempt[$1]:-0}
  [ $(($(date +%s) - last)) -ge "$retry_seconds" ]
}

run_job() { # job script
  last_attempt[$1]=$(date +%s)
  "$here/$2" || log warn "$1-run-failed" "exit=$?"
}

if [ -z "${RESTIC_REPOSITORY:-}" ]; then
  log warn backup-disabled reason=repository-not-configured \
    hint="set RESTIC_REPOSITORY in infra/.env to enable backups"
  write_status backup disabled repository-not-configured
fi
log info scheduler-start "hourUtc=${BACKUP_HOUR_UTC:-2}"

while [ "$stopping" -eq 0 ]; do
  touch /tmp/heartbeat
  if [ -n "${RESTIC_REPOSITORY:-}" ]; then
    today=$(date -u +%F)
    month=$(date -u +%Y-%m)
    hour=$((10#$(date -u +%H)))
    weekday=$(date -u +%u)
    day=$((10#$(date -u +%d)))
    if [ "$hour" -ge "${BACKUP_HOUR_UTC:-2}" ] && ! succeeded_in backup "$today" && retry_ok backup; then
      run_job backup backup.sh
    fi
    if succeeded_in backup "$today"; then
      if [ "$weekday" -eq "${BACKUP_CHECK_WEEKDAY:-7}" ] && ! succeeded_in check "$today" && retry_ok check; then
        run_job check check.sh
      fi
      if [ "$day" -ge "${BACKUP_RESTORE_TEST_DAY:-1}" ] && ! succeeded_in restore-test "$month" && retry_ok restore-test; then
        run_job restore-test restore-test.sh
      fi
    fi
  fi
  # Sleep in short steps so SIGTERM is handled promptly.
  for _ in 1 2 3 4 5 6; do
    [ "$stopping" -eq 0 ] || break
    touch /tmp/heartbeat
    sleep 10 &
    wait $! || true
  done
done
log info scheduler-stop
