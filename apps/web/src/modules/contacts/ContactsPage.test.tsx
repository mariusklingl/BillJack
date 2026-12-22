import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  countsOf,
  ID,
  listCalls,
  listItems,
  renderContacts,
  apiFailure,
  json,
} from './contacts-test-kit.tsx';

describe('ContactsPage', () => {
  it('shows the contacts with role tabs and their counts', async () => {
    await renderContacts('/contacts');
    const table = await screen.findByRole('table', { name: 'Kontakte' });
    expect(within(table).getByText('Bäckerei Sonnenkorn')).toBeInTheDocument();
    expect(within(table).getByText('K-1001')).toBeInTheDocument();
    expect(within(table).getByText('Kiel')).toBeInTheDocument();
    expect(within(table).getByText('rechnung@sonnenkorn.billjack.example')).toBeInTheDocument();
    const tabs = screen.getByRole('tablist', { name: 'Rollen' });
    expect(within(tabs).getByRole('tab', { name: /Alle/ })).toHaveTextContent('2');
    expect(within(tabs).getByRole('tab', { name: /Interessenten/ })).toHaveTextContent('1');
    // No column of amounts: they come with the invoices.
    expect(screen.queryByRole('columnheader', { name: /Umsatz|Offen/ })).toBeNull();
  });

  it('shows the first-run state with the way in', async () => {
    await renderContacts(
      '/contacts',
      backend({ list: () => json({ items: [], counts: countsOf(0) }) }),
    );
    expect(await screen.findByRole('heading', { name: 'Noch keine Kontakte' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Kontakt anlegen/ }).length).toBeGreaterThan(0);
  });

  it('shows "kein Treffer" for a search and resets it', async () => {
    const network = backend({
      list: (query) =>
        query.get('q')
          ? json({ items: [], counts: countsOf(0) })
          : json({ items: listItems, counts: countsOf(11) }),
    });
    const user = userEvent.setup();
    await renderContacts('/contacts?q=Segelschule', network);
    expect(
      await screen.findByRole('heading', { name: 'Kein Kontakt für „Segelschule“' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Kontakte durchsuchen' })).toHaveValue(
      'Segelschule',
    );
    expect(
      screen.getByRole('button', { name: '„Segelschule“ als Kontakt anlegen' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suche zurücksetzen' }));
    expect(await screen.findByRole('table', { name: 'Kontakte' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('writes the search into the request after typing, and the role tab with it', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderContacts('/contacts');
    await screen.findByRole('table', { name: 'Kontakte' });
    await user.type(screen.getByRole('searchbox'), 'sonnen korn');
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('q')).toBe('sonnen korn');
    });
    expect(router.state.location.search).toMatchObject({ q: 'sonnen korn' });
    await user.click(screen.getByRole('tab', { name: /Kunden/ }));
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('role')).toBe('customer');
    });
    expect(router.state.location.search).toMatchObject({ tab: 'customer' });
  });

  it('offers a retry when loading fails', async () => {
    let attempts = 0;
    const network = backend({
      list: () => {
        attempts += 1;
        return attempts === 1
          ? apiFailure(500, 'INTERNAL')
          : json({ items: listItems, counts: countsOf(2) });
      },
    });
    const user = userEvent.setup();
    await renderContacts('/contacts', network);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Kontakte konnten nicht geladen werden',
    );
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('table', { name: 'Kontakte' })).toBeInTheDocument();
  });

  it('loads further pages with the cursor', async () => {
    const network = backend({
      list: (query) =>
        query.get('cursor')
          ? json({ items: [listItems[1]], counts: countsOf(2) })
          : json({ items: [listItems[0]], nextCursor: 'weiter', counts: countsOf(2) }),
    });
    const user = userEvent.setup();
    await renderContacts('/contacts', network);
    await user.click(await screen.findByRole('button', { name: 'Mehr laden' }));
    expect(await screen.findByText('Tobias Lenz')).toBeInTheDocument();
    expect(listCalls(network).at(-1)?.get('cursor')).toBe('weiter');
    expect(screen.queryByRole('button', { name: 'Mehr laden' })).toBeNull();
  });

  it('opens a contact with the keyboard (Enter on a row)', async () => {
    const user = userEvent.setup();
    const { router } = await renderContacts('/contacts');
    const row = (await screen.findByText('Bäckerei Sonnenkorn')).closest('tr');
    expect(row).not.toBeNull();
    row?.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/contacts/${ID.sonnenkorn}`);
    });
  });

  it('opens the create sheet with N and from the button', async () => {
    const user = userEvent.setup();
    await renderContacts('/contacts');
    await screen.findByRole('table', { name: 'Kontakte' });
    await user.keyboard('n');
    expect(await screen.findByRole('dialog', { name: 'Kontakt anlegen' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await user.click(screen.getByRole('button', { name: /Kontakt anlegen/ }));
    expect(await screen.findByRole('dialog', { name: 'Kontakt anlegen' })).toBeInTheDocument();
  });

  it('does not offer to create for a read-only member, and N does nothing', async () => {
    const user = userEvent.setup();
    await renderContacts('/contacts', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Kontakte' });
    expect(screen.queryByRole('button', { name: /Kontakt anlegen/ })).toBeNull();
    await user.keyboard('n');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps archived contacts out unless asked', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderContacts('/contacts', network);
    await screen.findByRole('table', { name: 'Kontakte' });
    expect(listCalls(network)[0]?.get('archived')).toBe('exclude');
    await user.click(screen.getByRole('checkbox', { name: 'Archivierte zeigen' }));
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('archived')).toBe('include');
    });
  });
});
