import { documentSnapshotOfInvoice } from '@billjack/domain';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  draftInvoice,
  finalizedInvoice,
  ID,
  overdueInvoice,
  renderInvoices,
} from './invoices-test-kit.tsx';

describe('InvoiceDetailPage (SCR-23)', () => {
  it('R-RE-04: shows the sheet from the stored values, not recalculated', async () => {
    // The stored total differs from what the items would give: the sheet must follow the stored one.
    const stored = { ...finalizedInvoice, grossCents: 4242, netCents: 4242, subtotalCents: 4242 };
    expect(documentSnapshotOfInvoice(stored)?.grossCents).toBe(4242);
    await renderInvoices(`/invoices/${ID.open}`, backend({ invoices: [stored] }));
    const sheet = await screen.findByRole('article');
    expect(within(sheet).getByText('Rechnung RE-2044')).toBeInTheDocument();
    expect(within(sheet).getAllByText(/42,42/).length).toBeGreaterThan(0);
    expect(within(sheet).getByText(/Gemäß § 19 UStG/)).toBeInTheDocument();
  });

  it('shows the facts, the lock and the stored file', async () => {
    await renderInvoices(`/invoices/${ID.open}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'RE-2044' })).toBeInTheDocument();
    expect(screen.getByText('Festgeschrieben')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bäckerei Sonnenkorn' })).toHaveAttribute(
      'href',
      `/contacts/${ID.sonnenkorn}`,
    );
    // Once above the sheet (the viewer names what it shows) and once among the facts.
    expect(screen.getAllByText('RE-2044.pdf')).toHaveLength(2);
    expect(screen.getByText(/82 KB/)).toBeInTheDocument();
  });

  it('R-RE-06: an overdue invoice says since how many days', async () => {
    await renderInvoices(`/invoices/${ID.overdue}`, backend({ invoices: [overdueInvoice] }));
    expect(await screen.findByText('seit 12 Tagen überfällig')).toBeInTheDocument();
    expect(screen.getByText('Überfällig')).toBeInTheDocument();
  });

  it('has no dead buttons: only what exists so far', async () => {
    await renderInvoices(`/invoices/${ID.open}`);
    await screen.findByRole('heading', { level: 1, name: 'RE-2044' });
    expect(screen.getByRole('link', { name: 'PDF herunterladen' })).toHaveAttribute(
      'href',
      expect.stringContaining('/pdf?download=1'),
    );
    expect(screen.getByRole('link', { name: 'PDF öffnen' })).toHaveAttribute(
      'href',
      expect.stringContaining('/pdf'),
    );
    // Cancelling and correcting exist since corrections (tests below).
    expect(screen.getByRole('button', { name: 'Stornieren' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Korrigieren' })).toBeInTheDocument();
    // Sending exists since sending documents: the dialog of the delivery module, and its log.
    expect(screen.getByRole('button', { name: 'Senden' })).toBeInTheDocument();
    expect(await screen.findByText('Versand')).toBeInTheDocument();
    for (const dead of [/Zahlung/, /Abo/]) {
      expect(screen.queryByRole('button', { name: dead })).toBeNull();
    }
  });

  it('role readonly: reading and the PDF stay, duplicating goes', async () => {
    await renderInvoices(`/invoices/${ID.open}`, backend({ role: 'readonly' }));
    await screen.findByRole('heading', { level: 1, name: 'RE-2044' });
    expect(screen.queryByRole('button', { name: 'Duplizieren' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Senden' })).toBeNull();
    expect(screen.getByRole('link', { name: 'PDF öffnen' })).toBeInTheDocument();
  });

  it('duplicates into a new draft', async () => {
    const user = userEvent.setup();
    const network = backend({
      other: (call, path) =>
        call.method === 'POST' && path.endsWith('/duplicate')
          ? new Response(JSON.stringify({ ...draftInvoice, id: ID.created }), {
              status: 201,
              headers: { 'Content-Type': 'application/json' },
            })
          : new Response(null, { status: 500 }),
    });
    const { router } = await renderInvoices(`/invoices/${ID.open}`, network);
    await user.click(await screen.findByRole('button', { name: 'Duplizieren' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.created}/edit`);
    });
  });

  it('sends a draft to its editor', async () => {
    const { router } = await renderInvoices(`/invoices/${ID.draft}`);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.draft}/edit`);
    });
  });

  it('shows not found', async () => {
    await renderInvoices(`/invoices/${ID.created}`, backend({ invoices: [] }));
    expect(
      await screen.findByRole('heading', { name: 'Rechnung nicht gefunden' }),
    ).toBeInTheDocument();
  });
});
