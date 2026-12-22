#!/bin/sh
# Entrypoint of the application image (API, worker, migrations).
# Resolves secrets from the environment or from *_FILE paths (Docker secrets), builds the
# database URLs from the role passwords, then starts the given command. Nothing is printed.
set -eu

# shellcheck source=infra/docker/secrets.sh
. /opt/billjack/secrets.sh

for name in AUTH_SECRET SETUP_TOKEN SMTP_PASSWORD \
  SECRETS_MASTER_KEY_V1 SECRETS_MASTER_KEY_V2 SECRETS_MASTER_KEY_V3 SECRETS_MASTER_KEY_V4 \
  SECRETS_MASTER_KEY_V5 SECRETS_MASTER_KEY_V6 SECRETS_MASTER_KEY_V7 SECRETS_MASTER_KEY_V8 \
  SECRETS_MASTER_KEY_V9; do
  bj_load_secret "$name"
done

# BILLJACK_DB_ROLE decides which connection the process gets: the application role for API and
# worker (data access only) or the migrator role for the one-shot migration service.
case "${BILLJACK_DB_ROLE:-app}" in
  app)
    bj_require_secret DB_APP_PASSWORD
    DATABASE_URL=$(BJ_ROLE=billjack_app BJ_PASSWORD=$DB_APP_PASSWORD node -e '
      const u = new URL("postgres://x@" + process.env.DB_HOST + ":5432/" + process.env.DB_NAME);
      u.username = process.env.BJ_ROLE;
      u.password = process.env.BJ_PASSWORD;
      process.stdout.write(u.href);
    ')
    export DATABASE_URL
    ;;
  migrator)
    bj_require_secret DB_MIGRATOR_PASSWORD
    DATABASE_MIGRATOR_URL=$(BJ_ROLE=billjack_migrator BJ_PASSWORD=$DB_MIGRATOR_PASSWORD node -e '
      const u = new URL("postgres://x@" + process.env.DB_HOST + ":5432/" + process.env.DB_NAME);
      u.username = process.env.BJ_ROLE;
      u.password = process.env.BJ_PASSWORD;
      process.stdout.write(u.href);
    ')
    export DATABASE_MIGRATOR_URL
    ;;
  *)
    echo "error: BILLJACK_DB_ROLE must be app or migrator" >&2
    exit 64
    ;;
esac

# The raw passwords are not needed any more; keep them out of the process environment.
unset DB_APP_PASSWORD DB_MIGRATOR_PASSWORD DB_POSTGRES_PASSWORD

exec "$@"
