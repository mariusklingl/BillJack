# shellcheck shell=sh
# Shared by the container entrypoints and scripts. Sourced, never executed. POSIX sh.
#
# bj_load_secret NAME
#   Resolves a secret for the variable NAME, in this order:
#     1. NAME itself, when it is set and not empty (".env" mode),
#     2. the file named by NAME_FILE (Docker-secrets mode, e.g. /run/secrets/auth_secret).
#   An empty value counts as "not set". The result is exported as NAME; when nothing is
#   found NAME is unset. Values are never printed.

bj_load_secret() {
  case "$1" in
    '' | *[!A-Z0-9_]*)
      echo "error: invalid secret name" >&2
      return 1
      ;;
  esac
  _bj_name=$1
  eval "_bj_value=\${${_bj_name}:-}"
  if [ -z "$_bj_value" ]; then
    eval "_bj_file=\${${_bj_name}_FILE:-}"
    if [ -n "$_bj_file" ]; then
      if [ ! -r "$_bj_file" ]; then
        echo "error: ${_bj_name}_FILE points to a file that cannot be read" >&2
        return 1
      fi
      # Command substitution drops the trailing newline of the file.
      _bj_value=$(cat "$_bj_file")
    fi
  fi
  if [ -n "$_bj_value" ]; then
    export "${_bj_name}=${_bj_value}"
  else
    unset "$_bj_name"
  fi
  unset _bj_name _bj_value _bj_file
}

# bj_require_secret NAME – like bj_load_secret, but fails with a clear message when missing.
bj_require_secret() {
  bj_load_secret "$1" || return 1
  eval "_bj_check=\${$1:-}"
  if [ -z "$_bj_check" ]; then
    echo "error: $1 is not set (set $1 in infra/.env or point $1_FILE to a secret file)" >&2
    unset _bj_check
    return 1
  fi
  unset _bj_check
}
