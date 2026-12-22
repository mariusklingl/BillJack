import type { InvoiceCheck } from '@billjack/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  draftInvoice,
  ID,
  json,
  readyCheck,
  renderInvoices,
} from './invoices-test-kit.tsx';

const EDIT = `/invoices/${ID.draft}/edit`;

const checkWith = (findings: InvoiceCheck['findings'], extra: Partial<InvoiceCheck> = {}) =>
  json({
    ...readyCheck,
    ready: !findings.some((finding) => finding.severity === 'blocker'),
    findings,
    ...extra,
  });

async function openDialog(network: ReturnType<typeof backend>) {
  const user = userEvent.setup();
  const view = await renderInvoices(EDIT, network, 5);
  await user.click(await screen.findByRole('button', { name: /Festschreiben/ }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Rechnung festschreiben' });
  return { user, dialog, ...view };
}

const finalizeCalls = (network: ReturnType<typeof backend>) =>
  network.calls.filter((call) => new URL(call.url).pathname.endsWith('/finalize'));

describe('FinalizeDialog (SCR-22)', () => {
  it('saves, checks, shows the number and finalizes with an Idempotency-Key', async () => {
    const network = backend({ invoices: [draftInvoice] });
    const { user, dialog, router } = await openDialog(network);
    expect(await within(dialog).findByText('RE-2045')).toBeInTheDocument();
    expect(within(dialog).getByText(/unveränderlich/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /^Festschreiben/ }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.draft}`);
    });
    const [call] = finalizeCalls(network);
    expect(call?.headers.get('Idempotency-Key')).toMatch(/\S{8,}/);
    expect(call?.body).toEqual({
      revision: draftInvoice.revision,
      acknowledge: { thresholdExceeded: false, dateBeforeLastReason: null },
    });
  });

  it('a blocker disables the button and leads to its field', async () => {
    const network = backend({
      invoices: [draftInvoice],
      check: () => checkWith([{ code: 'subject_missing', severity: 'blocker', path: 'subject' }]),
    });
    const { user, dialog } = await openDialog(network);
    expect(await within(dialog).findByText('Der Betreff fehlt.')).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: /^Festschreiben/ });
    expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await user.click(confirm);
    expect(finalizeCalls(network)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Zum Feld' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByLabelText(/^Betreff/)).toHaveFocus();
    });
  });

  it('R-KU-07: exceeding the limit needs the checkbox and is sent as acknowledgement', async () => {
    // 15.12.2026 over 40.000 € still open, nothing received in 2027, this invoice 70.000 €.
    const network = backend({
      invoices: [draftInvoice],
      check: () =>
        checkWith([{ code: 'threshold_exceeded', severity: 'confirm', path: null }], {
          threshold: {
            year: 2027,
            receivedCents: 0,
            openCents: 40_000_00,
            thisInvoiceCents: 70_000_00,
            totalCents: 110_000_00,
            limitCents: 100_000_00,
            level: 'exceeded',
          },
        }),
    });
    const { user, dialog, router } = await openDialog(network);
    expect(
      await within(dialog).findByText(
        /Vereinnahmt 2027: 0,00\s€ · offene Rechnungen: 40\.000,00\s€ · diese Rechnung: 70\.000,00\s€/,
      ),
    ).toBeInTheDocument();
    // R-KU-07 (B9): no claim that the sum is the turnover, the consequence is explained.
    expect(within(dialog).queryByText(/Gesamtumsatz 2027/)).toBeNull();
    expect(
      within(dialog).getByText(
        /kann die Umsatzgrenze .* überschritten werden, sobald die Rechnungen bezahlt sind/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/bereits umsatzsteuerpflichtig/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: /^Festschreiben/ });
    await user.click(confirm);
    expect(finalizeCalls(network)).toHaveLength(0);
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(confirm);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.draft}`);
    });
    expect(finalizeCalls(network)[0]?.body).toMatchObject({
      acknowledge: { thresholdExceeded: true },
    });
  });

  it('R-KU-04: a year before above 25.000 € needs its own checkbox', async () => {
    const network = backend({
      invoices: [draftInvoice],
      check: () =>
        checkWith([
          {
            code: 'prior_year_over_limit',
            severity: 'confirm',
            path: null,
            detail: { year: 2026, turnoverCents: 25_000_01 },
          },
        ]),
    });
    const { user, dialog, router } = await openDialog(network);
    expect(
      await within(dialog).findByText(
        /Dein Gesamtumsatz 2026 lag mit 25\.000,01\s€ über 25\.000 €/,
      ),
    ).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: /^Festschreiben/ });
    await user.click(confirm);
    expect(finalizeCalls(network)).toHaveLength(0);
    await user.click(within(dialog).getByRole('checkbox', { name: /Umsatz des Vorjahrs/ }));
    await user.click(confirm);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.draft}`);
    });
    expect(finalizeCalls(network)[0]?.body).toMatchObject({
      acknowledge: { thresholdExceeded: false, priorYearOverLimit: true },
    });
  });

  it('R-RE-08: a date before the last invoice needs a reason', async () => {
    const network = backend({
      invoices: [draftInvoice],
      check: () =>
        checkWith([
          {
            code: 'date_before_last_invoice',
            severity: 'confirm',
            path: 'invoiceDate',
            detail: { lastInvoiceDate: '2027-06-20', lastInvoiceNumber: 'RE-2044' },
          },
        ]),
    });
    const { user, dialog, router } = await openDialog(network);
    const reason = await within(dialog).findByLabelText(/Warum liegt das Datum/);
    const confirm = within(dialog).getByRole('button', { name: /^Festschreiben/ });
    await user.click(confirm);
    expect(finalizeCalls(network)).toHaveLength(0);
    expect(
      (await within(dialog).findAllByText('Schreibe kurz, warum das Datum so liegt.')).length,
    ).toBeGreaterThan(0);
    await user.type(reason, 'Leistung im Mai erbracht');
    await user.click(confirm);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.draft}`);
    });
    expect(finalizeCalls(network)[0]?.body).toMatchObject({
      acknowledge: { dateBeforeLastReason: 'Leistung im Mai erbracht' },
    });
  });

  it('says clearly that nothing was assigned when the PDF fails', async () => {
    const network = backend({
      invoices: [draftInvoice],
      finalize: () => apiFailure(502, 'INVOICE_PDF_FAILED'),
    });
    const { user, dialog } = await openDialog(network);
    await within(dialog).findByText('RE-2045');
    await user.click(within(dialog).getByRole('button', { name: /^Festschreiben/ }));
    expect(
      await within(dialog).findByText(/Das PDF konnte nicht erstellt werden/),
    ).toBeInTheDocument();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('shows the findings of a refused finalize (422) in the dialog', async () => {
    const network = backend({
      invoices: [draftInvoice],
      finalize: () =>
        apiFailure(422, 'INVOICE_INCOMPLETE', {
          findings: [{ code: 'items_missing', severity: 'blocker', path: 'items' }],
        }),
    });
    const { user, dialog } = await openDialog(network);
    await within(dialog).findByText('RE-2045');
    await user.click(within(dialog).getByRole('button', { name: /^Festschreiben/ }));
    expect(
      await within(dialog).findByText('Die Rechnung braucht mindestens eine Position.'),
    ).toBeInTheDocument();
  });

  it('shows a failed check with a retry', async () => {
    let fail = true;
    const network = backend({
      invoices: [draftInvoice],
      check: () => (fail ? apiFailure(500, 'INTERNAL') : json(readyCheck)),
    });
    const { user, dialog } = await openDialog(network);
    expect(await within(dialog).findByText('Die Prüfung ist nicht gelungen')).toBeInTheDocument();
    fail = false;
    await user.click(within(dialog).getByRole('button', { name: 'Erneut versuchen' }));
    expect(await within(dialog).findByText('RE-2045')).toBeInTheDocument();
  });
});
