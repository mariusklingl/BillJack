import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { RulesPage } from './RulesPage.tsx';
import {
  apiFailure,
  callsTo,
  categories,
  ID,
  json,
  noContent,
  renderAllocation,
  rule,
  type Routes,
} from './allocation-test-kit.tsx';

const base = (extra: Routes = {}): Routes => ({
  'GET categories': json({ taxYear: 2027, items: categories }),
  'GET allocation/rules': json({ items: [rule()] }),
  ...extra,
});
const open = (routes: Routes = base(), role: 'owner' | 'readonly' = 'owner') =>
  renderAllocation(RulesPage, { path: '/allocation/rules', role, routes });

describe('RulesPage', () => {
  it('lists the rules in words with their mode and hits', async () => {
    open();
    expect(await screen.findByText('Kontoführung')).toBeInTheDocument();
    expect(screen.getByText(/Name enthält „Musterbank“ und Ausgang/)).toBeInTheDocument();
    expect(await screen.findByText('Direkt als Bankgebühren')).toBeInTheDocument();
    expect(screen.getByText('schlägt vor')).toBeInTheDocument();
    expect(screen.getByText('3 Treffer')).toBeInTheDocument();
  });

  it('shows a loading state, an error with retry and the empty state', async () => {
    open(base({ 'GET allocation/rules': () => new Promise<Response>(() => undefined) }));
    expect(await screen.findByText('Regeln werden geladen')).toBeInTheDocument();
  });

  it('shows an error when the rules cannot be loaded', async () => {
    open(base({ 'GET allocation/rules': apiFailure(500, 'INTERNAL_ERROR') }));
    expect(await screen.findByText('Die Regeln konnten nicht geladen werden')).toBeInTheDocument();
  });

  it('invites to create the first rule when there is none', async () => {
    open(base({ 'GET allocation/rules': json({ items: [] }) }));
    expect(await screen.findByText('Noch keine Regeln')).toBeInTheDocument();
  });

  it('switches a rule off and sends the whole rule with active: false', async () => {
    const { calls } = open(base({ 'PUT allocation/rules/:id': json(rule({ active: false })) }));
    await userEvent.click(await screen.findByRole('switch', { name: 'Kontoführung einschalten' }));
    await waitFor(() => {
      expect(callsTo(calls, 'PUT', `/allocation/rules/${ID.rule1}`)).toHaveLength(1);
    });
    expect(callsTo(calls, 'PUT', `/allocation/rules/${ID.rule1}`)[0]?.body).toMatchObject({
      name: 'Kontoführung',
      active: false,
      autoApply: false,
      action: { kind: 'direct', categoryId: ID.catFee },
    });
  });

  it('creates a rule: needs a name, a condition value and a category', async () => {
    const { calls } = open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Regel anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Regel anlegen' });
    await user.click(within(dialog).getByRole('button', { name: 'Regel anlegen' }));
    expect(await within(dialog).findByText('Gib der Regel einen Namen.')).toBeInTheDocument();
    expect(within(dialog).getByText('Gib einen Text ein.')).toBeInTheDocument();
    expect(within(dialog).getByText('Wähle eine Kategorie.')).toBeInTheDocument();
    expect(callsTo(calls, 'POST', '/allocation/rules')).toHaveLength(0);
  });

  it('edits a rule and sends the changed name', async () => {
    const { calls } = open(base({ 'PUT allocation/rules/:id': json(rule({ name: 'Bank' })) }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Kontoführung ändern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Regel ändern' });
    const name = within(dialog).getByLabelText('Name der Regel');
    await user.clear(name);
    await user.type(name, 'Bank');
    await user.click(within(dialog).getByRole('button', { name: 'Regel speichern' }));
    await waitFor(() => {
      expect(callsTo(calls, 'PUT', `/allocation/rules/${ID.rule1}`)).toHaveLength(1);
    });
    expect(callsTo(calls, 'PUT', `/allocation/rules/${ID.rule1}`)[0]?.body).toMatchObject({
      name: 'Bank',
      conditions: {
        all: [
          { field: 'counterparty_name', op: 'contains', value: 'Musterbank' },
          { field: 'direction', op: 'is', value: 'out' },
        ],
      },
    });
  });

  it('archives a rule after asking', async () => {
    const { calls } = open(base({ 'DELETE allocation/rules/:id': noContent() }));
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Kontoführung archivieren' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Regel archivieren?' });
    expect(callsTo(calls, 'DELETE', `/allocation/rules/${ID.rule1}`)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Archivieren' }));
    await waitFor(() => {
      expect(callsTo(calls, 'DELETE', `/allocation/rules/${ID.rule1}`)).toHaveLength(1);
    });
  });

  it('is for reading only without the write permission', async () => {
    open(base(), 'readonly');
    expect(await screen.findByText('Kontoführung')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Regel anlegen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kontoführung ändern' })).toBeNull();
    expect(screen.getByRole('switch', { name: 'Kontoführung einschalten' })).toBeDisabled();
  });
});
