// `pnpm db:migrate` – applies pending migrations as the migrator role.
import { runMigrations } from '../migrate.ts';
import { requireEnv } from './env.ts';

await runMigrations(requireEnv('DATABASE_MIGRATOR_URL'));
console.info('Migrations applied.');
