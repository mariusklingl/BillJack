import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  asset,
  backend,
  callsTo,
  ID,
  json,
  prefill,
  register,
  renderAssets,
} from './assets-test-kit.tsx';

const TAX_ADVICE = /du solltest|wir empfehlen|empfehlung|steuerlich sinnvoll|spar(e|st) steuern/i;

describe('AssetsPage (register)', () => {
  it('shows the assets of the year with book values and totals', async () => {
    await renderAssets('/assets?year=2027');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Anlageverzeichnis 2027' }),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Anlagegüter des Jahres' });
    expect(within(table).getByText('Notebook 14 Zoll')).toBeInTheDocument();
    expect(within(table).getAllByText('1.250,00 €').length).toBeGreaterThan(0);
    expect(within(table).getAllByText('750,00 €').length).toBeGreaterThan(0);
    expect(within(table).getByText('Summe')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Als PDF' })).toHaveAttribute(
      'href',
      '/api/v1/assets/register/pdf?year=2027',
    );
    expect(document.body.textContent).not.toMatch(TAX_ADVICE);
  });

  it('R-AFA-02 "Jetzt buchen" books what is still open for the year', async () => {
    const network = backend({
      write: (call, path) =>
        path === '/api/v1/assets/depreciation/book'
          ? json({ taxYear: 2027, bookings: 1, amountCents: 500_00 })
          : undefined,
    });
    await renderAssets('/assets?year=2027', network);
    expect(
      await screen.findByText(/Abschreibung von 1 Anlagegut ist für 2027 noch nicht gebucht/),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Jetzt buchen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /depreciation\/book$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /depreciation\/book$/)[0]?.body).toEqual({ year: 2027 });
    expect(await screen.findByText('1 Abschreibung gebucht.')).toBeInTheDocument();
  });

  it('read-only members see what is open but cannot book', async () => {
    await renderAssets('/assets?year=2027', backend({ role: 'readonly' }));
    expect(await screen.findByText(/noch nicht gebucht/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Jetzt buchen' })).not.toBeInTheDocument();
  });

  it('a locked year says so and offers no booking', async () => {
    await renderAssets(
      '/assets?year=2026',
      backend({
        register: () =>
          json(
            register({ taxYear: 2026, locked: true, pending: { assetCount: 0, amountCents: 0 } }),
          ),
      }),
    );
    expect(await screen.findByText(/2026 ist abgeschlossen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Jetzt buchen' })).not.toBeInTheDocument();
  });

  it('an empty year explains where assets come from', async () => {
    await renderAssets(
      '/assets?year=2027',
      backend({
        register: () =>
          json(
            register({
              rows: [],
              totals: {
                bookValueStartCents: 0,
                additionCents: 0,
                depreciationCents: 0,
                disposalBookValueCents: 0,
                bookValueEndCents: 0,
              },
              pending: { assetCount: 0, amountCents: 0 },
            }),
          ),
      }),
    );
    expect(await screen.findByText('Keine Anlagegüter in diesem Jahr')).toBeInTheDocument();
  });
});

describe('AssetPage (detail)', () => {
  it('shows the schedule with booked and open years', async () => {
    await renderAssets(`/assets/${ID.asset}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Notebook 14 Zoll' }),
    ).toBeInTheDocument();
    const schedule = screen.getByRole('table', { name: 'Abschreibung je Jahr' });
    expect(within(schedule).getByText('2026')).toBeInTheDocument();
    expect(within(schedule).getByText(/offen: 500,00 €/)).toBeInTheDocument();
    expect(screen.getAllByText('linear, 36 Monate').length).toBeGreaterThan(0);
  });

  it('R-AFA-03 a disposal sends day and proceeds and explains how proceeds are booked', async () => {
    const network = backend({
      write: (call, path) =>
        path === `/api/v1/assets/${ID.asset}/dispose`
          ? json(
              asset({
                disposal: {
                  kind: 'sale',
                  disposedOn: '2027-03-01',
                  invoiceId: null,
                  proceedsCents: 400_00,
                  bookValueCents: 1125_00,
                  note: null,
                },
              }),
            )
          : undefined,
    });
    await renderAssets(`/assets/${ID.asset}`, network);
    await userEvent.click(await screen.findByRole('button', { name: 'Abgang erfassen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Verkauf von Anlagevermögen/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Tag des Abgangs/), '01.03.2027');
    const proceeds = within(dialog).getByLabelText(/Erlös/);
    await userEvent.clear(proceeds);
    await userEvent.type(proceeds, '400');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abgang buchen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /dispose$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /dispose$/)[0]?.body).toEqual({
      kind: 'sale',
      disposedOn: '2027-03-01',
      proceedsCents: 400_00,
      invoiceId: null,
      zeroValueConfirmed: false,
      note: null,
    });
  });

  it('R-EUR-03 a sale names the invoice it was sold with', async () => {
    const network = backend({
      write: (call, path) =>
        path === `/api/v1/assets/${ID.asset}/dispose` ? json(asset()) : undefined,
    });
    await renderAssets(`/assets/${ID.asset}`, network);
    await userEvent.click(await screen.findByRole('button', { name: 'Abgang erfassen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/nicht zum Gesamtumsatz/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Tag des Abgangs/), '27.02.2027');
    const proceeds = within(dialog).getByLabelText(/Erlös/);
    await userEvent.clear(proceeds);
    await userEvent.type(proceeds, '400');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Rechnung des Verkaufs/ }));
    await userEvent.click(await screen.findByRole('option', { name: /RE-2027-0007/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abgang buchen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /dispose$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /dispose$/)[0]?.body).toMatchObject({
      kind: 'sale',
      proceedsCents: 400_00,
      invoiceId: ID.saleInvoice,
    });
  });

  it('R-AFA-03 a withdrawal asks for the value; 0 € only confirmed and with a reason', async () => {
    const network = backend({
      write: (call, path) =>
        path === `/api/v1/assets/${ID.asset}/dispose` ? json(asset()) : undefined,
    });
    await renderAssets(`/assets/${ID.asset}`, network);
    await userEvent.click(await screen.findByRole('button', { name: 'Abgang erfassen' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Wie ist es abgegangen/ }));
    await userEvent.click(
      await screen.findByRole('option', { name: 'Ins Privatvermögen übernommen' }),
    );
    expect(within(dialog).getByText(/zählt als Betriebseinnahme/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Tag des Abgangs/), '01.03.2027');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abgang buchen' }));
    expect(
      await within(dialog).findByText('Gib den Wert ein oder bestätige, dass er 0 € ist.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Schreib dazu, warum der Wert 0 € ist.')).toBeInTheDocument();
    expect(callsTo(network, 'POST', /dispose$/)).toHaveLength(0);
    const value = within(dialog).getByLabelText(/Wert am Tag der Entnahme/);
    await userEvent.clear(value);
    await userEvent.type(value, '300');
    await userEvent.tab();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abgang buchen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /dispose$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /dispose$/)[0]?.body).toEqual({
      kind: 'withdrawal',
      disposedOn: '2027-03-01',
      proceedsCents: 300_00,
      invoiceId: null,
      zeroValueConfirmed: false,
      note: null,
    });
  });

  it('a refusal for a locked year is shown with the year', async () => {
    const network = backend({
      write: (call, path) =>
        path === `/api/v1/assets/${ID.asset}` && call.method === 'PUT'
          ? apiFailure(409, 'ASSET_YEAR_LOCKED', { taxYear: 2026 })
          : undefined,
    });
    await renderAssets(`/assets/${ID.asset}`, network);
    await userEvent.click(await screen.findByRole('button', { name: 'Bearbeiten' }));
    const dialog = await screen.findByRole('alertdialog');
    const life = within(dialog).getByLabelText(/Nutzungsdauer in Monaten/);
    await userEvent.clear(life);
    await userEvent.type(life, '60');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Das Jahr 2026 ist abgeschlossen – dort ändert sich nichts mehr.'),
    ).toBeInTheDocument();
    expect(callsTo(network, 'PUT', /assets\//)[0]?.body).toMatchObject({ usefulLifeMonths: 60 });
  });
});

describe('NewAssetPage (from a receipt item)', () => {
  it('R-AFA-01 starts from the prefill, shows the limit hint and creates the asset', async () => {
    const network = backend({
      write: (call, path) => (path === '/api/v1/assets' ? json(asset(), 201) : undefined),
    });
    await renderAssets(`/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`, network);
    expect(
      await screen.findByText(/über 800 € wird es über die Nutzungsdauer/),
    ).toBeInTheDocument();
    const life = screen.getByLabelText(/Nutzungsdauer in Monaten/);
    await userEvent.type(life, '36');
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /^\/api\/v1\/assets$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /^\/api\/v1\/assets$/)[0]?.body).toEqual({
      receiptId: ID.receipt,
      receiptItemId: ID.item,
      name: 'Notebook 14 Zoll',
      acquiredOn: '2026-07-14',
      method: 'linear',
      usefulLifeMonths: 36,
      categoryId: ID.hardware,
      note: null,
      lowValueConfirmed: false,
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Notebook 14 Zoll' }),
    ).toBeInTheDocument();
  });

  it('a linear method without a useful life is not sent', async () => {
    const network = backend();
    await renderAssets(`/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`, network);
    await userEvent.click(await screen.findByRole('button', { name: 'Anlegen' }));
    expect(await screen.findByText('Bitte eine Zahl von 1 bis 1200 eingeben.')).toBeInTheDocument();
    expect(callsTo(network, 'POST', /assets$/)).toHaveLength(0);
  });

  it('R-BEL-08 without stated tax the gross is compared – a hint, never a block', async () => {
    await renderAssets(
      `/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`,
      backend({
        prefill: () =>
          json(
            prefill({
              inputTaxCents: null,
              classification: { netCents: 700_00, netBasis: 'gross', class: 'low_value' },
              suggestedMethod: 'gwg',
            }),
          ),
      }),
    );
    expect(await screen.findByText(/bis 800 € darf es als geringwertiges/)).toBeInTheDocument();
    expect(screen.getByText(/Der Beleg nennt keine Umsatzsteuer/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
    });
  });

  it('R-BEL-08 above 800 € net the immediate write-off is named as not possible', async () => {
    const user = userEvent.setup();
    await renderAssets(`/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`);
    const method = await screen.findByRole('combobox', { name: /Abschreibung/ });
    await user.click(method);
    await user.click(
      await screen.findByRole('option', { name: 'Geringwertiges Wirtschaftsgut (sofort)' }),
    );
    expect(
      await screen.findByText(/Über 800 € netto ist das kein geringwertiges Wirtschaftsgut/),
    ).toBeInTheDocument();
  });

  it('R-BEL-08 without stated tax between 800 € and 952 € gross the gwg needs a confirmation', async () => {
    const network = backend({
      prefill: () =>
        json(
          prefill({
            costCents: 900_00,
            inputTaxCents: null,
            classification: { netCents: 900_00, netBasis: 'gross', class: 'asset' },
            suggestedMethod: 'linear',
          }),
        ),
      write: (call, path) => (path === '/api/v1/assets' ? json(asset(), 201) : undefined),
    });
    const user = userEvent.setup();
    await renderAssets(`/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`, network);
    await user.click(await screen.findByRole('combobox', { name: /Abschreibung/ }));
    await user.click(
      await screen.findByRole('option', { name: 'Geringwertiges Wirtschaftsgut (sofort)' }),
    );
    const confirm = await screen.findByRole('checkbox', {
      name: /Der Preis enthält Umsatzsteuer/,
    });
    await user.click(confirm);
    await user.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /^\/api\/v1\/assets$/)).toHaveLength(1);
    });
    expect(callsTo(network, 'POST', /^\/api\/v1\/assets$/)[0]?.body).toMatchObject({
      method: 'gwg',
      usefulLifeMonths: null,
      lowValueConfirmed: true,
    });
  });

  it('R-BEL-08 a refusal above the limit names the net value and the allowed treatment', async () => {
    const network = backend({
      prefill: () => json(prefill({ suggestedMethod: 'gwg' })),
      write: (call, path) =>
        path === '/api/v1/assets'
          ? apiFailure(409, 'ASSET_LOW_VALUE_LIMIT', {
              reason: 'above_limit',
              netCents: 1260_50,
              netBasis: 'stated',
              limitCents: 800_00,
            })
          : undefined,
    });
    await renderAssets(`/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`, network);
    await userEvent.click(await screen.findByRole('button', { name: 'Anlegen' }));
    expect(
      await screen.findByText(/Sofort abschreiben geht nur bis 800 € netto \(hier 1\.260,50 €\)/),
    ).toBeInTheDocument();
  });

  it('an item that already is an asset leads to it', async () => {
    await renderAssets(
      `/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`,
      backend({ prefill: () => json(prefill({ assetId: ID.asset })) }),
    );
    expect(await screen.findByRole('link', { name: 'Anlagegut öffnen' })).toHaveAttribute(
      'href',
      `/assets/${ID.asset}`,
    );
  });
});

describe('ReceiptAssetsCard (RCP-16 in the receipt detail)', () => {
  it('offers "Als Anlagegut führen" only for items above the limit of work equipment', async () => {
    await renderAssets(`/receipts/${ID.receipt}`);
    const link = await screen.findByRole('link', { name: 'Als Anlagegut führen' });
    expect(link).toHaveAttribute(
      'href',
      `/assets/new?receiptId=${ID.receipt}&receiptItemId=${ID.item}`,
    );
    expect(screen.getAllByRole('link', { name: 'Als Anlagegut führen' })).toHaveLength(1);
  });

  it('an item that is an asset links to it', async () => {
    await renderAssets(`/receipts/${ID.receipt}`, backend({ receiptAssets: [asset()] }));
    expect(
      await screen.findByRole('link', { name: 'Anlagegut: Notebook 14 Zoll' }),
    ).toHaveAttribute('href', `/assets/${ID.asset}`);
    expect(screen.queryByRole('link', { name: 'Als Anlagegut führen' })).not.toBeInTheDocument();
  });

  it('read-only members get no action', async () => {
    await renderAssets(`/receipts/${ID.receipt}`, backend({ role: 'readonly' }));
    expect(await screen.findByText('Anlagegüter')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Als Anlagegut führen' })).not.toBeInTheDocument();
  });
});
