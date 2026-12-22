#!/bin/sh
# First start of the production database (docker-entrypoint-initdb.d): creates the roles.
#   billjack_migrator, billjack_app  – see infra/postgres/init/10-roles.sh (shared with development)
#   billjack_backup                  – read-only for pg_dump: no DDL, no writes, but it must see
#                                      every row (BYPASSRLS) to take a complete backup
# Passwords come from the environment or from *_FILE paths (Docker secrets); never from here.
set -eu

# shellcheck source=infra/docker/secrets.sh
. /opt/billjack/secrets.sh

bj_require_secret DB_MIGRATOR_PASSWORD
bj_require_secret DB_APP_PASSWORD
bj_require_secret DB_BACKUP_PASSWORD

BILLJACK_MIGRATOR_PASSWORD=$DB_MIGRATOR_PASSWORD \
  BILLJACK_APP_PASSWORD=$DB_APP_PASSWORD \
  sh /opt/billjack/roles/10-roles.sh

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  -v db_name="$POSTGRES_DB" \
  -v backup_password="$DB_BACKUP_PASSWORD" <<'SQL'
CREATE ROLE billjack_backup LOGIN PASSWORD :'backup_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
GRANT pg_read_all_data TO billjack_backup;
GRANT CONNECT ON DATABASE :"db_name" TO billjack_backup;
SQL
