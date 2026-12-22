import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiFailure,
  backend,
  ID,
  putCalls,
  contentOfCall,
  renderReceipts,
} from './receipts-test-kit.tsx';

beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
});

const posts = (network: ReturnType<typeof backend>) =>
  network.calls.filter(
    (call) => call.method === 'POST' && new URL(call.url).pathname === '/api/v1/receipts',
  );

async function chooseCategory(user: ReturnType<typeof userEvent.setup>, sheet: HTMLElement) {
  await user.click(within(sheet).getByLabelText(/^Kategorie/));
  const option = await screen.findByRole('option', { name: /Bürobedarf/ });
  await user.click(within(option).getAllByRole('button', { hidden: true })[0] as HTMLElement);
}

async function fill(user: ReturnType<typeof userEvent.setup>, sheet: HTMLElement) {
  const date = within(sheet).getByLabelText(/^Datum der Ausgabe/);
  await user.clear(date);
  await user.type(date, '10.06.2027');
  await user.type(within(sheet).getByLabelText(/^Betrag/), '12,50{Tab}');
  await user.type(within(sheet).getByLabelText(/^Empfänger/), 'Copyshop Wik');
  await user.type(within(sheet).getByLabelText(/^Wofür/), 'Druck der Angebotsmappe');
  await user.type(within(sheet).getByLabelText(/^Warum fehlt der Beleg/), 'Kassenbon verloren');
}

describe('SelfMadeSheet (SCR-33, R-GOBD-09)', { timeout: 20_000 }, () => {
  it('needs the reason and the confirmation and creates nothing without them', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderReceipts('/receipts', network);
    await user.click(await screen.findByRole('button', { name: 'Eigenbeleg' }));
    const sheet = await screen.findByRole('dialog');
    await user.click(within(sheet).getByRole('button', { name: 'Eigenbeleg erstellen' }));
    expect((await within(sheet).findAllByText('Pflichtfeld')).length).toBeGreaterThan(0);
    expect(posts(network)).toHaveLength(0);
  });

  it('creates a self-made draft, stores the statements and opens the editor with the card', async () => {
    const user = userEvent.setup();
    const network = backend();
    const { router } = await renderReceipts('/receipts', network);
    await user.click(await screen.findByRole('button', { name: 'Eigenbeleg' }));
    const sheet = await screen.findByRole('dialog');
    await fill(user, sheet);
    await chooseCategory(user, sheet);
    await user.click(within(sheet).getByRole('checkbox', { name: /Ich bestätige/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Eigenbeleg erstellen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/receipts/${ID.created}`);
    });
    expect(posts(network)[0]?.body).toMatchObject({ source: 'self_made', direction: 'expense' });
    const content = contentOfCall(putCalls(network)[0]!);
    expect(content.selfMade).toEqual({
      occasion: 'Druck der Angebotsmappe',
      reason: 'Kassenbon verloren',
    });
    expect(content.items[0]?.amountCents).toBe(1250);
    expect(content.counterpartyName).toBe('Copyshop Wik');
  });

  it('removes the orphan draft and says so when the content cannot be saved', async () => {
    const user = userEvent.setup();
    const network = backend({ put: () => apiFailure(400, 'VALIDATION_FAILED', { issues: [] }) });
    await renderReceipts('/receipts', network);
    await user.click(await screen.findByRole('button', { name: 'Eigenbeleg' }));
    const sheet = await screen.findByRole('dialog');
    await fill(user, sheet);
    await chooseCategory(user, sheet);
    await user.click(within(sheet).getByRole('checkbox', { name: /Ich bestätige/ }));
    await user.click(within(sheet).getByRole('button', { name: 'Eigenbeleg erstellen' }));
    expect(
      await within(sheet).findByText(/Der Eigenbeleg konnte nicht angelegt werden/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
  });
});
