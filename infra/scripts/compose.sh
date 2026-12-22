# shellcheck shell=sh
# Sourced by the other scripts in this folder: finds the compose command and defines
# compose().
#   BILLJACK_COMPOSE   full command, for example
#                      "docker compose -f infra/compose.production.yml -f infra/compose.behind-proxy.yml"
# Default: when COMPOSE_FILE is set, plain `docker compose` (it reads COMPOSE_FILE); otherwise
# the production file, plus the Docker-secrets file when infra/secrets/ exists.

infra_dir=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)

if [ -z "${BILLJACK_COMPOSE:-}" ] && [ -n "${COMPOSE_FILE:-}" ]; then
  BILLJACK_COMPOSE="docker compose"
fi
if [ -z "${BILLJACK_COMPOSE:-}" ]; then
  BILLJACK_COMPOSE="docker compose -f $infra_dir/compose.production.yml"
  if [ -d "$infra_dir/secrets" ]; then
    BILLJACK_COMPOSE="$BILLJACK_COMPOSE -f $infra_dir/compose.docker-secrets.yml"
  fi
fi

compose() {
  # The command is deliberately split into words (it carries -f options).
  # shellcheck disable=SC2086
  $BILLJACK_COMPOSE "$@"
}
