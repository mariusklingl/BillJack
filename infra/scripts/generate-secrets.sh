#!/bin/sh
# Generates strong random secrets for a BillJack installation – without printing them.
#
#   sh infra/scripts/generate-secrets.sh                    fill the empty secrets in infra/.env
#   sh infra/scripts/generate-secrets.sh --docker-secrets   write them as files in infra/secrets/
#   sh infra/scripts/generate-secrets.sh --setup-token      also create a SETUP_TOKEN
#
# Existing non-empty values are never overwritten (a new master key or database password
# would lock you out of data that is already stored). Run it again after adding variables.
set -eu

usage() {
  cat >&2 <<'USAGE'
usage: generate-secrets.sh [--docker-secrets] [--setup-token] [--env-file PATH] [--secrets-dir PATH]
USAGE
  exit 64
}

script_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
infra_dir=$(dirname "$script_dir")
mode='env'
with_setup_token=0
env_file="$infra_dir/.env"
secrets_dir="$infra_dir/secrets"

while [ $# -gt 0 ]; do
  case "$1" in
    --docker-secrets) mode=files ;;
    --setup-token) with_setup_token=1 ;;
    --env-file)
      [ $# -ge 2 ] || usage
      env_file=$2
      shift
      ;;
    --secrets-dir)
      [ $# -ge 2 ] || usage
      secrets_dir=$2
      shift
      ;;
    -h | --help) usage ;;
    *) usage ;;
  esac
  shift
done

# Files created here are private to the current user.
umask 077

# --- random values (POSIX tools only; /dev/urandom is the kernel's CSPRNG) ---------------
random_hex() { # $1 = number of random bytes
  od -An -N "$1" -tx1 /dev/urandom | tr -d ' \n'
}
random_base64() { # $1 = number of random bytes
  head -c "$1" /dev/urandom | base64 | tr -d '\n'
}

generate() { # $1 = variable name
  case "$1" in
    DB_*_PASSWORD) random_hex 24 ;; # hex: safe inside connection URLs
    AUTH_SECRET) random_base64 48 ;;
    SECRETS_MASTER_KEY_V1) random_base64 32 ;; # exactly 32 bytes, Base64
    RESTIC_PASSWORD) random_base64 33 ;;
    SETUP_TOKEN) random_hex 32 ;;
    *) return 1 ;;
  esac
}

generated="DB_POSTGRES_PASSWORD DB_MIGRATOR_PASSWORD DB_APP_PASSWORD DB_BACKUP_PASSWORD AUTH_SECRET SECRETS_MASTER_KEY_V1 RESTIC_PASSWORD"
if [ "$with_setup_token" -eq 1 ]; then generated="$generated SETUP_TOKEN"; fi
# Secrets you supply yourself; in Docker-secrets mode an empty file is created for each.
supplied="SECRETS_MASTER_KEY_V2 SECRETS_MASTER_KEY_V3 SMTP_PASSWORD"
if [ "$with_setup_token" -eq 0 ]; then supplied="$supplied SETUP_TOKEN"; fi

lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }

# --- .env mode -----------------------------------------------------------------------------
current_value() { # $1 = name; prints the value in $env_file ("" when missing or empty)
  awk -v name="$1" '
    index($0, name "=") == 1 {
      v = substr($0, length(name) + 2)
      gsub(/^[ \t]+|[ \t]+$/, "", v)
      if (v == "\"\"" || v == "'"'"''"'"'") v = ""
      print v
      exit
    }' "$env_file"
}

set_value() { # $1 = name, $2 = value (passed through the environment, never argv)
  tmp="$env_file.tmp.$$"
  BJ_VALUE=$2 awk -v name="$1" '
    BEGIN { value = ENVIRON["BJ_VALUE"]; done = 0 }
    index($0, name "=") == 1 && !done { print name "=" value; done = 1; next }
    { print }
    END { if (!done) print name "=" value }' "$env_file" >"$tmp"
  mv "$tmp" "$env_file"
}

if [ "$mode" = env ]; then
  if [ ! -f "$env_file" ]; then
    example="$infra_dir/.env.production.example"
    [ -f "$example" ] || {
      echo "error: $example not found" >&2
      exit 1
    }
    cp "$example" "$env_file"
    echo "created $env_file from the example"
  fi
  chmod 600 "$env_file"
  for name in $generated; do
    if [ -n "$(current_value "$name")" ]; then
      echo "kept:      $name"
    else
      set_value "$name" "$(generate "$name")"
      echo "generated: $name"
    fi
  done
  chmod 600 "$env_file"
  cat <<NOTE

Done. $env_file is readable only by you (mode 600); no value was printed.
Keep a copy of SECRETS_MASTER_KEY_V1 and RESTIC_PASSWORD separate from this server
(for example in a password manager): without them, stored mailbox passwords and every
backup are unreadable.
NOTE
  exit 0
fi

# --- Docker-secrets mode -------------------------------------------------------------------
# The directory is private (700); the files are readable (444) because the containers run as
# unprivileged users that are not you. Docker bind-mounts them below /run/secrets.
mkdir -p "$secrets_dir"
chmod 700 "$secrets_dir"
for name in $generated; do
  file="$secrets_dir/$(lower "$name")"
  if [ -s "$file" ]; then
    echo "kept:      $name"
  else
    (umask 077 && printf '%s' "$(generate "$name")" >"$file")
    chmod 444 "$file"
    echo "generated: $name"
  fi
done
for name in $supplied; do
  file="$secrets_dir/$(lower "$name")"
  if [ ! -e "$file" ]; then
    : >"$file"
    chmod 444 "$file"
    echo "created:   $name (empty – fill it in if you need it)"
  fi
done
cat <<NOTE

Done. Secret files are in $secrets_dir (directory mode 700); no value was printed.
Start with both compose files:
  docker compose -f infra/compose.production.yml -f infra/compose.docker-secrets.yml up -d
Keep a copy of secrets/secrets_master_key_v1 and secrets/restic_password separate from this
server: without them, stored mailbox passwords and every backup are unreadable.
NOTE
