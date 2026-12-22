import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, renderSettingsPage, type Routes } from '../testing.tsx';
import { TaxStatusPage } from './TaxStatusPage.tsx';

const period = (id: string, extra: object) => ({
  id: `0190a000-0000-7000-8000-00000000000${id}`,
  validFrom: '2024-03-01',
  validTo: null,
  regime: 'small_business',
  isFoundingYear: true,
  incomeType: 'freelance',
  reason: 'Gründung',
  superseded: false,
  createdAt: '2027-01-02T09:45:00.000Z',
  createdByName: 'Jana Petersen',
  ...extra,
});

const replaced = period('1', { superseded: true });
const corrected = period('2', { incomeType: 'trade', reason: 'Art der Einkünfte berichtigt' });

const open = (routes: Routes, role: 'owner' | 'member' = 'owner') =>
  renderSettingsPage(TaxStatusPage, { path: '/settings/tax-status', role, routes });

describe('TaxStatusPage', () => {
  it('R-KU-03: shows the status today and the history with the replaced entry marked', async () => {
    open({
      'GET /tax-status': json({ current: corrected, periods: [corrected, replaced] }),
    });
    expect((await screen.findAllByText('Kleinunternehmerregelung')).length).toBeGreaterThan(0);
    expect(
      screen.getByText('Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).'),
    ).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Verlauf' });
    expect(within(table).getByText('ersetzt')).toBeInTheDocument();
    expect(within(table).getByText('Art der Einkünfte berichtigt')).toBeInTheDocument();
    expect(within(table).getAllByText('Gewerbebetrieb').length).toBeGreaterThan(0);
  });

  it('R-KU-02: shows the notice as the workspace worded it in the text templates', async () => {
    const own = 'Gemäß § 19 UStG berechne ich keine Umsatzsteuer.';
    open({
      'GET /tax-status': json({ current: corrected, periods: [corrected] }),
      'GET /text-templates': json({
        items: [
          {
            id: '0190a000-0000-7000-8000-000000000301',
            kind: 'small_business_notice',
            name: 'Eigener Hinweis',
            subject: null,
            body: own,
            isDefault: true,
            updatedAt: '2027-01-02T09:45:00.000Z',
          },
        ],
      }),
    });
    expect(await screen.findByText(own)).toBeInTheDocument();
    expect(
      screen.queryByText('Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).'),
    ).toBeNull();
  });

  it('R-KU-12: without any entry it asks for the first status instead of showing a default', async () => {
    open({ 'GET /tax-status': json({ current: null, periods: [] }) });
    expect((await screen.findAllByText('Noch kein Steuerstatus')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Steuerstatus festlegen' })).toBeInTheDocument();
  });

  it('shows an error with "Erneut versuchen"', async () => {
    open({ 'GET /tax-status': apiFailure(500, 'INTERNAL') });
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });

  it('a member sees the status but has no way to change it', async () => {
    open({ 'GET /tax-status': json({ current: corrected, periods: [corrected] }) }, 'member');
    await screen.findAllByText('Kleinunternehmerregelung');
    expect(screen.queryByRole('button', { name: 'Status ändern' })).not.toBeInTheDocument();
  });

  it('R-KU-12: the kind of income is a question without a preset – unanswered it is refused', async () => {
    const user = userEvent.setup();
    const { network } = open({ 'GET /tax-status': json({ current: null, periods: [] }) });
    await user.click(await screen.findByRole('button', { name: 'Steuerstatus festlegen' }));
    const dialog = await screen.findByRole('dialog');
    const income = within(dialog).getByRole('radiogroup', { name: /Einkunftsart/ });
    expect(within(income).getByRole('radio', { name: /Gewerbebetrieb/ })).not.toBeChecked();
    expect(within(income).getByRole('radio', { name: /Selbständige Arbeit/ })).not.toBeChecked();
    await user.type(within(dialog).getByLabelText(/Gilt ab/), '01.03.2024');
    await user.type(within(dialog).getByLabelText(/Grund/), 'Gründung');
    await user.click(within(dialog).getByRole('button', { name: 'Steuerstatus speichern' }));
    expect(await within(dialog).findByText('Wähle die Einkunftsart.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('shows Regelbesteuerung locked as not available yet', async () => {
    const user = userEvent.setup();
    open({ 'GET /tax-status': json({ current: null, periods: [] }) });
    await user.click(await screen.findByRole('button', { name: 'Steuerstatus festlegen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /Regelbesteuerung/ })).toBeDisabled();
    expect(within(dialog).getByText('Noch nicht verfügbar.')).toBeInTheDocument();
  });

  it('sends the new entry and closes the dialog', async () => {
    const user = userEvent.setup();
    const { network } = open({
      'GET /tax-status': json({ current: null, periods: [] }),
      'POST /tax-status': json(corrected, 201),
    });
    await user.click(await screen.findByRole('button', { name: 'Steuerstatus festlegen' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Gilt ab/), '01.03.2024');
    await user.click(within(dialog).getByRole('radio', { name: /Selbständige Arbeit/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Gründungsjahr/ }));
    await user.type(within(dialog).getByLabelText(/Grund/), 'Gründung');
    await user.click(within(dialog).getByRole('button', { name: 'Steuerstatus speichern' }));
    await waitFor(() => {
      expect(network.calls.find((call) => call.method === 'POST')?.body).toEqual({
        validFrom: '2024-03-01',
        regime: 'small_business',
        isFoundingYear: true,
        incomeType: 'freelance',
        reason: 'Gründung',
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('TAX_REGIME_NOT_AVAILABLE from the server becomes a notice in the dialog', async () => {
    const user = userEvent.setup();
    open({
      'GET /tax-status': json({ current: null, periods: [] }),
      'POST /tax-status': apiFailure(422, 'TAX_REGIME_NOT_AVAILABLE'),
    });
    await user.click(await screen.findByRole('button', { name: 'Steuerstatus festlegen' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Gilt ab/), '01.03.2024');
    await user.click(within(dialog).getByRole('radio', { name: /Selbständige Arbeit/ }));
    await user.type(within(dialog).getByLabelText(/Grund/), 'Test');
    await user.click(within(dialog).getByRole('button', { name: 'Steuerstatus speichern' }));
    expect(
      await within(dialog).findByText('Regelbesteuerung ist noch nicht verfügbar.'),
    ).toBeInTheDocument();
  });
});
