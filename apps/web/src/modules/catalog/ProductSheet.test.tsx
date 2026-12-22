import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  ID,
  json,
  pflege,
  renderProducts,
  type Backend,
} from './catalog-test-kit.tsx';

const created = { ...pflege, id: ID.created, number: 'P-004', name: 'Logo-Entwurf' };

async function openCreate(write: Backend['write'] = () => json(created, 201)) {
  const user = userEvent.setup();
  const network = backend({ write });
  const view = await renderProducts('/products/new', network);
  const sheet = await screen.findByRole('dialog', { name: 'Produkt anlegen' });
  return { user, sheet, ...view };
}

const posts = (network: ReturnType<typeof backend>) =>
  network.calls.filter((call) => call.method === 'POST');

describe('ProductSheet', () => {
  it('creates a product: the price "85,50" is sent as 8550 cents, the number is left to the range', async () => {
    const { user, sheet, network } = await openCreate();
    await user.type(within(sheet).getByRole('textbox', { name: /Name/ }), 'Logo-Entwurf');
    await user.type(within(sheet).getByRole('textbox', { name: /Preis je Einheit/ }), '85,50');
    await user.click(within(sheet).getByRole('button', { name: /Produkt anlegen/ }));
    await waitFor(() => {
      expect(posts(network)).toHaveLength(1);
    });
    const body = posts(network)[0]?.body;
    expect(body).toMatchObject({
      kind: 'service',
      name: 'Logo-Entwurf',
      priceCents: 8550,
      unit: null,
      description: null,
      internalNote: null,
    });
    expect(body).not.toHaveProperty('number');
    expect(Number.isInteger((body as { priceCents: number }).priceCents)).toBe(true);
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('asks for name and price before anything is sent, with the errors at the fields', async () => {
    const { user, sheet, network } = await openCreate();
    await user.click(within(sheet).getByRole('button', { name: /Produkt anlegen/ }));
    expect(await within(sheet).findByText('Gib einen Namen ein.')).toBeInTheDocument();
    expect(within(sheet).getByText('Gib einen Preis ein.')).toBeInTheDocument();
    expect(within(sheet).getByRole('textbox', { name: /Name/ })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(within(sheet).getByRole('alert')).toHaveTextContent('2 Angaben stimmen noch nicht.');
    expect(posts(network)).toHaveLength(0);
  });

  it('takes a unit from the suggestions and a typed one', async () => {
    const { user, sheet, network } = await openCreate();
    await user.type(within(sheet).getByRole('textbox', { name: /Name/ }), 'Logo-Entwurf');
    await user.type(within(sheet).getByRole('textbox', { name: /Preis je Einheit/ }), '10');
    const unit = within(sheet).getByRole('combobox', { name: 'Einheit' });
    await user.click(unit);
    await user.click(await screen.findByRole('option', { name: 'Stunden' }));
    await user.click(within(sheet).getByRole('button', { name: /Produkt anlegen/ }));
    await waitFor(() => {
      expect(posts(network)).toHaveLength(1);
    });
    expect(posts(network)[0]?.body).toMatchObject({ unit: 'Stunden', priceCents: 1000 });
  });

  it('shows the server answer PRODUCT_NUMBER_TAKEN at the number field', async () => {
    const { user, sheet } = await openCreate(() => apiFailure(409, 'PRODUCT_NUMBER_TAKEN'));
    await user.type(within(sheet).getByRole('textbox', { name: /Name/ }), 'Logo-Entwurf');
    await user.type(within(sheet).getByRole('textbox', { name: 'Nummer' }), 'P-003');
    await user.type(within(sheet).getByRole('textbox', { name: /Preis je Einheit/ }), '10');
    await user.click(within(sheet).getByRole('button', { name: /Produkt anlegen/ }));
    expect(
      await within(sheet).findByText(/gehört schon zu einem anderen Produkt/),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole('textbox', { name: 'Nummer' })).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Produkt anlegen' })).toBeInTheDocument();
  });

  it('shows a general error when saving fails for another reason', async () => {
    const { user, sheet } = await openCreate(() => apiFailure(500, 'INTERNAL'));
    await user.type(within(sheet).getByRole('textbox', { name: /Name/ }), 'Logo-Entwurf');
    await user.type(within(sheet).getByRole('textbox', { name: /Preis je Einheit/ }), '10');
    await user.click(within(sheet).getByRole('button', { name: /Produkt anlegen/ }));
    expect(await within(sheet).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Produkt anlegen' })).toBeInTheDocument();
  });

  it('closes with Escape without sending anything', async () => {
    const { user, network } = await openCreate();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(posts(network)).toHaveLength(0);
  });

  it('edits a product: the form holds its values and saves the whole record with PATCH', async () => {
    const user = userEvent.setup();
    const network = backend({ write: () => json({ ...pflege, priceCents: 9000 }) });
    await renderProducts('/products', network);
    await user.click(await screen.findByText('Website-Pflege'));
    const sheet = await screen.findByRole('dialog', { name: 'Produkt bearbeiten' });
    expect(within(sheet).getByRole('textbox', { name: /Name/ })).toHaveValue('Website-Pflege');
    expect(within(sheet).getByRole('textbox', { name: 'Nummer' })).toHaveValue('P-003');
    expect(within(sheet).getByRole('textbox', { name: /Preis je Einheit/ })).toHaveValue('85,00');
    const price = within(sheet).getByRole('textbox', { name: /Preis je Einheit/ });
    await user.clear(price);
    await user.type(price, '90');
    await user.click(within(sheet).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PATCH')).toBe(true);
    });
    const patch = network.calls.find((call) => call.method === 'PATCH');
    expect(patch?.url).toContain(`/api/v1/products/${ID.pflege}`);
    expect(patch?.body).toMatchObject({ number: 'P-003', priceCents: 9000, unit: 'Stunden' });
  });

  it('archives after a confirmation and restores an archived product', async () => {
    const user = userEvent.setup();
    const network = backend({
      write: () => json({ ...pflege, archivedAt: '2027-03-06T09:00:00.000Z' }),
    });
    await renderProducts('/products', network);
    await user.click(await screen.findByText('Website-Pflege'));
    const sheet = await screen.findByRole('dialog', { name: 'Produkt bearbeiten' });
    await user.click(within(sheet).getByRole('button', { name: 'Archivieren' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Website-Pflege archivieren?' });
    expect(network.calls.some((call) => call.url.endsWith('/archive'))).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Archivieren' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.url.endsWith(`/${ID.pflege}/archive`))).toBe(true);
    });
  });

  it('offers "Wiederherstellen" for an archived product', async () => {
    const user = userEvent.setup();
    const archived = { ...pflege, archivedAt: '2027-03-06T09:00:00.000Z' };
    const network = backend({
      list: () => json({ items: [archived] }),
      write: () => json(pflege),
    });
    await renderProducts('/products?archived=true', network);
    await user.click(await screen.findByText('Website-Pflege'));
    const sheet = await screen.findByRole('dialog', { name: 'Produkt bearbeiten' });
    await user.click(within(sheet).getByRole('button', { name: 'Wiederherstellen' }));
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Website-Pflege wiederherstellen?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Wiederherstellen' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.url.endsWith(`/${ID.pflege}/unarchive`))).toBe(true);
    });
  });
});
