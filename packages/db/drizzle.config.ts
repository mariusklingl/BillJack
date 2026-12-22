import { defineConfig } from 'drizzle-kit';

// Migrations are generated in one place and reviewed as SQL (docs/conventions.md, Database).
// `generate` works offline; commands that talk to the database use the migrator role.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  dbCredentials: {
    url: process.env['DATABASE_MIGRATOR_URL'] ?? '',
  },
  strict: true,
  verbose: true,
});
