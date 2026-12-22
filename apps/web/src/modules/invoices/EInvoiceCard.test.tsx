// The e-invoice card of a finalized invoice (INV-20): what is missing, writing
// the XRechnung once on a click, the download of the stored XML and the honest note that it was
// checked without the official validator.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { backend, finalizedInvoice, ID, json, renderInvoices } from './invoices-test-kit.tsx';

const stored = {
  id: '01939c4e-0000-7000-8000-000000000e71',
  invoiceId: ID.open,
  format: 'xrechnung_cii',
  formatVersion: '3.0',
  file: {
    id: '01939c4e-0000-7000-8000-000000000e72',
    name: 'XRechnung_RE-2044.xml',
    mime: 'application/xml',
    sizeBytes: 6500,
    sha256: 'a'.repeat(64),
    createdAt: '2027-03-05T09:30:00.000Z',
  },
  officiallyValidated: false,
  createdAt: '2027-03-05T09:30:00.000Z',
};

function withEInvoice(state: { current: unknown }) {
  return backend({
    invoices: [finalizedInvoice],
    other: (call, path) => {
      if (path === `/api/v1/invoices/${ID.open}/e-invoice` && call.method === 'GET') {
        return json(state.current);
      }
      if (path === `/api/v1/invoices/${ID.open}/e-invoice` && call.method === 'POST') {
        state.current = { eInvoice: stored, missing: [], unsupported: null };
        return json(stored, 201);
      }
      if (path === '/api/v1/corrections') return json({ items: [] });
      if (path === '/api/v1/delivery/messages') return json({ items: [] });
      if (path === '/api/v1/activities') return json({ items: [], total: 0 });
      return json({ error: { code: 'INTERNAL', message: 'x', requestId: 'r' } }, 500);
    },
  });
}

describe('EInvoiceCard', () => {
  it('writes the XRechnung on a click, then offers the stored XML without official validation', async () => {
    const user = userEvent.setup();
    const state = { current: { eInvoice: null, missing: [], unsupported: null } as unknown };
    const network = withEInvoice(state);
    await renderInvoices(`/invoices/${ID.open}`, network);
    const card = (await screen.findByRole('heading', { name: 'E-Rechnung' })).closest('section');
    if (!card) throw new Error('card expected');
    expect(within(card).getByText('Ohne amtliche Validierung geprüft.')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'XRechnung erzeugen' }));
    const link = await within(card).findByRole('link', { name: 'XRechnung (XML)' });
    expect(link).toHaveAttribute('href', `/api/v1/invoices/${ID.open}/e-invoice/xml`);
    expect(within(card).getByText(/Ohne amtliche Validierung geprüft/)).toBeInTheDocument();
    await waitFor(() => {
      expect(
        network.calls.filter((call) => call.method === 'POST' && call.url.endsWith('/e-invoice')),
      ).toHaveLength(1);
    });
  });

  it('names what is missing and offers no button', async () => {
    const state = {
      current: { eInvoice: null, missing: ['issuer_phone', 'recipient_email'], unsupported: null },
    };
    await renderInvoices(`/invoices/${ID.open}`, withEInvoice(state));
    const list = await screen.findByRole('list', { name: 'Für die XRechnung fehlt noch:' });
    expect(within(list).getByText('Telefonnummer deiner Firma')).toBeInTheDocument();
    expect(within(list).getByText('Rechnungs-E-Mail des Kunden')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'XRechnung erzeugen' })).not.toBeInTheDocument();
  });
});
