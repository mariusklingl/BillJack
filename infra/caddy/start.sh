#!/bin/sh
# Starts Caddy. Writes the optional ACME contact address into a snippet the Caddyfile imports
# (an empty value would make the `email` option invalid), then hands over to Caddy.
# Usage: start.sh <tls|proxy>
set -eu

mode=${1:-tls}
case "$mode" in
  tls | proxy) ;;
  *)
    echo "error: BILLJACK_CADDY_MODE must be tls or proxy" >&2
    exit 64
    ;;
esac

: >/tmp/acme.caddy
if [ -n "${BILLJACK_ACME_EMAIL:-}" ]; then
  case "$BILLJACK_ACME_EMAIL" in
    *[!A-Za-z0-9._%+@-]*)
      echo "error: BILLJACK_ACME_EMAIL contains unexpected characters" >&2
      exit 64
      ;;
    *) printf 'email %s\n' "$BILLJACK_ACME_EMAIL" >/tmp/acme.caddy ;;
  esac
fi

exec caddy run --config "/etc/caddy/$mode.Caddyfile" --adapter caddyfile
