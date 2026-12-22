// corrections on the page of an invoice: cancel (COR-01), start a correction (COR-02) and the
// links to the corrections of the invoice (R-KOR-07). Answers of the server as
// `credit-notes.integration.test.ts` gets them.
import type { Invoice } from '@billjack/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  finalizedInvoice,
  ID,
  json,
  renderInvoices,
  type RecordedCall,
} from './invoices-test-kit.tsx';

const STORNO_ID = '01939c4e-0000-7000-8000-000000000c02';

const storno: Invoice = {
  ...finalizedInvoice,
  id: STORNO_ID,
  kind: 'correction',
  status: 'paid',
  number: 'RK-1001',
  grossCents: -3999,
  netCents: -3999,
  subtotalCents: -3999,
  openCents: 0,
  dueDate: null,
  paymentTermDays: null,
  items: finalizedInvoice.items.map((item) => ({
    ...item,
    quantityMilli: -item.quantityMilli,
    netCents: -item.netCents,
    grossCents: -item.grossCents,
  })),
  correction: {
    invoiceId: ID.open,
    invoiceNumber: 'RE-2044',
    invoiceDate: finalizedInvoice.invoiceDate ?? '2027-06-01',
    kind: 'cancellation',
    reason: 'Rechnung doppelt gestellt',
  },
};

const listItem = {
  id: STORNO_ID,
  correctionKind: 'cancellation',
  status: 'paid',
  number: 'RK-1001',
  invoiceId: ID.open,
  invoiceNumber: 'RE-2044',
  contactId: ID.sonnenkorn,
  recipientName: 'Bäckerei Sonnenkorn',
  subject: null,
  invoiceDate: storno.invoiceDate,
  grossCents: -3999,
  refundDueCents: 0,
  finalizedAt: storno.finalizedAt,
  updatedAt: storno.updatedAt,
};

const posts = (calls: readonly RecordedCall[], path: string) =>
  calls.filter((call) => call.method === 'POST' && new URL(call.url).pathname === path);

describe('cancelling and correcting on the invoice page (SCR-23, SCR-25)', () => {
  it('COR-01: cancels with a required reason and shows the effect first', async () => {
    const user = userEvent.setup();
    const network = backend({
      other: (call, path) => {
        if (path === '/api/v1/corrections' && call.method === 'GET') return json({ items: [] });
        if (path === '/api/v1/corrections/cancel') return json(storno, 201);
        return apiFailure(500, 'INTERNAL');
      },
    });
    await renderInvoices(`/invoices/${ID.open}`, network);
    await user.click(await screen.findByRole('button', { name: 'Stornieren' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Rechnung RE-2044 stornieren?' });
    // Open 39,99 € – nothing paid, nothing owed back.
    expect(within(dialog).getByText(/sinkt von 39,99\s€ auf 0,00\s€/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Erstattung fällig/)).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Stornorechnung erstellen' }));
    expect(await within(dialog).findByText('Gib einen Grund an.')).toBeInTheDocument();
    expect(posts(network.calls, '/api/v1/corrections/cancel')).toHaveLength(0);

    await user.type(within(dialog).getByRole('textbox'), 'Rechnung doppelt gestellt');
    await user.click(within(dialog).getByRole('button', { name: 'Stornorechnung erstellen' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    const [call] = posts(network.calls, '/api/v1/corrections/cancel');
    expect(call?.body).toEqual({ invoiceId: ID.open, reason: 'Rechnung doppelt gestellt' });
    expect(call?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('R-KOR-01: an invoice taken over without a contact asks whom the cancellation goes to', async () => {
    const user = userEvent.setup();
    const takenOver = { ...finalizedInvoice, contactId: null };
    const network = backend({
      invoices: [takenOver],
      other: (call, path) => {
        if (path === '/api/v1/corrections' && call.method === 'GET') return json({ items: [] });
        if (path === '/api/v1/corrections/cancel') return json(storno, 201);
        return apiFailure(500, 'INTERNAL');
      },
    });
    await renderInvoices(`/invoices/${ID.open}`, network);
    await user.click(await screen.findByRole('button', { name: 'Stornieren' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'Doppelt erfasst');
    await user.click(within(dialog).getByRole('button', { name: 'Stornorechnung erstellen' }));
    expect(
      await within(dialog).findByText('Wähle den Kontakt, an den die Stornorechnung geht.'),
    ).toBeInTheDocument();
    expect(posts(network.calls, '/api/v1/corrections/cancel')).toHaveLength(0);

    await user.click(within(dialog).getByRole('combobox', { name: 'Stornorechnung an' }));
    await user.click(await screen.findByRole('option', { name: /Praxis Dr\. Albers/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Stornorechnung erstellen' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    const [call] = posts(network.calls, '/api/v1/corrections/cancel');
    expect(call?.body).toEqual({
      invoiceId: ID.open,
      reason: 'Doppelt erfasst',
      contactId: ID.albers,
    });
  });

  it('R-KOR-05: a paid invoice names the refund that becomes due', async () => {
    const user = userEvent.setup();
    const paid = { ...finalizedInvoice, status: 'paid' as const, openCents: 0 };
    await renderInvoices(`/invoices/${ID.open}`, backend({ invoices: [paid] }));
    await user.click(await screen.findByRole('button', { name: 'Stornieren' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Erstattung fällig: 39,99\s€/)).toBeInTheDocument();
  });

  it('R-KOR-07: a refused cancellation says why', async () => {
    const user = userEvent.setup();
    await renderInvoices(
      `/invoices/${ID.open}`,
      backend({
        other: (call, path) => {
          if (path === '/api/v1/corrections' && call.method === 'GET') return json({ items: [] });
          return apiFailure(409, 'INVOICE_ALREADY_CORRECTED');
        },
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Stornieren' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.type(within(dialog).getByRole('textbox'), 'Falsch');
    await user.click(within(dialog).getByRole('button', { name: 'Stornorechnung erstellen' }));
    expect(await within(dialog).findByText(/Korrigiere den Rest/)).toBeInTheDocument();
  });

  it('COR-02: "Korrigieren" creates a correction draft and opens it', async () => {
    const user = userEvent.setup();
    const network = backend({
      other: (call, path) => {
        if (path === '/api/v1/corrections' && call.method === 'GET') return json({ items: [] });
        if (path === '/api/v1/corrections' && call.method === 'POST') {
          return json({ ...storno, status: 'draft', number: null, finalizedAt: null }, 201);
        }
        return apiFailure(500, 'INTERNAL');
      },
    });
    const { router } = await renderInvoices(`/invoices/${ID.open}`, network);
    await user.click(await screen.findByRole('button', { name: 'Korrigieren' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/corrections/${STORNO_ID}`);
    });
    expect(posts(network.calls, '/api/v1/corrections')[0]?.body).toEqual({ invoiceId: ID.open });
  });

  it('R-KOR-07: a cancelled invoice says so, links its cancellation and offers no second one', async () => {
    const cancelled = { ...finalizedInvoice, status: 'cancelled' as const, openCents: 0 };
    await renderInvoices(
      `/invoices/${ID.open}`,
      backend({
        invoices: [cancelled],
        other: (call, path) =>
          path === '/api/v1/corrections' && call.method === 'GET'
            ? json({ items: [listItem] })
            : apiFailure(500, 'INTERNAL'),
      }),
    );
    expect(await screen.findByText(/Diese Rechnung ist storniert/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'RK-1001' })).toHaveAttribute(
      'href',
      `/corrections/${STORNO_ID}`,
    );
    expect(screen.queryByRole('button', { name: 'Stornieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Korrigieren' })).toBeNull();
  });

  it('role readonly: no cancelling, no correcting', async () => {
    await renderInvoices(`/invoices/${ID.open}`, backend({ role: 'readonly' }));
    await screen.findByRole('heading', { level: 1, name: 'RE-2044' });
    expect(screen.queryByRole('button', { name: 'Stornieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Korrigieren' })).toBeNull();
  });

  it('a correction opened as an invoice goes to its own page', async () => {
    const { router } = await renderInvoices(
      `/invoices/${STORNO_ID}`,
      backend({ invoices: [finalizedInvoice, storno] }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/corrections/${STORNO_ID}`);
    });
  });
});
