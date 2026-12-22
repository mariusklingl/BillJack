import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  hosting,
  json,
  listCalls,
  pflege,
  products,
  renderProducts,
} from './catalog-test-kit.tsx';

describe('ProductsPage', () => {
  it('shows the products with number, name with description, unit and price', async () => {
    await renderProducts('/products');
    const table = await screen.findByRole('table', { name: 'Produkte' });
    expect(within(table).getByText('P-003')).toBeInTheDocument();
    expect(within(table).getByText('Website-Pflege')).toBeInTheDocument();
    expect(within(table).getByText('Inhaltspflege und Updates nach Aufwand')).toBeInTheDocument();
    expect(within(table).getByText('Stunden')).toBeInTheDocument();
    expect(within(table).getByText(/85,00/)).toBeInTheDocument();
    expect(within(table).getByText(/120,00/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Preis/ })).toBeInTheDocument();
  });

  it('shows the first-run state with the way in', async () => {
    await renderProducts('/products', backend({ list: () => json({ items: [] }) }));
    expect(await screen.findByRole('heading', { name: 'Noch keine Produkte' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Produkt anlegen/ }).length).toBeGreaterThan(0);
  });

  it('shows "kein Treffer" for a search and resets it', async () => {
    const network = backend({
      list: (query) => (query.get('q') ? json({ items: [] }) : json({ items: products })),
    });
    const user = userEvent.setup();
    await renderProducts('/products?q=Segelkurs', network);
    expect(
      await screen.findByRole('heading', { name: 'Kein Produkt für „Segelkurs“' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Produkte durchsuchen' })).toHaveValue(
      'Segelkurs',
    );
    expect(
      screen.getByRole('button', { name: '„Segelkurs“ als Produkt anlegen' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Suche zurücksetzen' }));
    expect(await screen.findByRole('table', { name: 'Produkte' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('writes search, kind and sorting into the request and the address', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderProducts('/products');
    await screen.findByRole('table', { name: 'Produkte' });
    await user.type(screen.getByRole('searchbox'), 'pflege');
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('q')).toBe('pflege');
    });
    expect(router.state.location.search).toMatchObject({ q: 'pflege' });
    await user.click(screen.getByRole('tab', { name: 'Artikel' }));
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('kind')).toBe('article');
    });
    await user.click(screen.getByRole('columnheader', { name: /Preis/ }).querySelector('button')!);
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('sort')).toBe('price');
    });
  });

  it('offers a retry when loading fails', async () => {
    let attempts = 0;
    const network = backend({
      list: () => {
        attempts += 1;
        return attempts === 1 ? apiFailure(500, 'INTERNAL') : json({ items: products });
      },
    });
    const user = userEvent.setup();
    await renderProducts('/products', network);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Produkte konnten nicht geladen werden',
    );
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('table', { name: 'Produkte' })).toBeInTheDocument();
  });

  it('loads further pages with the cursor', async () => {
    const network = backend({
      list: (query) =>
        query.get('cursor')
          ? json({ items: [hosting] })
          : json({ items: [pflege], nextCursor: 'weiter' }),
    });
    const user = userEvent.setup();
    await renderProducts('/products', network);
    await user.click(await screen.findByRole('button', { name: 'Mehr laden' }));
    expect(await screen.findByText('Hosting Plan S')).toBeInTheDocument();
    expect(listCalls(network).at(-1)?.get('cursor')).toBe('weiter');
    expect(screen.queryByRole('button', { name: 'Mehr laden' })).toBeNull();
  });

  it('opens the edit sheet of a row with the keyboard (Enter)', async () => {
    const user = userEvent.setup();
    await renderProducts('/products');
    const row = (await screen.findByText('Website-Pflege')).closest('tr');
    expect(row).not.toBeNull();
    row?.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Produkt bearbeiten' })).toBeInTheDocument();
  });

  it('opens the create sheet with N and from the button', async () => {
    const user = userEvent.setup();
    await renderProducts('/products');
    await screen.findByRole('table', { name: 'Produkte' });
    await user.keyboard('n');
    expect(await screen.findByRole('dialog', { name: 'Produkt anlegen' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await user.click(screen.getByRole('button', { name: /Produkt anlegen/ }));
    expect(await screen.findByRole('dialog', { name: 'Produkt anlegen' })).toBeInTheDocument();
  });

  it('does not offer to create for a read-only member, and N does nothing', async () => {
    const user = userEvent.setup();
    await renderProducts('/products', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Produkte' });
    expect(screen.queryByRole('button', { name: /Produkt anlegen/ })).toBeNull();
    await user.keyboard('n');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps archived products out unless asked', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderProducts('/products', network);
    await screen.findByRole('table', { name: 'Produkte' });
    expect(listCalls(network)[0]?.get('archived')).toBe('exclude');
    await user.click(screen.getByRole('checkbox', { name: 'Archivierte zeigen' }));
    await waitFor(() => {
      expect(listCalls(network).at(-1)?.get('archived')).toBe('include');
    });
  });
});
