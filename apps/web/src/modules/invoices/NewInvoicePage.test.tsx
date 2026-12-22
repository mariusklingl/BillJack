import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { backend, ID, renderInvoices } from './invoices-test-kit.tsx';

describe('NewInvoicePage', () => {
  it('creates exactly one draft and continues in its editor', async () => {
    const network = backend();
    const { router } = await renderInvoices('/invoices/new', network);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.created}/edit`);
    });
    expect(network.calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });
});
