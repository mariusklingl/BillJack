// `pnpm db:seed` – loads the invented sample workspace "Nordlicht Webstudio" into the
// development database. Runs as the app role (data only, no DDL).
//
// Identities first (users, membership, an open invitation; sign-in in `.env.example`). Business
// tables follow: each module package (settings 1.1, contacts 1.2, catalog 1.3, …) adds its seeder
// to `seeders` once its tables exist.
import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import {
  DEV_PASSWORD_HASH,
  nordlichtWebstudio,
  type SampleWorkspace,
} from '../../fixtures/index.ts';
import { createDatabase, type Database } from '../client.ts';
import { uuidv7 } from '../id.ts';
import * as schema from '../schema/index.ts';
import { requireEnv } from './env.ts';

interface Seeder {
  name: string;
  run: (db: Database, sample: SampleWorkspace) => Promise<void>;
}

const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const initialsOf = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');

/** Users with the development password, their memberships and the open invitations. */
const identities: Seeder = {
  name: 'identities',
  run: async (db, sample) => {
    const existing = await db
      .select({ id: schema.workspaces.id })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.name, sample.workspace.name))
      .limit(1);
    if (existing.length > 0) {
      console.info(`Workspace "${sample.workspace.name}" exists already; identities skipped.`);
      return;
    }
    await db.transaction(async (tx) => {
      const now = new Date();
      const workspaceId = uuidv7();
      await tx.insert(schema.workspaces).values({ id: workspaceId, name: sample.workspace.name });
      const userIds = new Map<string, string>();
      for (const member of sample.members) {
        const [found] = await tx
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(sql`lower(${schema.users.email}) = ${member.email}`)
          .limit(1);
        let userId = found?.id;
        if (!userId) {
          userId = uuidv7();
          await tx.insert(schema.users).values({
            id: userId,
            name: member.name,
            email: member.email,
            initials: initialsOf(member.name),
            isInstanceAdmin: member.isInstanceAdmin,
          });
          await tx.insert(schema.accounts).values({
            userId,
            accountId: userId,
            providerId: 'credential',
            password: DEV_PASSWORD_HASH,
          });
        }
        userIds.set(member.email, userId);
        await tx.insert(schema.workspaceMembers).values({ workspaceId, userId, role: member.role });
      }
      const invitedBy = userIds.get(sample.members[0]?.email ?? '');
      if (!invitedBy) throw new Error('The sample workspace needs an owner first');
      for (const invitation of sample.invitations) {
        await tx.insert(schema.workspaceInvitations).values({
          workspaceId,
          email: invitation.email,
          role: invitation.role,
          tokenHash: createHash('sha256').update(invitation.token, 'utf8').digest('hex'),
          invitedBy,
          expiresAt: new Date(now.getTime() + INVITATION_TTL_MS),
        });
      }
    });
  },
};

const seeders: Seeder[] = [identities];

if (process.env['NODE_ENV'] === 'production') {
  // The sample accounts share a public password: never in production.
  console.error('db:seed refuses to run with NODE_ENV=production.');
  process.exit(1);
}

const handle = createDatabase(requireEnv('DATABASE_URL'));
try {
  await handle.pool.query('select 1');
  for (const seeder of seeders) {
    await seeder.run(handle.db, nordlichtWebstudio);
    console.info(`Seeded ${seeder.name}.`);
  }
} finally {
  await handle.close();
}
