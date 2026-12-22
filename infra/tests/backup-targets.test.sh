#!/usr/bin/env bash
# Tests of validate_repository() in infra/backup/lib.sh: which backup targets the backup refuses
# (clear text, switched-off certificate or host-key checks) and which it accepts.
# Runs on the CI runner and on a developer machine (bash 3.2 or newer); needs no network, no
# restic and no container. Every case runs in a fresh process with an empty environment.
# Usage: bash infra/tests/backup-targets.test.sh
set -euo pipefail

root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/billjack-backup-targets.XXXXXX")
trap 'rm -rf "$work"' EXIT

creds="$work/credentials"
mkdir -p "$creds" "$work/tmp"
# Invented placeholders: the checks only look at whether the files exist and are not empty.
printf 'storage.billjack.example ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIInventedPlaceholderKeyForTestsOnly\n' \
  >"$creds/known_hosts"
printf 'invented placeholder, not a key\n' >"$creds/id_ed25519"

failures=0
count=0

# write_conf NAME – rclone.conf of one case, read from stdin.
write_conf() { cat >"$work/$1.conf"; }

# run_case EXPECTED NAME REPOSITORY [CONF] [VAR=value ...]
#   EXPECTED: accept (exit code 0) or refuse (exit code 1)
run_case() {
  local expected=$1 name=$2 repo=$3 conf=${4:-none}
  shift 3
  [ $# -gt 0 ] && shift
  local rc=0
  env -i PATH="$PATH" TMPDIR="$work/tmp" \
    BJ_SECRETS_LIB="$root/infra/docker/secrets.sh" \
    STATUS_DIR="$work/status" WORK_DIR="$work/work" RESTIC_CACHE_DIR="$work/cache" \
    BACKUP_SSH_KEY_FILE="$creds/id_ed25519" BACKUP_KNOWN_HOSTS_FILE="$creds/known_hosts" \
    RCLONE_CONFIG="$work/$conf.conf" RESTIC_REPOSITORY="$repo" "$@" \
    bash -c '. "$1/infra/backup/lib.sh"; validate_repository' validate "$root" \
    >/dev/null 2>"$work/stderr" || rc=$?
  count=$((count + 1))
  local ok=0
  case "$expected" in
    accept) [ "$rc" -eq 0 ] && ok=1 ;;
    refuse) [ "$rc" -eq 1 ] && ok=1 ;;
  esac
  if [ "$ok" -eq 1 ]; then
    printf 'ok      %-7s %s\n' "$expected" "$name"
  else
    failures=$((failures + 1))
    printf 'FAILED  %-7s %s (exit code %s)\n' "$expected" "$name" "$rc"
    sed 's/^/        /' "$work/stderr"
  fi
}

# --- rclone.conf of the cases (all hosts invented) ------------------------------------------
write_conf ftps-good <<'CONF'
[billjack-ftps]
type = ftp
host = ftp.billjack.example
user = backup
pass = invented-obscured-value
explicit_tls = true
CONF
write_conf ftps-implicit <<'CONF'
[billjack-ftps]
type = ftp
host = ftp.billjack.example
tls = True
CONF
write_conf ftp-plain <<'CONF'
[billjack-ftp]
type = ftp
host = ftp.billjack.example
CONF
write_conf ftps-no-cert-check <<'CONF'
[billjack-ftps]
type = ftp
host = ftp.billjack.example
explicit_tls = true
no_check_certificate = true
CONF
write_conf ftps-no-cert-check-upper <<'CONF'
[billjack-ftps]
type = ftp
host = ftp.billjack.example
explicit_tls = true
No_Check_Certificate = TRUE
CONF
write_conf ftps-no-cert-check-one <<'CONF'
[billjack-ftps]
type = ftp
host = ftp.billjack.example
explicit_tls = true
no_check_certificate = 1
CONF
write_conf ftps-cert-check-on <<'CONF'
[billjack-ftps]
type = ftp
host = ftp.billjack.example
explicit_tls = true
no_check_certificate = false
CONF
write_conf sftp-unpinned <<'CONF'
[sftp-unpinned]
type = sftp
host = storage.billjack.example
user = backup
key_file = /run/backup-credentials/id_ed25519
CONF
write_conf sftp-pinned <<CONF
[sftp-pinned]
type = sftp
host = storage.billjack.example
user = backup
key_file = /run/backup-credentials/id_ed25519
known_hosts_file = $creds/known_hosts
CONF
write_conf sftp-pinned-missing-file <<CONF
[sftp-pinned]
type = sftp
host = storage.billjack.example
known_hosts_file = $work/does-not-exist
CONF
write_conf sftp-insecure-cipher <<CONF
[sftp-pinned]
type = sftp
host = storage.billjack.example
known_hosts_file = $creds/known_hosts
insecure_cipher = true
CONF
write_conf crypt-over-unpinned <<'CONF'
[sftp-unpinned]
type = sftp
host = storage.billjack.example

[billjack-crypt]
type = crypt
remote = sftp-unpinned:billjack
password = invented-obscured-value
CONF
write_conf s3-plain <<'CONF'
[s3-plain]
type = s3
provider = Minio
endpoint = http://storage.billjack.example:9000
CONF
write_conf s3-plain-upper <<'CONF'
[s3-plain]
type = s3
provider = Minio
endpoint = HTTP://storage.billjack.example:9000
CONF
write_conf s3-https <<'CONF'
[s3-https]
type = s3
provider = Minio
endpoint = https://storage.billjack.example:9000
CONF
write_conf webdav-plain <<'CONF'
[webdav-plain]
type = webdav
url = http://storage.billjack.example/dav
CONF

# --- plain restic targets -------------------------------------------------------------------
run_case refuse 'rest over http' 'rest:http://storage.billjack.example/'
run_case refuse 'rest over HTTP (upper case)' 'rest:HTTP://storage.billjack.example/'
run_case refuse 's3 over http' 's3:http://storage.billjack.example/bucket'
run_case refuse 's3 over HTTP (upper case)' 's3:HTTP://storage.billjack.example/bucket'
run_case refuse 'plain FTP' 'ftp:storage.billjack.example'
run_case refuse 'plain FTP (upper case)' 'FTP:storage.billjack.example'
run_case refuse 'certificate check off in the repository' \
  'rest:https://storage.billjack.example/ --insecure-tls'
run_case accept 'rest over https' 'rest:https://storage.billjack.example/'
run_case accept 's3 over https' 's3:https://storage.billjack.example/bucket'
run_case accept 'local folder' '/backup-target'

# --- sftp -----------------------------------------------------------------------------------
run_case accept 'sftp with key and pinned host key' 'sftp:backup@storage.billjack.example:/billjack'
run_case accept 'SFTP (upper case) is checked like sftp' \
  'SFTP:backup@storage.billjack.example:/billjack'
run_case refuse 'sftp without known_hosts' 'sftp:backup@storage.billjack.example:/billjack' none \
  BACKUP_KNOWN_HOSTS_FILE="$work/does-not-exist"

# --- rclone ---------------------------------------------------------------------------------
run_case accept 'rclone ftps (explicit TLS)' 'rclone:billjack-ftps:billjack' ftps-good
run_case accept 'rclone ftps (implicit TLS, True)' 'rclone:billjack-ftps:billjack' ftps-implicit
run_case accept 'rclone ftps, no_check_certificate = false' 'rclone:billjack-ftps:billjack' \
  ftps-cert-check-on
run_case accept 'rclone sftp with known_hosts_file' 'rclone:sftp-pinned:billjack' sftp-pinned
run_case accept 'rclone s3 over https' 'rclone:s3-https:billjack' s3-https
run_case accept 'rclone with an encrypted rclone.conf' 'rclone:billjack-ftps:billjack' ftps-good \
  RCLONE_CONFIG_PASS=invented
run_case refuse 'rclone.conf missing' 'rclone:billjack-ftps:billjack' does-not-exist
run_case refuse 'rclone remote not defined' 'rclone:other:billjack' ftps-good
run_case refuse 'rclone plain FTP' 'rclone:billjack-ftp:billjack' ftp-plain
run_case refuse 'rclone ftps, no_check_certificate = true' 'rclone:billjack-ftps:billjack' \
  ftps-no-cert-check
run_case refuse 'rclone ftps, No_Check_Certificate = TRUE' 'rclone:billjack-ftps:billjack' \
  ftps-no-cert-check-upper
run_case refuse 'rclone ftps, no_check_certificate = 1' 'rclone:billjack-ftps:billjack' \
  ftps-no-cert-check-one
run_case refuse 'rclone sftp without host key check' 'rclone:sftp-unpinned:billjack' sftp-unpinned
run_case refuse 'rclone sftp, known_hosts_file missing' 'rclone:sftp-pinned:billjack' \
  sftp-pinned-missing-file
run_case refuse 'rclone sftp, insecure_cipher = true' 'rclone:sftp-pinned:billjack' \
  sftp-insecure-cipher
run_case refuse 'rclone crypt over an unpinned sftp remote' 'rclone:billjack-crypt:billjack' \
  crypt-over-unpinned
run_case refuse 'rclone s3 with http endpoint' 'rclone:s3-plain:billjack' s3-plain
run_case refuse 'rclone s3 with HTTP endpoint (upper case)' 'rclone:s3-plain:billjack' \
  s3-plain-upper
run_case refuse 'rclone webdav over http' 'rclone:webdav-plain:billjack' webdav-plain
run_case refuse 'RCLONE (upper case) with an unpinned sftp remote' 'RCLONE:sftp-unpinned:billjack' \
  sftp-unpinned

# --- environment of the backup service ------------------------------------------------------
run_case refuse 'certificate check off by RCLONE_NO_CHECK_CERTIFICATE' \
  'rclone:billjack-ftps:billjack' ftps-good RCLONE_NO_CHECK_CERTIFICATE=true
run_case refuse 'certificate check off by RCLONE_FTP_NO_CHECK_CERTIFICATE' \
  'rclone:billjack-ftps:billjack' ftps-good RCLONE_FTP_NO_CHECK_CERTIFICATE=TRUE
run_case refuse 'weak SSH ciphers by RCLONE_SFTP_INSECURE_CIPHER' \
  'rclone:sftp-pinned:billjack' sftp-pinned RCLONE_SFTP_INSECURE_CIPHER=1
run_case refuse 'certificate check off by RESTIC_INSECURE_TLS' \
  'rest:https://storage.billjack.example/' none RESTIC_INSECURE_TLS=true
run_case refuse 'rclone remote overridden by a variable' 'rclone:billjack-ftps:billjack' ftps-good \
  RCLONE_CONFIG_BILLJACK_FTPS_EXPLICIT_TLS=false
run_case refuse 'rclone remote defined by variables' 'rclone:other:billjack' ftps-good \
  RCLONE_CONFIG_OTHER_TYPE=sftp
run_case accept 'certificate check explicitly on' 'rclone:billjack-ftps:billjack' ftps-good \
  RCLONE_NO_CHECK_CERTIFICATE=false

if [ "$failures" -gt 0 ]; then
  printf '\n%s of %s cases failed\n' "$failures" "$count"
  exit 1
fi
printf '\nall %s cases passed\n' "$count"
