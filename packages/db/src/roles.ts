/**
 * Database roles (docs/security.md §7):
 * - `migrator` owns the schema and runs migrations (DDL).
 * - `app` is what API and worker connect as: data access only, no DDL, subject to
 *   row-level security because it does not own the tables.
 *
 * The roles are created once per database by `infra/postgres/init/10-roles.sh`.
 */
export const DB_ROLES = {
  migrator: 'billjack_migrator',
  app: 'billjack_app',
} as const;
