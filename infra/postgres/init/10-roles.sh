#!/bin/sh
# Creates the two database roles of BillJack (docs/security.md §7).
# Runs once, when the Postgres data directory is initialised (docker-entrypoint-initdb.d).
#   billjack_migrator – owns database and schema, runs migrations (DDL)
#   billjack_app      – used by API and worker: data access only, no DDL,
#                       not the table owner, so row-level security applies to it
# Passwords come from the environment, never from this file.
set -eu

: "${BILLJACK_MIGRATOR_PASSWORD:?BILLJACK_MIGRATOR_PASSWORD is required}"
: "${BILLJACK_APP_PASSWORD:?BILLJACK_APP_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  -v db_name="$POSTGRES_DB" \
  -v migrator_password="$BILLJACK_MIGRATOR_PASSWORD" \
  -v app_password="$BILLJACK_APP_PASSWORD" <<'SQL'
CREATE ROLE billjack_migrator LOGIN PASSWORD :'migrator_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE billjack_app LOGIN PASSWORD :'app_password'
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;

ALTER DATABASE :"db_name" OWNER TO billjack_migrator;
REVOKE ALL ON DATABASE :"db_name" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db_name" TO billjack_app;

ALTER SCHEMA public OWNER TO billjack_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO billjack_app;

-- Everything the migrator creates later is usable (not alterable) by the app role.
ALTER DEFAULT PRIVILEGES FOR ROLE billjack_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO billjack_app;
ALTER DEFAULT PRIVILEGES FOR ROLE billjack_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO billjack_app;
ALTER DEFAULT PRIVILEGES FOR ROLE billjack_migrator IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO billjack_app;
SQL
