// What recurring invoices put on the worklist "Zu erledigen" (PLT-05) and the upcoming dates of
// the overview (DSH-07). Real PostgreSQL, invented data; the clock is set per test.
import { workItemSchema } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listUpcoming } from './public.ts';
import { runDueDates } from './runner.ts';
import {
  createContact,
  createTemplate,
  setUpCompany,
  startRecurringBed,
  templateInput,
  type RecurringBed,
} from './testing.ts';
import { recurringAttentionItems } from './work-items.ts';

let t: RecurringBed;
let contact: string;

beforeAll(async () => {
  t = await startRecurringBed();
  await setUpCompany(t, t.bed.workspaces.a);
  contact = await createContact(t, t.bed.workspaces.a);
  t.setDay('2027-03-05');
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('recurring.attention', () => {
  it('has no entry while nothing needs a person', async () => {
    expect(await t.inA((ctx) => recurringAttentionItems.load(ctx))).toEqual([]);
  });

  it('PLT-05: a run that waits for a person becomes a warning that leads to the template', async () => {
    const template = await createTemplate(
      t,
      templateInput(contact, {
        automation: 'remind',
        schedule: { ...templateInput(contact).schedule, startDate: '2027-03-05' },
      }),
    );
    await t.inA((ctx) => runDueDates(ctx, t.deps, template.id));
    const items = await t.inA((ctx) => recurringAttentionItems.load(ctx));
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(workItemSchema.parse(item)).toMatchObject({
      kind: 'recurring_run_due',
      severity: 'warning',
      title: 'Eine Abo-Rechnung wartet darauf, erstellt zu werden',
      detail: 'Zeitraum ab 05.03.2027',
      dueDate: '2027-03-05',
    });
    expect(item?.key.startsWith('recurring.attention:run_due:')).toBe(true);
    expect(item?.href).toBe(`/recurring/${template.id}`);
  });
});

describe('listUpcoming (public.ts)', () => {
  it('DSH-07: lists active templates by next date within the window, earliest first', async () => {
    const soon = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-03-20' },
      }),
    );
    const later = await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-04-04' },
      }),
    );
    // Beyond 30 days from 2027-03-05 (= 2027-04-04 is the last day inside).
    await createTemplate(
      t,
      templateInput(contact, {
        schedule: { ...templateInput(contact).schedule, startDate: '2027-04-05' },
      }),
    );
    const upcoming = await t.inA((ctx) => listUpcoming(ctx, { days: 30 }));
    const own = upcoming.filter((run) => [soon.id, later.id].includes(run.templateId));
    expect(own.map((run) => [run.templateId, run.nextRunDate])).toEqual([
      [soon.id, '2027-03-20'],
      [later.id, '2027-04-04'],
    ]);
    expect(upcoming.every((run) => run.nextRunDate <= '2027-04-04')).toBe(true);
    expect(own[0]).toMatchObject({ recipientName: 'Alter Name aus dem Editor' });
    expect(own[0]?.grossCents).toBeGreaterThan(0);
  });

  it('keeps the workspaces apart', async () => {
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) => listUpcoming(ctx, { days: 30 })),
    ).toEqual([]);
  });
});
