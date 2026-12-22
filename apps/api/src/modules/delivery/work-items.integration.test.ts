// What delivery puts on the worklist "Zu erledigen" (PLT-05): mails that gave up and were not sent
// again. Rows are written straight into the tables (no mail server needed – the reading is what
// is tested); the database checks of the mail tables still apply. Invented data only.
import { workItemSchema } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestbed, type Testbed, type TestWorkspace } from '../../kernel/testing/testbed.ts';
import { listFailedMessages } from './public.ts';
import { failedMailItems } from './work-items.ts';

let bed: Testbed;
let accountId: string;

beforeAll(async () => {
  bed = await startTestbed();
  accountId = uuidv7();
  await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
    await ctx.db.insert(schema.mailAccounts).values({
      id: accountId,
      workspaceId: ctx.workspaceId,
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      smtpHost: 'smtp.billjack.example',
      smtpPort: 587,
      smtpSecurity: 'starttls',
      smtpUsername: 'hallo@billjack.example',
      smtpSecretEnc: 'sealed',
      smtpKeyVersion: 1,
    });
  });
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const SHA = 'b'.repeat(64);

async function message(
  status: 'failed' | 'sent' | 'queued',
  options: { invoiceId?: string; resendOfId?: string; failedAt?: string } = {},
): Promise<{ id: string; invoiceId: string }> {
  const id = uuidv7();
  const invoiceId = options.invoiceId ?? uuidv7();
  await bed.inWorkspace(bed.workspaces.a, async (ctx) => {
    const fileId = uuidv7();
    await ctx.db.insert(schema.files).values({
      id: fileId,
      workspaceId: ctx.workspaceId,
      sha256: SHA,
      sizeBytes: 1200,
      mime: 'application/pdf',
      storageKey: `test/${fileId}`,
      originalName: 'rechnung.pdf',
    });
    await ctx.db.insert(schema.mailMessages).values({
      id,
      workspaceId: ctx.workspaceId,
      accountId,
      entityType: 'invoice',
      entityId: invoiceId,
      resendOfId: options.resendOfId ?? null,
      status: 'queued',
      fromName: 'Nordlicht Webstudio',
      fromEmail: 'hallo@billjack.example',
      toAddresses: ['buchhaltung@holzwerk.example'],
      subject: 'Rechnung',
      bodyText: 'Guten Tag',
      attachmentFileId: fileId,
      attachmentName: 'rechnung.pdf',
      attachmentSizeBytes: 1200,
      attachmentSha256: SHA,
      messageIdHeader: `<${id}@billjack.example>`,
      attempts: 0,
    });
    // A message starts queued and untried; the delivery columns change while it is queued.
    if (status === 'failed') {
      await ctx.db
        .update(schema.mailMessages)
        .set({
          status: 'failed',
          attempts: 6,
          failedAt: new Date(options.failedAt ?? '2027-03-04T08:00:00.000Z'),
          lastFailureKind: 'recipient_rejected',
        })
        .where(eq(schema.mailMessages.id, id));
    }
    if (status === 'sent') {
      await ctx.db
        .update(schema.mailMessages)
        .set({
          status: 'sent',
          attempts: 1,
          sentAt: new Date('2027-03-05T08:00:00.000Z'),
          archiveState: 'skipped',
          retainUntil: '2033-12-31',
        })
        .where(eq(schema.mailMessages.id, id));
    }
  });
  return { id, invoiceId };
}

const loadIn = (workspace: TestWorkspace) =>
  bed.inWorkspace(workspace, (ctx) => failedMailItems.load(ctx));

describe('delivery.failed', () => {
  it('has no entry while every mail is sent or still on its way', async () => {
    await message('sent');
    await message('queued');
    expect(await loadIn(bed.workspaces.a)).toEqual([]);
  });

  it('PLT-05: a mail that gave up is an urgent entry that leads to the invoice – no address, no text', async () => {
    const failed = await message('failed');
    const items = await loadIn(bed.workspaces.a);
    expect(items).toHaveLength(1);
    expect(workItemSchema.parse(items[0])).toMatchObject({
      key: `delivery.failed:${failed.id}`,
      kind: 'mail_failed',
      severity: 'urgent',
      title: 'Eine Rechnung konnte nicht per E-Mail zugestellt werden',
      href: `/invoices/${failed.invoiceId}`,
      dueDate: '2027-03-04',
    });
    expect(JSON.stringify(items)).not.toContain('holzwerk');
  });

  it('PLT-05: the entry goes away once the mail was sent again', async () => {
    const failed = await message('failed', { failedAt: '2027-03-03T08:00:00.000Z' });
    expect(await loadIn(bed.workspaces.a)).toHaveLength(2);
    await message('queued', { invoiceId: failed.invoiceId, resendOfId: failed.id });
    const keys = (await loadIn(bed.workspaces.a)).map((item) => item.key);
    expect(keys).not.toContain(`delivery.failed:${failed.id}`);
    expect(keys).toHaveLength(1);
  });

  it('lists the newest failure first and keeps the workspaces apart', async () => {
    const ids = (await bed.inWorkspace(bed.workspaces.a, (ctx) => listFailedMessages(ctx))).map(
      (entry) => entry.failedAt,
    );
    expect(ids).toEqual([...ids].sort().reverse());
    expect(await loadIn(bed.workspaces.b)).toEqual([]);
  });
});
