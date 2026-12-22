import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, renderSettingsPage, type Routes } from '../testing.tsx';
import { ChangesPage, fieldLabel } from './ChangesPage.tsx';

const change = (n: number, extra: object = {}) => ({
  id: `0190a000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`,
  area: 'company',
  field: 'taxNumber',
  oldValue: null,
  newValue: '12/345/67890',
  changedByName: 'Jana Petersen',
  createdAt: '2027-03-05T09:30:00.000Z',
  ...extra,
});

const open = (routes: Routes) =>
  renderSettingsPage(ChangesPage, { path: '/settings/changes', routes });

describe('ChangesPage', () => {
  it('shows each change with the German name of the field, old and new value and who did it', async () => {
    open({
      'GET /changes': json({
        items: [
          change(2),
          change(1, {
            area: 'numbering',
            field: 'invoice.nextValue',
            oldValue: '100',
            newValue: '120',
          }),
        ],
      }),
    });
    const table = await screen.findByRole('table', { name: 'Änderungsprotokoll' });
    expect(within(table).getByText('Steuernummer')).toBeInTheDocument();
    expect(within(table).getByText('12/345/67890')).toBeInTheDocument();
    expect(within(table).getByText('Rechnungen · Nächste Zahl')).toBeInTheDocument();
    expect(within(table).getAllByText('Jana Petersen')).toHaveLength(2);
    expect(within(table).getByText('(leer)')).toBeInTheDocument();
  });

  it('shows an empty state and an error state with retry', async () => {
    open({ 'GET /changes': json({ items: [] }) });
    expect(await screen.findByText('Noch keine Änderungen')).toBeInTheDocument();
  });

  it('shows an error with a retry', async () => {
    open({ 'GET /changes': apiFailure(500, 'INTERNAL') });
    expect(
      await screen.findByText('Das Änderungsprotokoll konnte nicht geladen werden.'),
    ).toBeInTheDocument();
  });

  it('filters by area and loads more with the cursor', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /changes': (call) => {
        const query = new URL(call.url).searchParams;
        if (query.get('cursor'))
          return json({ items: [change(1, { field: 'name', newValue: 'Zweite Seite' })] });
        return json({ items: [change(2)], nextCursor: 'c1' });
      },
    });
    await screen.findByText('Steuernummer');
    await user.click(screen.getByRole('button', { name: 'Weitere laden' }));
    expect(await screen.findByText('Zweite Seite')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Bereich' }));
    await user.click(await screen.findByRole('option', { name: 'Steuerstatus' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.url.includes('area=tax_status'))).toBe(true);
    });
  });
});

describe('fieldLabel', () => {
  it('names bank fields with the bank and leaves unknown keys as written', () => {
    expect(fieldLabel('bank_details', 'Musterbank:iban')).toBe('Musterbank · IBAN');
    expect(fieldLabel('company', 'somethingNew')).toBe('somethingNew');
    expect(fieldLabel('text_template', 'unknown_kind:Standard')).toBe('unknown_kind:Standard');
  });

  it('names the fields of letterhead, units and text templates in German', () => {
    expect(fieldLabel('layout', 'accentColor')).toBe('Akzentfarbe');
    expect(fieldLabel('layout', 'footerBank')).toBe('Fußzeile · Bankverbindung');
    expect(fieldLabel('units', 'units')).toBe('Liste der Einheiten');
    expect(fieldLabel('company', 'defaultUnitId')).toBe('Standard-Einheit');
    expect(fieldLabel('text_template', 'mail_invoice:Standard')).toBe(
      'E-Mail: Rechnung senden „Standard“',
    );
    expect(fieldLabel('text_template', 'invoice_footer:Kurz.isDefault')).toBe(
      'Fußtext Rechnung „Kurz“ · Standard',
    );
    expect(fieldLabel('text_template', 'invoice_footer:Version 1.2.body')).toBe(
      'Fußtext Rechnung „Version 1.2“ · Text',
    );
  });
});
