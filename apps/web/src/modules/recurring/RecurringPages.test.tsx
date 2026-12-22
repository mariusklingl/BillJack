import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiFailure,
  backend,
  callsTo,
  ID,
  renderRecurring,
  template,
  type RecordedCall,
} from './recurring-test-kit.tsx';
import { inputOf, newForm } from './editor-state.ts';

describe('RecurringListPage (REC-01)', () => {
  it('lists the templates with rhythm, next date, stage and the monthly value', async () => {
    await renderRecurring('/recurring');
    const table = await screen.findByRole('table', { name: 'Abos' });
    expect(within(table).getByText('Tischlerei Holzwerk GmbH')).toBeInTheDocument();
    expect(within(table).getByText('Hosting Plan M')).toBeInTheDocument();
    expect(within(table).getByText('monatlich')).toBeInTheDocument();
    expect(within(table).getByText('31.03.2027')).toBeInTheDocument();
    expect(within(table).getByText('1 Hinweis')).toBeInTheDocument();
    expect(await screen.findByText('Pro Monat')).toBeInTheDocument();
    // R-KU-08: no tax word.
    expect(document.body.textContent).not.toMatch(/Umsatzsteuer|MwSt|netto/i);
  });

  it('asks the server for the tab', async () => {
    const user = userEvent.setup();
    const { network } = await renderRecurring('/recurring');
    await screen.findByRole('table', { name: 'Abos' });
    await user.click(screen.getByRole('tab', { name: /Pausiert/ }));
    await waitFor(() => {
      expect(
        callsTo(network, 'GET', /^\/api\/v1\/recurring$/).some(
          (call) => new URL(call.url).searchParams.get('tab') === 'paused',
        ),
      ).toBe(true);
    });
  });

  it('read-only: no "Neues Abo"', async () => {
    await renderRecurring('/recurring', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Abos' });
    expect(screen.queryByRole('link', { name: 'Neues Abo' })).not.toBeInTheDocument();
  });
});

describe('RecurringDetailPage (REC-04, REC-07)', () => {
  it('shows schedule, stage, the next dates and every run with its invoice', async () => {
    await renderRecurring(`/recurring/${ID.template}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Hosting Plan M' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText('monatlich, ab 31.01.2027').length).toBeGreaterThan(0);
    const dates = screen.getByRole('list', { name: 'Die nächsten Termine' });
    expect(within(dates).getByText('Leistung 01.03.2027 – 31.03.2027')).toBeInTheDocument();
    const history = await screen.findByRole('table', { name: 'Termine dieses Abos' });
    expect(within(history).getByRole('link', { name: 'RE-2044' })).toHaveAttribute(
      'href',
      `/invoices/${ID.invoice}`,
    );
    expect(within(history).getByRole('link', { name: 'Entwurf' })).toHaveAttribute(
      'href',
      `/invoices/${ID.draft}/edit`,
    );
    // R-ABO-04: why it stayed a draft; R-ABO-06: made up later.
    expect(
      within(history).getByText('Entwurf · Nicht verschickt: Postfach oder Rechnungs-E-Mail fehlt'),
    ).toBeInTheDocument();
    expect(within(history).getByText('nachgeholt')).toBeInTheDocument();
    expect(within(history).getByText('Verschickt')).toBeInTheDocument();
  });

  it('a notice is marked as seen', async () => {
    const user = userEvent.setup();
    const { network } = await renderRecurring(`/recurring/${ID.template}`);
    const history = await screen.findByRole('table', { name: 'Termine dieses Abos' });
    await user.click(within(history).getByRole('button', { name: 'Gesehen' }));
    await waitFor(() => {
      expect(
        callsTo(network, 'POST', new RegExp(`/recurring/runs/${ID.runBlocked}/acknowledge$`)),
      ).toHaveLength(1);
    });
  });

  it('"Jetzt erzeugen" creates a draft and opens it', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderRecurring(`/recurring/${ID.template}`);
    await user.click(await screen.findByRole('button', { name: 'Jetzt erzeugen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.invoice}/edit`);
    });
    expect(callsTo(network, 'POST', /\/recurring\/[^/]+\/generate$/)).toHaveLength(1);
  });

  it('ending asks first', async () => {
    const user = userEvent.setup();
    const { network } = await renderRecurring(`/recurring/${ID.template}`);
    await user.click(await screen.findByRole('button', { name: 'Weitere Aktionen' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Beenden' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/nicht wieder aufnehmen/)).toBeInTheDocument();
    expect(callsTo(network, 'POST', /\/end$/)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Beenden' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /\/end$/)).toHaveLength(1);
    });
  });

  it('read-only: no actions', async () => {
    await renderRecurring(`/recurring/${ID.template}`, backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Termine dieses Abos' });
    expect(screen.queryByRole('button', { name: 'Jetzt erzeugen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gesehen' })).not.toBeInTheDocument();
  });

  it('a template of another workspace: not found', async () => {
    await renderRecurring('/recurring/01939c4e-0000-7000-8000-00000000ffff');
    expect(await screen.findByText('Abo nicht gefunden')).toBeInTheDocument();
  });
});

describe('RecurringEditorPage (REC-02, REC-03)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-15T10:00:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('R-ABO-01: the preview shows the month ends from the 31st on', async () => {
    // Nothing billed yet: the schedule starts with its first date.
    await renderRecurring(
      `/recurring/${ID.template}/edit`,
      backend({ templates: [{ ...template, lastPeriodStart: null, billedUntil: null }] }),
    );
    const dates = await screen.findByRole('list', { name: 'Die nächsten Termine' });
    const items = within(dates).getAllByRole('listitem');
    expect(items.map((item) => item.firstChild?.textContent)).toEqual([
      '31.01.2027',
      '28.02.2027',
      '31.03.2027',
      '30.04.2027',
      '31.05.2027',
      '30.06.2027',
    ]);
  });

  it('R-ABO-05: the preview never shows a period billed already', async () => {
    // March was billed on 15.03. ("calendar_month"); the rule is now "previous_month": 15.04.
    // would bill March again, so the first date shown is 15.05. with April.
    vi.setSystemTime(new Date('2027-03-16T10:00:00'));
    await renderRecurring(
      `/recurring/${ID.template}/edit`,
      backend({
        templates: [
          {
            ...template,
            schedule: {
              ...template.schedule,
              startDate: '2027-03-15',
              servicePeriodRule: 'previous_month',
            },
            lastPeriodStart: '2027-03-15',
            billedUntil: '2027-03-31',
          },
        ],
      }),
    );
    const dates = await screen.findByRole('list', { name: 'Die nächsten Termine' });
    const [first] = within(dates).getAllByRole('listitem');
    expect(first?.firstChild?.textContent).toBe('15.05.2027');
    expect(within(dates).getByText('Leistung 01.04.2027 – 30.04.2027')).toBeInTheDocument();
    expect(within(dates).queryByText('Leistung 01.03.2027 – 31.03.2027')).toBeNull();
  });

  it('saves the whole template with its revision', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderRecurring(`/recurring/${ID.template}/edit`);
    await screen.findByRole('list', { name: 'Die nächsten Termine' });
    await user.click(screen.getByRole('radio', { name: /Nur erinnern/ }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/recurring/${ID.template}`);
    });
    const [put] = callsTo(network, 'PUT', /\/recurring\/[^/]+$/);
    expect(put?.body).toMatchObject({
      revision: 3,
      contactId: ID.contact,
      automation: 'remind',
      schedule: template.schedule,
      content: {
        subject: 'Hosting Plan M',
        items: [{ name: 'Hosting Plan M', unitPriceCents: 5999 }],
      },
      mail: null,
    });
    // No dates of an invoice in a template (R-ABO-06).
    expect(put?.body).not.toHaveProperty('content.invoiceDate');
  });

  it('a stale revision: the banner offers to reload', async () => {
    const user = userEvent.setup();
    const network = backend({
      save: () => apiFailure(409, 'RECURRING_TEMPLATE_STALE'),
    });
    await renderRecurring(`/recurring/${ID.template}/edit`, network);
    await screen.findByRole('list', { name: 'Die nächsten Termine' });
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText(
        'Jemand hat das Abo inzwischen geändert. Lade es neu, bevor du speicherst.',
      ),
    ).toBeInTheDocument();
  });

  it('a refused contact shows at the customer', async () => {
    const user = userEvent.setup();
    const network = backend({
      save: (_call: RecordedCall) =>
        apiFailure(400, 'VALIDATION_FAILED', {
          issues: [{ path: 'contactId', message: 'Unknown in this workspace' }],
        }),
    });
    await renderRecurring(`/recurring/${ID.template}/edit`, network);
    await screen.findByRole('list', { name: 'Die nächsten Termine' });
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Unknown in this workspace')).toBeInTheDocument();
  });

  it('a new template without a customer is not sent', async () => {
    const user = userEvent.setup();
    const { network } = await renderRecurring('/recurring/new');
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Wähle einen Kunden.')).toBeInTheDocument();
    expect(callsTo(network, 'POST', /^\/api\/v1\/recurring$/)).toHaveLength(0);
  });
});

describe('the form (R-ABO-02)', () => {
  it('calendar months only with months and years', () => {
    const form = { ...newForm('2027-01-15'), intervalUnit: 'week' as const };
    expect(inputOf(form).errors['schedule.servicePeriodRule']).toBe(
      'Kalendermonat und Vormonat gibt es nur bei Monaten und Jahren.',
    );
  });

  it('an interval must be a whole number from 1 to 366', () => {
    for (const text of ['0', '367', '1,5', '']) {
      expect(inputOf({ ...newForm('2027-01-15'), intervalCount: text }).errors).toHaveProperty([
        'schedule.intervalCount',
      ]);
    }
  });
});
