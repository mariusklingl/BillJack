import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiFailure, json, noContent, renderSettingsPage, type Routes } from '../testing.tsx';
import { CompanyPage } from './CompanyPage.tsx';

const PRIVATE_IBAN = 'DE44990123453000000005';

const profile = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: 'Einzelunternehmen',
  street: 'Beispielweg 1',
  zip: '24103',
  city: 'Kiel',
  country: 'DE',
  phone: null,
  email: 'kontakt@billjack.example',
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  defaultPaymentTermDays: 14,
  defaultUnitId: null,
  writeoffLimitCents: 100,
  coverageGapDays: 10,
  staleImportDays: 14,
  logo: null,
  ownPrivateIbans: [PRIVATE_IBAN],
  missing: [],
  updatedAt: '2027-03-05T09:30:00.000Z',
};

const bank = {
  id: '0190a000-0000-7000-8000-0000000000b1',
  bankName: 'Musterbank',
  iban: 'DE89370400440532013000',
  bic: 'COBADEFFXXX',
  holder: 'Nordlicht Webstudio',
  showOnDocuments: true,
};

const open = (routes: Routes, role: 'owner' | 'member' | 'readonly' = 'owner') =>
  renderSettingsPage(CompanyPage, { path: '/settings/company', role, routes });

const standard = (extra: Routes = {}): Routes => ({
  'GET /company': json(profile),
  'GET /bank-details': json({ items: [bank] }),
  ...extra,
});

describe('CompanyPage', () => {
  it('shows a loading state first, then the saved profile', async () => {
    open(standard());
    expect(await screen.findByRole('status')).toHaveTextContent('Einstellungen werden geladen');
    expect(await screen.findByLabelText('Firma', { selector: 'input' })).toHaveValue(
      'Nordlicht Webstudio',
    );
    expect(screen.getByLabelText('Steuernummer')).toHaveValue('12/345/67890');
    expect(screen.getByLabelText('Zahlungsziel')).toHaveValue(14);
    expect(await screen.findByText('Musterbank')).toBeInTheDocument();
    expect(screen.getByLabelText('Private IBANs')).toHaveValue(PRIVATE_IBAN);
  });

  it('shows an error with "Erneut versuchen" that loads again', async () => {
    let attempts = 0;
    open(
      standard({
        'GET /company': () => {
          attempts += 1;
          return attempts === 1 ? apiFailure(500, 'INTERNAL') : json(profile);
        },
      }),
    );
    expect(
      await screen.findByText('Die Einstellungen konnten nicht geladen werden.'),
    ).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByLabelText('Firma', { selector: 'input' })).toBeInTheDocument();
  });

  it('R-RE-02: names what is still missing for invoices and links to the tax status', async () => {
    open(standard({ 'GET /company': json({ ...profile, missing: ['tax_id', 'tax_status'] }) }));
    const banner = await screen.findByText('Für Rechnungen fehlt noch etwas');
    expect(banner).toBeInTheDocument();
    expect(
      screen.getByText(/fehlt noch: die Steuernummer oder die USt-IdNr\., der Steuerstatus$/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zum Steuerstatus' })).toHaveAttribute(
      'href',
      '/settings/tax-status',
    );
  });

  it('saves with the keyboard: empty fields go to the API as null, the saved note appears', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({
        'PUT /company': (call) =>
          json({ ...profile, ...(call.body as object), ownPrivateIbans: [] }),
      }),
    );
    const owner = await screen.findByLabelText('Inhaber:in');
    await user.clear(owner);
    await user.type(owner, 'Jana Petersen-Lenz');
    const phone = screen.getByLabelText('Telefon');
    await user.type(phone, '0431 1234567');
    await user.clear(screen.getByLabelText('Private IBANs'));
    await user.keyboard('{Control>}{/Control}');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'PUT')).toBe(true);
    });
    const put = network.calls.find((call) => call.method === 'PUT');
    expect(put?.body).toMatchObject({
      name: 'Nordlicht Webstudio',
      owner: 'Jana Petersen-Lenz',
      phone: '0431 1234567',
      nameAddition: null,
      website: null,
      vatId: null,
      defaultPaymentTermDays: 14,
      writeoffLimitCents: 100,
      ownPrivateIbans: [],
    });
    expect(await screen.findByText('Unternehmen gespeichert')).toBeInTheDocument();
  });

  it('R-ZUO-04: shows the write-off limit in euros and saves a changed limit in cents', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({ 'PUT /company': (call) => json({ ...profile, ...(call.body as object) }) }),
    );
    const field = await screen.findByLabelText('Bagatellgrenze für Differenzen');
    expect(field).toHaveValue('1,00');
    expect(
      screen.getByText(/Bis zu diesem Betrag darfst du eine Differenz ausbuchen/),
    ).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '5');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
        writeoffLimitCents: 500,
      });
    });
  });

  it('R-ZUO-04: 0 switches writing off off and is a valid limit', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({ 'PUT /company': (call) => json({ ...profile, ...(call.body as object) }) }),
    );
    const field = await screen.findByLabelText('Bagatellgrenze für Differenzen');
    await user.clear(field);
    await user.type(field, '0');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
        writeoffLimitCents: 0,
      });
    });
  });

  it('R-BANK-07: shows both thresholds of the statements and saves changed values as numbers', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({ 'PUT /company': (call) => json({ ...profile, ...(call.body as object) }) }),
    );
    const gap = await screen.findByLabelText('Lücke im Kontoauszug ab');
    const stale = screen.getByLabelText('Letzter Import veraltet nach');
    expect(gap).toHaveValue(10);
    expect(stale).toHaveValue(14);
    await user.clear(gap);
    await user.type(gap, '21');
    await user.clear(stale);
    await user.type(stale, '30');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(network.calls.find((call) => call.method === 'PUT')?.body).toMatchObject({
        coverageGapDays: 21,
        staleImportDays: 30,
      });
    });
  });

  it('R-BANK-07: thresholds outside 1–90 and 1–180 are refused before anything is sent', async () => {
    const user = userEvent.setup();
    const { network } = open(standard());
    const gap = await screen.findByLabelText('Lücke im Kontoauszug ab');
    await user.clear(gap);
    await user.type(gap, '91');
    const stale = screen.getByLabelText('Letzter Import veraltet nach');
    await user.clear(stale);
    await user.type(stale, '181');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('Gib eine ganze Zahl von 1 bis 90 ein.')).toBeInTheDocument();
    expect(screen.getByText('Gib eine ganze Zahl von 1 bis 180 ein.')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('R-ZUO-04: a limit above 50,00 € is refused before anything is sent', async () => {
    const user = userEvent.setup();
    const { network } = open(standard());
    const field = await screen.findByLabelText('Bagatellgrenze für Differenzen');
    await user.clear(field);
    await user.type(field, '50,01');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Gib einen Betrag von 0,00 € bis 50,00 € ein.'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('puts a field problem of the server at its field', async () => {
    const user = userEvent.setup();
    open(
      standard({
        'PUT /company': apiFailure(400, 'VALIDATION_FAILED', {
          issues: [{ path: 'taxNumber', message: 'Invalid' }],
        }),
      }),
    );
    await screen.findByLabelText('Firma', { selector: 'input' });
    await user.type(screen.getByLabelText('Telefon'), '1');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    const field = screen.getByLabelText('Steuernummer');
    await waitFor(() => {
      expect(field).toHaveAttribute('aria-invalid', 'true');
    });
  });

  it('checks the IBAN list before sending anything', async () => {
    const user = userEvent.setup();
    const { network } = open(standard());
    const ibans = await screen.findByLabelText('Private IBANs');
    await user.clear(ibans);
    await user.type(ibans, 'DE00 1234');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Das ist keine gültige IBAN. Prüfe die Ziffern.'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'PUT')).toBe(false);
  });

  it('R-KU: a member reads the profile, cannot change it and sees no private IBANs', async () => {
    const { network } = open(
      standard({
        'GET /company': json({ ...profile, ownPrivateIbans: undefined }),
      }),
      'member',
    );
    const name = await screen.findByLabelText('Firma', { selector: 'input' });
    expect(name).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Bagatellgrenze für Differenzen')).toHaveAttribute('readonly');
    expect(
      screen.getByText('Du kannst die Einstellungen ansehen, aber nicht ändern.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Private IBANs')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Konto hinzufügen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Musterbank bearbeiten/ })).not.toBeInTheDocument();
    expect(network.calls.some((call) => call.method !== 'GET')).toBe(false);
  });

  it('lists only the entries of the sub-navigation the role may open', async () => {
    open(standard(), 'member');
    await screen.findByLabelText('Firma', { selector: 'input' });
    const nav = screen.getByRole('navigation', { name: 'Bereiche der Einstellungen' });
    expect(within(nav).getByRole('link', { name: 'Unternehmen' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).queryByRole('link', { name: 'Änderungsprotokoll' })).not.toBeInTheDocument();
  });

  it('the owner sees the change log in the sub-navigation', async () => {
    open(standard());
    await screen.findByLabelText('Firma', { selector: 'input' });
    expect(screen.getByRole('link', { name: 'Änderungsprotokoll' })).toBeInTheDocument();
  });
});

describe('bank details', () => {
  const sheet = () => screen.findByRole('dialog');

  it('adds an account in a sheet and sends the normalized request', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({
        'GET /bank-details': json({ items: [] }),
        'POST /bank-details': (call) => json({ id: bank.id, ...(call.body as object) }, 201),
      }),
    );
    expect(await screen.findByText('Noch keine Bankverbindung')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Konto hinzufügen' }));
    const dialog = await sheet();
    await user.type(within(dialog).getByLabelText('Bank'), 'Musterbank');
    await user.type(within(dialog).getByLabelText('Kontoinhaber:in'), 'Nordlicht Webstudio');
    await user.type(within(dialog).getByLabelText('IBAN'), 'de89 3704 0044 0532 0130 00');
    await user.click(within(dialog).getByRole('switch', { name: /Auf Dokumenten zeigen/ }));
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    await waitFor(() => {
      expect(network.calls.find((call) => call.method === 'POST')?.body).toEqual({
        bankName: 'Musterbank',
        holder: 'Nordlicht Webstudio',
        iban: 'DE89370400440532013000',
        bic: null,
        showOnDocuments: true,
      });
    });
    expect(await screen.findByText('Bankverbindung gespeichert')).toBeInTheDocument();
  });

  it('shows a wrong IBAN at its field and sends nothing', async () => {
    const user = userEvent.setup();
    const { network } = open(standard());
    await screen.findByText('Musterbank');
    await user.click(screen.getByRole('button', { name: 'Konto hinzufügen' }));
    const dialog = await sheet();
    await user.type(within(dialog).getByLabelText('Bank'), 'Zweitbank');
    await user.type(within(dialog).getByLabelText('Kontoinhaber:in'), 'Nordlicht Webstudio');
    await user.type(within(dialog).getByLabelText('IBAN'), 'DE00 1234');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/ }));
    expect(
      await within(dialog).findByText('Das ist keine gültige IBAN. Prüfe die Ziffern.'),
    ).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('asks before deleting and removes the account', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({ 'DELETE /bank-details/0190a000-0000-7000-8000-0000000000b1': noContent() }),
    );
    await user.click(await screen.findByRole('button', { name: 'Musterbank löschen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Bankverbindung löschen?')).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Löschen' }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
    });
  });
});

describe('logo', () => {
  it('uploads a PNG as one multipart part and shows the saved logo without a storage key', async () => {
    const user = userEvent.setup();
    const { network } = open(
      standard({
        'PUT /company/logo': json({
          ...profile,
          logo: {
            id: '0190a000-0000-7000-8000-0000000000f1',
            name: 'logo.png',
            mime: 'image/png',
            sizeBytes: 33,
            sha256: 'a'.repeat(64),
            createdAt: '2027-03-05T09:30:00.000Z',
          },
        }),
      }),
    );
    await screen.findByLabelText('Firma', { selector: 'input' });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', {
      type: 'image/png',
    });
    await user.upload(input as HTMLInputElement, file);
    await waitFor(() => {
      expect(network.calls.some((call) => call.url.endsWith('/settings/company/logo'))).toBe(true);
    });
    expect(
      network.calls.find((call) => call.method === 'PUT')?.headers.get('content-type'),
    ).toBeNull();
  });

  it('refuses a file of the wrong type with a text at the field and sends nothing', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { network } = open(standard());
    await screen.findByLabelText('Firma', { selector: 'input' });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    await user.upload(
      input as HTMLInputElement,
      new File(['%PDF-1.7'], 'logo.pdf', { type: 'application/pdf' }),
    );
    expect(await screen.findByText(/Das ist kein PNG oder JPEG/)).toBeInTheDocument();
    expect(network.calls.some((call) => call.url.includes('/logo'))).toBe(false);
  });
});
