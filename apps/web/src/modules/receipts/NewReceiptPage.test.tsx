import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFailure, backend, ID, renderReceipts } from './receipts-test-kit.tsx';

beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
});

describe('NewReceiptPage ("Beleg erfassen")', { timeout: 20_000 }, () => {
  it('creates exactly one manual draft and opens it', async () => {
    const network = backend();
    const { router } = await renderReceipts('/receipts/new', network);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${ID.created}`);
    });
    const posts = network.calls.filter(
      (call) => call.method === 'POST' && new URL(call.url).pathname === '/api/v1/receipts',
    );
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toMatchObject({ source: 'manual', direction: 'expense' });
  });

  it('says so and offers the way back when the draft cannot be created', async () => {
    const network = backend({ other: () => apiFailure(500, 'INTERNAL') });
    const original = network.fetch;
    network.fetch = (input, init) =>
      (init?.method ?? 'GET') === 'POST'
        ? Promise.resolve(apiFailure(500, 'INTERNAL'))
        : original(input, init);
    await renderReceipts('/receipts/new', network);
    expect(await screen.findByText(/Der Entwurf konnte nicht angelegt werden/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zurück zu den Belegen' })).toBeInTheDocument();
  });
});
