import { DEFAULT_SMALL_BUSINESS_NOTICE, TEXT_TEMPLATE_KINDS } from '@billjack/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, noContent, renderSettingsPage, type Routes } from '../testing.tsx';
import { TextTemplatesPage } from './TextTemplatesPage.tsx';

const template = (n: number, kind: string, extra: object = {}) => ({
  id: `0190a000-0000-7000-8000-00000000020${String(n)}`,
  kind,
  name: 'Standard',
  subject: kind.startsWith('mail_') ? 'Rechnung {{document.number}}' : null,
  body: kind === 'small_business_notice' ? DEFAULT_SMALL_BUSINESS_NOTICE : `Text ${kind}`,
  isDefault: true,
  updatedAt: '2027-03-03T10:00:00.000Z',
  ...extra,
});

const items = TEXT_TEMPLATE_KINDS.map((kind, index) => template(index, kind));
const second = template(9, 'mail_invoice', {
  name: 'Kurz',
  isDefault: false,
  body: 'Anbei {{document.number}}.',
});

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(TextTemplatesPage, { path: '/settings/text-templates', role, routes });

describe('TextTemplatesPage', () => {
  it('groups the templates by kind and marks the default', async () => {
    open({ 'GET /text-templates': json({ items: [...items, second] }) });
    const table = await screen.findByRole('table', { name: 'E-Mail: Rechnung senden' });
    expect(within(table).getAllByRole('row')).toHaveLength(3);
    expect(within(table).getByText('Standard', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Hinweis für Kleinunternehmer' })).toBeInTheDocument();
  });

  it('shows an error with "Erneut versuchen"', async () => {
    open({ 'GET /text-templates': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('a member reads the list and has no actions', async () => {
    open({ 'GET /text-templates': json({ items }) }, 'member');
    await screen.findByRole('table', { name: 'Kopftext Rechnung' });
    expect(screen.queryByRole('button', { name: /bearbeiten/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Neue Vorlage/ })).not.toBeInTheDocument();
  });

  it('inserts a placeholder at the caret, previews with sample values and warns about an unknown one', async () => {
    const user = userEvent.setup();
    open({ 'GET /text-templates': json({ items }) });
    await user.click(
      await screen.findByRole('button', { name: 'Neue Vorlage: Kopftext Rechnung' }),
    );
    const dialog = await screen.findByRole('dialog');
    const body = within(dialog).getByRole('textbox', { name: /^Text/ });
    await user.type(body, 'Hallo !');
    await user.keyboard('{ArrowLeft}');
    await user.click(
      within(dialog).getByRole('button', { name: 'Platzhalter Dokumentnummer einfügen' }),
    );
    expect(body).toHaveValue('Hallo {{document.number}}!');
    expect(within(dialog).getByText('Hallo RE-1001!')).toBeInTheDocument();

    await user.type(body, ' {{{{foo.bar}}');
    expect(await within(dialog).findByText('Unbekannte Platzhalter')).toBeInTheDocument();
    expect(
      within(dialog).getAllByText(/\{\{foo\.bar\}\}/, { selector: 'p' }).length,
    ).toBeGreaterThan(1);
  });

  it('a mail template needs a subject; saving sends kind, name, subject and text', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /text-templates': json({ items }),
      'POST /text-templates': (call) => json({ ...second, ...(call.body as object) }, 201),
    });
    await user.click(
      await screen.findByRole('button', { name: 'Neue Vorlage: E-Mail: Rechnung senden' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox', { name: /^Name/ }), 'Kurz');
    await user.type(within(dialog).getByRole('textbox', { name: /^Text/ }), 'Anbei.');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(await within(dialog).findByText('Fülle dieses Feld aus.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);

    await user.type(within(dialog).getByRole('textbox', { name: /^Betreff/ }), 'Rechnung');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'POST')?.body).toEqual({
      kind: 'mail_invoice',
      name: 'Kurz',
      subject: 'Rechnung',
      body: 'Anbei.',
    });
  });

  it('R-KU-02: a notice without § 19 or "Kleinunternehmer" is refused at the field, nothing is sent', async () => {
    const user = userEvent.setup();
    const { network } = open({ 'GET /text-templates': json({ items }) });
    const notice = await screen.findByRole('table', { name: 'Hinweis für Kleinunternehmer' });
    await user.click(within(notice).getByRole('button', { name: 'Vorlage Standard bearbeiten' }));
    const dialog = await screen.findByRole('dialog');
    const body = within(dialog).getByRole('textbox', { name: /^Text/ });
    await user.clear(body);
    await user.type(body, 'Umsatzsteuerfrei.');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(dialog).findByText('Der Hinweis muss „§ 19“ oder „Kleinunternehmer“ enthalten.'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('makes a template the default and deletes another after a confirmation', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /text-templates': json({ items: [...items, second] }),
      'POST /text-templates/0190a000-0000-7000-8000-000000000209/default': json({
        ...second,
        isDefault: true,
      }),
      'DELETE /text-templates/0190a000-0000-7000-8000-000000000209': noContent(),
    });
    await user.click(
      await screen.findByRole('button', { name: 'Vorlage Kurz zum Standard machen' }),
    );
    await waitFor(() => {
      expect(network.calls.some((call) => call.url.endsWith('/default'))).toBe(true);
    });

    await user.click(screen.getByRole('button', { name: 'Vorlage Kurz löschen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
  });

  it('shows the answer of the server when a template cannot be deleted', async () => {
    const user = userEvent.setup();
    open({
      'GET /text-templates': json({ items: [...items, second] }),
      'DELETE /text-templates/0190a000-0000-7000-8000-000000000209': apiFailure(
        409,
        'TEXT_TEMPLATE_REQUIRED',
      ),
    });
    await user.click(await screen.findByRole('button', { name: 'Vorlage Kurz löschen' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }),
    );
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
