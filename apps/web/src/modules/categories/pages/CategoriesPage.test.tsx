import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, renderWithCategories } from '../categories-test-kit.tsx';
import { CategoriesPage } from './CategoriesPage.tsx';

const open = (options: Parameters<typeof renderWithCategories>[1] = {}) =>
  renderWithCategories(<CategoriesPage />, options);

describe('CategoriesPage', () => {
  it('lists the categories by group with direction, EÜR line and the start mark', async () => {
    open();
    const group = await screen.findByRole('table', { name: 'Kategorien: IT und Kommunikation' });
    expect(within(group).getAllByRole('row')).toHaveLength(3);
    expect(within(group).getAllByText('Zeile 50 · Kz 228')).toHaveLength(2);
    expect(within(group).getAllByText('Start-Kategorie')).toHaveLength(2);
    expect(within(group).getAllByText('Ausgabe')).toHaveLength(2);
    const neutral = screen.getByRole('table', { name: 'Kategorien: Ohne Wirkung auf die EÜR' });
    expect(within(neutral).getByText('Keine EÜR-Zeile')).toBeInTheDocument();
  });

  it('tells calmly that the form of the year is not checked yet', async () => {
    open();
    expect(
      await screen.findByText(
        'Das Formular 2026 ist noch nicht gegen den amtlichen Vordruck geprüft.',
      ),
    ).toBeInTheDocument();
  });

  it('shows an error with "Erneut versuchen" and asks the server again', async () => {
    const user = userEvent.setup();
    const { calls } = open({ overrides: { 'GET ': () => apiFailure(500, 'INTERNAL') } });
    const retry = await screen.findByRole('button', { name: 'Erneut versuchen' });
    const before = calls.filter((call) => call.url.includes('/categories')).length;
    await user.click(retry);
    await waitFor(() => {
      expect(calls.filter((call) => call.url.includes('/categories')).length).toBeGreaterThan(
        before,
      );
    });
  });

  it('says so when there are no categories', async () => {
    open({ categories: [] });
    expect(await screen.findByText('Keine Kategorien')).toBeInTheDocument();
  });

  it('a member without the right to manage reads, but has no actions', async () => {
    open({ role: 'member' });
    await screen.findByRole('table', { name: 'Kategorien: IT und Kommunikation' });
    expect(
      screen.getByText('Du kannst die Kategorien ansehen, aber nicht ändern.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Kategorie anlegen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Bearbeiten/ })).not.toBeInTheDocument();
  });

  it('creates an own category with a position of the form', async () => {
    const user = userEvent.setup();
    const { calls } = open();
    await user.click(await screen.findByRole('button', { name: 'Kategorie anlegen' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Zeitschriften');
    await user.click(within(dialog).getByRole('combobox', { name: /EÜR-Zeile/ }));
    await user.click(await screen.findByRole('option', { name: /Arbeitsmittel/ }));
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'POST')).toBe(true);
    });
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      name: 'Zeitschriften',
      direction: 'expense',
      euerPosition: 'euer.ba.arbeitsmittel',
      defaultPrivateSharePct: 0,
    });
    expect(await screen.findByText('Zeitschriften')).toBeInTheDocument();
  });

  it('needs a name and a position before it sends anything', async () => {
    const user = userEvent.setup();
    const { calls } = open();
    await user.click(await screen.findByRole('button', { name: 'Kategorie anlegen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(await within(dialog).findByText('Gib einen Namen ein.')).toBeInTheDocument();
    expect(within(dialog).getByText('Wähle eine EÜR-Zeile.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('shows the refusal of an unknown position at the field', async () => {
    const user = userEvent.setup();
    open({ overrides: { 'POST ': () => apiFailure(422, 'CATEGORY_EUER_POSITION_UNKNOWN') } });
    await user.click(await screen.findByRole('button', { name: 'Kategorie anlegen' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/^Name/), 'Anderes');
    await user.click(within(dialog).getByRole('combobox', { name: /EÜR-Zeile/ }));
    await user.click(await screen.findByRole('option', { name: /Laufende EDV-Kosten/ }));
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(dialog).findByText('Diese EÜR-Zeile passt nicht zur Art der Kategorie.'),
    ).toBeInTheDocument();
  });

  it('edits a start category: direction and EÜR line are fixed, the name can change', async () => {
    const user = userEvent.setup();
    const { calls } = open();
    await user.click(
      await screen.findByRole('button', { name: 'Bearbeiten: Software, Abos & Lizenzen' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Das ist eine Start-Kategorie/)).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: /EÜR-Zeile/ })).toBeDisabled();
    expect(within(dialog).getByRole('combobox', { name: 'Art' })).toBeDisabled();
    const name = within(dialog).getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, 'Software und Abos');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'PATCH')).toBe(true);
    });
    expect(calls.find((call) => call.method === 'PATCH')?.body).toMatchObject({
      name: 'Software und Abos',
      euerPosition: 'euer.ba.edv_laufend',
    });
  });

  it('archives and restores a category', async () => {
    const user = userEvent.setup();
    const { calls } = open();
    await user.click(await screen.findByRole('button', { name: 'Archivieren: Hosting & Domains' }));
    await waitFor(() => {
      expect(calls.some((call) => call.url.endsWith('/archive'))).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByText('Hosting & Domains')).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('switch', { name: 'Archivierte zeigen' }));
    await user.click(
      await screen.findByRole('button', { name: 'Wiederherstellen: Hosting & Domains' }),
    );
    await waitFor(() => {
      expect(calls.some((call) => call.url.endsWith('/unarchive'))).toBe(true);
    });
  });
});
