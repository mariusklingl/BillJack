# shellcheck shell=bash
# Shared helpers of the backup scripts (sourced). Runs in the backup image (Alpine, bash).
# Nothing here ever prints a secret: log lines carry fixed event names and simple key=value
# pairs, status files carry fixed reason codes.

set -euo pipefail

: "${STATUS_DIR:=/var/lib/billjack/backup-status}"
: "${WORK_DIR:=/var/lib/billjack/backup-work}"
: "${FILES_DIR:=/var/lib/billjack/files}"
: "${DB_HOST:=postgres}"
: "${DB_NAME:=billjack}"
: "${RESTIC_CACHE_DIR:=/var/cache/restic}"
: "${BACKUP_SSH_KEY_FILE:=/run/backup-credentials/id_ed25519}"
: "${BACKUP_KNOWN_HOSTS_FILE:=/run/backup-credentials/known_hosts}"
: "${RCLONE_CONFIG:=/run/backup-credentials/rclone.conf}"
export HOME=/tmp
export RCLONE_CONFIG RESTIC_CACHE_DIR

# shellcheck source=infra/docker/secrets.sh
. "${BJ_SECRETS_LIB:-/opt/billjack/secrets.sh}"

BJ_COMPONENT=${BJ_COMPONENT:-backup}
RESTIC_OPTS=()

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# log LEVEL EVENT [key=value ...] – one line, values without spaces or secrets.
log() {
  local level=$1 event=$2
  shift 2
  printf 'ts=%s level=%s component=%s event=%s' "$(now)" "$level" "$BJ_COMPONENT" "$event"
  local pair
  for pair in "$@"; do printf ' %s' "$pair"; done
  printf '\n'
}

# mask_urls: hides credentials inside URLs (scheme://user:secret@host) in piped text.
mask_urls() { sed -E 's#(://)[^@/[:space:]]+@#\1***@#g'; }

# --- status files --------------------------------------------------------------------------
status_file() { printf '%s/%s.json' "$STATUS_DIR" "$1"; }

status_field() { # job field
  local file
  file=$(status_file "$1")
  [ -r "$file" ] || return 0
  jq -r --arg f "$2" '.[$f] // empty' "$file" 2>/dev/null || true
}

# write_status JOB STATE REASON [key=value ...]
# STATE is running | ok | failed | disabled. REASON is a short fixed code (or empty).
# lastSuccessAt survives failed runs, so the interface can show "last good backup".
write_status() {
  local job=$1 state=$2 reason=$3
  shift 3
  mkdir -p "$STATUS_DIR"
  local file last
  file=$(status_file "$job")
  last=$(status_field "$job" lastSuccessAt)
  if [ "$state" = ok ]; then last=$(now); fi
  local -a args=(--arg job "$job" --arg state "$state" --arg reason "$reason" \
    --arg at "$(now)" --arg last "$last")
  # shellcheck disable=SC2016 # $job etc. are jq variables, not shell variables
  local filter='{job:$job,state:$state,reason:$reason,updatedAt:$at,lastSuccessAt:$last}'
  local pair key
  for pair in "$@"; do
    key=${pair%%=*}
    args+=(--arg "v_$key" "${pair#*=}")
    filter+=" | .${key}=\$v_${key}"
  done
  jq -n "${args[@]}" "$filter" >"$file.tmp"
  mv "$file.tmp" "$file"
}

# fail JOB REASON [key=value ...] – records the failure and ends the process.
fail() {
  local job=$1 reason=$2
  shift 2
  log error "${job}-failed" "reason=$reason" "$@"
  write_status "$job" failed "$reason" "$@"
  exit 1
}

# --- repository ----------------------------------------------------------------------------
load_backup_secrets() {
  bj_require_secret RESTIC_PASSWORD || return 1
}

# lower TEXT – TEXT in lower case (bash 3.2 compatible, for the tests on a developer machine).
lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }

# is_true VALUE – the spellings rclone and restic accept as "on".
is_true() {
  case "$(lower "$1")" in
    true | t | 1 | yes | y | on) return 0 ;;
    *) return 1 ;;
  esac
}

# Refuses targets that would send data or credentials in clear text, or that skip the check of
# the server's identity (certificate, SSH host key). Schemes are compared without regard to case.
validate_repository() {
  local repo=${RESTIC_REPOSITORY:-}
  [ -n "$repo" ] || return 2
  local repo_lower
  repo_lower=$(lower "$repo")
  case "$repo_lower" in
    *insecure* | *no_check_certificate* | *no-check-certificate*)
      echo "error: the repository must not switch off the certificate check" >&2
      return 1
      ;;
    *) ;;
  esac
  check_backup_environment || return 1
  case "$repo_lower" in
    ftp:* | ftps:*)
      cat >&2 <<'MSG'
error: plain FTP is not supported – the login password would cross the network unencrypted.
Use SFTP (RESTIC_REPOSITORY=sftp:user@host:/path) or FTPS through rclone
(RESTIC_REPOSITORY=rclone:<remote>:<path> with `explicit_tls = true` in rclone.conf).
MSG
      return 1
      ;;
    *:http://* | *:http:*)
      echo "error: the repository must use https (no plain-HTTP targets)" >&2
      return 1
      ;;
    rclone:*) check_rclone_remote "${repo:7}" ;;
    sftp:*) prepare_sftp ;;
    *) ;;
  esac
}

# Settings in the environment of the backup service that would weaken the checks below:
# rclone remotes defined or overridden by variables (they bypass the check of rclone.conf) and
# switches that turn off certificate or host-key checks.
check_backup_environment() {
  local name value
  while IFS='=' read -r name value; do
    case "$name" in
      RCLONE_CONFIG_PASS) ;;
      RCLONE_CONFIG_*)
        echo "error: rclone remotes must be defined in rclone.conf, not by $name" >&2
        return 1
        ;;
      RCLONE_* | RESTIC_*)
        case "$name" in
          *NO_CHECK_CERTIFICATE* | *INSECURE*)
            if is_true "$value"; then
              echo "error: $name switches off a security check of the backup connection" >&2
              return 1
            fi
            ;;
          *) ;;
        esac
        ;;
      *) ;;
    esac
  done < <(env)
}

# Every remote in rclone.conf is checked (a remote may wrap another one, e.g. crypt or alias):
#   - no plain http:// address (url, endpoint, …),
#   - no switched-off certificate check (no_check_certificate) or weak SSH ciphers,
#   - ftp only with TLS, sftp only with a pinned host key (known_hosts_file).
check_rclone_remote() {
  local remote=${1%%:*}
  if [ ! -r "$RCLONE_CONFIG" ]; then
    echo "error: rclone repository, but rclone.conf is missing in the credentials folder" >&2
    return 1
  fi
  if [ -z "$(rclone_value "$remote" type)" ]; then
    echo "error: rclone remote '$remote' is not defined in rclone.conf" >&2
    return 1
  fi
  local section
  while IFS= read -r section; do
    check_rclone_section "$section" || return 1
  done < <(rclone_sections)
}

check_rclone_section() {
  local remote=$1 key value
  while IFS=$'\t' read -r key value; do
    case "$(lower "$value")" in
      http://*)
        echo "error: rclone remote '$remote' uses plain HTTP ($key)" >&2
        return 1
        ;;
      *) ;;
    esac
    case "$key" in
      no_check_certificate | insecure_cipher | *insecure*)
        if is_true "$value"; then
          echo "error: rclone remote '$remote' switches off a security check ($key)" >&2
          return 1
        fi
        ;;
      *) ;;
    esac
  done < <(rclone_entries "$remote")

  local type tls known_hosts
  type=$(lower "$(rclone_value "$remote" type)")
  case "$type" in
    ftp)
      tls=$(rclone_value "$remote" explicit_tls)
      [ -n "$tls" ] || tls=$(rclone_value "$remote" tls)
      if ! is_true "$tls"; then
        cat >&2 <<MSG
error: rclone remote '$remote' is plain FTP. Enable TLS in rclone.conf
(\`explicit_tls = true\`, or \`tls = true\` for implicit FTPS) or use SFTP.
MSG
        return 1
      fi
      ;;
    sftp)
      known_hosts=$(rclone_value "$remote" known_hosts_file)
      if [ -z "$known_hosts" ] || [ ! -s "$known_hosts" ]; then
        cat >&2 <<MSG
error: rclone remote '$remote' is SFTP without a pinned host key. Add
\`known_hosts_file = /run/backup-credentials/known_hosts\` to rclone.conf (handbook §5.1).
MSG
        return 1
      fi
      ;;
    *) ;;
  esac
}

# rclone_sections – the names of all remotes in rclone.conf, one per line.
rclone_sections() {
  awk '/^[[:space:]]*\[/ { s = $0; gsub(/^[[:space:]]*\[|\][[:space:]]*$/, "", s); print s }' \
    "$RCLONE_CONFIG"
}

# rclone_entries REMOTE – "key<TAB>value" for every setting of REMOTE (key in lower case).
rclone_entries() {
  awk -v remote="$1" '
    /^[[:space:]]*[#;]/ { next }
    /^[[:space:]]*\[/ { section = $0; gsub(/^[[:space:]]*\[|\][[:space:]]*$/, "", section); next }
    section == remote && index($0, "=") > 0 {
      k = substr($0, 1, index($0, "=") - 1); gsub(/[[:space:]]/, "", k)
      v = substr($0, index($0, "=") + 1); gsub(/^[[:space:]]+|[[:space:]]+$/, "", v)
      printf "%s\t%s\n", tolower(k), v
    }' "$RCLONE_CONFIG"
}

rclone_value() { # remote key -> value of that key in the [remote] section (as written)
  rclone_entries "$1" | awk -F '\t' -v key="$2" '$1 == key { print $2; exit }'
}

# SFTP: key and pinned host key come from the credentials folder; the host key is verified
# strictly (no trust-on-first-use inside a container nobody watches).
prepare_sftp() {
  if [ ! -r "$BACKUP_SSH_KEY_FILE" ]; then
    echo "error: SFTP repository, but no SSH key at the credentials folder (id_ed25519)" >&2
    return 1
  fi
  if [ ! -s "$BACKUP_KNOWN_HOSTS_FILE" ]; then
    cat >&2 <<'MSG'
error: SFTP repository, but no known_hosts in the credentials folder. Pin the server's host key:
  ssh-keyscan -t ed25519 storage.billjack.example > infra/backup-credentials/known_hosts
and compare its fingerprint with the one your hoster publishes.
MSG
    return 1
  fi
  local dir="${TMPDIR:-/tmp}/billjack-ssh"
  mkdir -p "$dir"
  chmod 700 "$dir"
  cp "$BACKUP_SSH_KEY_FILE" "$dir/id"
  chmod 600 "$dir/id"
  cp "$BACKUP_KNOWN_HOSTS_FILE" "$dir/known_hosts"
  RESTIC_OPTS+=(-o "sftp.args=-i $dir/id -o IdentitiesOnly=yes -o UserKnownHostsFile=$dir/known_hosts -o StrictHostKeyChecking=yes -o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=30 -o ServerAliveCountMax=6")
}

restic_cmd() { restic "${RESTIC_OPTS[@]}" "$@"; }

# prepare_repository MODE – MODE is "init" (backup may create the repository) or "existing".
prepare_repository() {
  local mode=$1 job=$2 rc=0
  [ -n "${RESTIC_REPOSITORY:-}" ] || fail "$job" repository-not-configured
  load_backup_secrets 2>/dev/null || fail "$job" restic-password-missing
  validate_repository || fail "$job" repository-config-invalid
  mkdir -p "$RESTIC_CACHE_DIR"
  restic_cmd cat config >/dev/null 2>"$WORK_DIR/.restic-error" || rc=$?
  if [ "$rc" -eq 0 ]; then return 0; fi
  if [ "$rc" -eq 10 ] && [ "$mode" = init ]; then
    log info repository-init
    restic_cmd init --quiet >/dev/null 2>"$WORK_DIR/.restic-error" ||
      { mask_urls <"$WORK_DIR/.restic-error" | head -n 3 >&2; fail "$job" repository-init-failed; }
    return 0
  fi
  mask_urls <"$WORK_DIR/.restic-error" | head -n 3 >&2
  if [ "$rc" -eq 10 ]; then fail "$job" repository-missing; fi
  fail "$job" repository-unreachable
}

# --- database --------------------------------------------------------------------------------
# SQL that lists every table with its row count, one "schema.table<TAB>count" line each.
TABLE_COUNTS_SQL="SELECT format('%I.%I', schemaname, tablename) || E'\\t' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', schemaname, tablename), false, true, '')))[1]::text FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') AND schemaname !~ '^pg_' ORDER BY 1;"

sorted() { LC_ALL=C sort; }

# restore_dump DUMP – restores into the database selected by the PG* variables, as the
# superuser, in one transaction; objects end up owned by the migrator role.
restore_dump() {
  pg_restore --no-owner --role=billjack_migrator --single-transaction --exit-on-error \
    "$@"
}

# compare_counts MANIFEST – compares the tables.tsv of a backup with the database selected by
# the PG* variables. Prints differences; returns non-zero when there are any.
compare_counts() {
  local manifest=$1 actual
  actual=$(mktemp)
  psql -X -q -A -t -v ON_ERROR_STOP=1 -c "$TABLE_COUNTS_SQL" | sorted >"$actual"
  if diff <(sorted <"$manifest") "$actual" >/dev/null; then
    rm -f "$actual"
    return 0
  fi
  diff <(sorted <"$manifest") "$actual" | head -n 20 >&2 || true
  rm -f "$actual"
  return 1
}

# verify_files DIR MANIFEST – every file of the manifest exists below DIR with the same
# SHA-256. Files below DIR that are not in the manifest (added after it was written) are
# counted but not an error: stored files are immutable, so they cannot differ.
verify_files() {
  local dir=$1 manifest=$2
  # A fresh installation has no files yet: an empty manifest is a valid state.
  if [ ! -s "$manifest" ]; then return 0; fi
  (cd "$dir" && sha256sum --check --quiet "$manifest") >&2
}
