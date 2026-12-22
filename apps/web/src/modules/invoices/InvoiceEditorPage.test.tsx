import { calculateInvoice, formatMoney } from '@billjack/domain';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  contentOfCall,
  draftInvoice,
  finalizedInvoice,
  ID,
  json,
  putCalls,
  renderInvoices,
  sonnenkornDefaults,
  albersDefaults,
} from './invoices-test-kit.tsx';

const EDIT = `/invoices/${ID.draft}/edit`;
const emptyDraft = {
  ...draftInvoice,
  contactId: null,
  recipient: null,
  paymentTermDays: null,
  items: [],
};

const lastContent = (network: ReturnType<typeof backend>) => {
  const call = putCalls(network).at(-1);
  if (!call) throw new Error('no save yet');
  return contentOfCall(call);
};

describe('InvoiceEditorPage – recipient (INV-03, R-KU-10)', () => {
  it('copies address, payment term and place of supply of a picked contact', async () => {
    const user = userEvent.setup();
    const network = backend({ invoices: [emptyDraft] });
    await renderInvoices(EDIT, network);
    await user.click(await screen.findByRole('combobox', { name: 'Kontakt' }));
    await user.click(await screen.findByRole('option', { name: /Bäckerei Sonnenkorn/ }));
    await waitFor(() => {
      expect(screen.getByLabelText('Zahlungsziel in Tagen')).toHaveValue('30');
    });
    await waitFor(() => {
      expect(putCalls(network).length).toBeGreaterThan(0);
    });
    const content = lastContent(network);
    expect(content.contactId).toBe(ID.sonnenkorn);
    expect(content.recipient?.addressLines).toEqual(['Marktgasse 3', '24103 Kiel']);
    expect(content.paymentTermDays).toBe(30);
    expect(content.placeOfSupply).toBe('DE');
  });

  it('R-MAHN-01: a private customer puts the notice of § 286 BGB into the footer, a business takes it out', async () => {
    const notice = 'Wird der Rechnungsbetrag nicht binnen 30 Tagen bezahlt … (§ 286 Abs. 3 BGB).';
    const user = userEvent.setup();
    const network = backend({
      invoices: [{ ...emptyDraft, footerText: 'Vielen Dank.' }],
      defaults: {
        [ID.sonnenkorn]: {
          ...sonnenkornDefaults,
          consumerNotice: { text: notice, applies: false },
        },
        [ID.albers]: { ...albersDefaults, consumerNotice: { text: notice, applies: true } },
      },
    });
    await renderInvoices(EDIT, network);
    await user.click(await screen.findByRole('combobox', { name: 'Kontakt' }));
    await user.click(await screen.findByRole('option', { name: /Praxis Dr. Albers/ }));
    await waitFor(() => {
      expect(lastContent(network).footerText).toBe(`Vielen Dank.\n\n${notice}`);
    });
    await user.click(screen.getByRole('combobox', { name: 'Kontakt' }));
    await user.click(await screen.findByRole('option', { name: /Bäckerei Sonnenkorn/ }));
    await waitFor(() => {
      expect(lastContent(network).footerText).toBe('Vielen Dank.');
    });
  });

  it('keeps an edited address and asks before a contact switch replaces it', async () => {
    const user = userEvent.setup();
    const network = backend({ invoices: [draftInvoice] });
    await renderInvoices(EDIT, network);
    await user.click(await screen.findByRole('button', { name: 'Anschrift bearbeiten' }));
    const dialog = await screen.findByRole('dialog', { name: 'Anschrift in dieser Rechnung' });
    const lines = within(dialog).getByLabelText('Anschrift (eine Zeile je Angabe)');
    await user.clear(lines);
    await user.type(lines, 'Hafenstraße 9{enter}24103 Kiel');
    await user.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => {
      expect(lastContent(network).recipient?.addressLines).toEqual(['Hafenstraße 9', '24103 Kiel']);
    });

    await user.click(screen.getByRole('combobox', { name: 'Kontakt' }));
    await user.click(await screen.findByRole('option', { name: /Praxis Dr. Albers/ }));
    const ask = await screen.findByRole('alertdialog', { name: 'Anschrift ersetzen?' });
    await user.click(within(ask).getByRole('button', { name: 'Anschrift behalten' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(lastContent(network).contactId).toBe(ID.sonnenkorn);
    expect(lastContent(network).recipient?.addressLines[0]).toBe('Hafenstraße 9');
  });
});

describe('InvoiceEditorPage – amounts (R-GELD-02, R-GELD-03)', () => {
  const discounted = {
    ...draftInvoice,
    items: [
      {
        ...draftInvoice.items[0]!,
        name: 'Pflege',
        quantityMilli: 3000,
        unitPriceCents: 8500,
        discount: { type: 'percent' as const, basisPoints: 750 },
      },
    ],
  };
  const total = (quantityMilli: number) =>
    formatMoney(
      calculateInvoice(
        [{ quantityMilli, unitPriceCents: 8500, discount: { type: 'percent', basisPoints: 750 } }],
        null,
        'small_business',
      ).grossCents,
    );

  it('shows what calculateInvoice says: 3 × 85,00 € with 7,5 % discount', async () => {
    await renderInvoices(EDIT, backend({ invoices: [discounted] }));
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    expect(total(3000).replace(/\s/g, ' ')).toBe('235,87 €');
    await waitFor(() => {
      expect(table.textContent.replace(/\s/g, ' ')).toContain(total(3000).replace(/\s/g, ' '));
    });
  });

  it('recalculates when the quantity changes', async () => {
    const user = userEvent.setup();
    await renderInvoices(EDIT, backend({ invoices: [discounted] }));
    const table = (await screen.findAllByRole('table'))[0] as HTMLElement;
    const quantity = within(table).getByRole('textbox', { name: /Menge/ });
    await user.clear(quantity);
    await user.type(quantity, '4');
    await waitFor(() => {
      expect(table.textContent.replace(/\s/g, ' ')).toContain(total(4000).replace(/\s/g, ' '));
    });
  });
});

describe('InvoiceEditorPage – texts (R-KU-08)', () => {
  it('reports a tax statement at the field, and does not report the §19 sentence', async () => {
    const user = userEvent.setup();
    await renderInvoices(EDIT, backend({ invoices: [draftInvoice] }));
    const header = await screen.findByLabelText('Kopftext');
    await user.type(header, 'Preis zzgl. 19 % MwSt.');
    expect(await screen.findByText(/sieht nach einem Steuerausweis aus/)).toBeInTheDocument();
    await user.clear(header);
    await user.type(header, 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.');
    await waitFor(() => {
      expect(screen.queryByText(/sieht nach einem Steuerausweis aus/)).toBeNull();
    });
  });
});

describe('InvoiceEditorPage – preview (R-KU-02, R-KU-10)', () => {
  it('shows the §19 notice and no tax amount', async () => {
    await renderInvoices(EDIT, backend({ invoices: [draftInvoice] }));
    const sheet = await screen.findByRole('article');
    expect(within(sheet).getByText(/Gemäß § 19 UStG/)).toBeInTheDocument();
    expect(within(sheet).queryByText(/MwSt|Umsatzsteuer \d/)).toBeNull();
    expect(within(sheet).getByText('Rechnung (Entwurf)')).toBeInTheDocument();
  });

  it('shows the EU notice and the customer VAT ID for an EU company', async () => {
    const eu = {
      ...draftInvoice,
      placeOfSupply: 'EU_B2B' as const,
      recipient: { ...draftInvoice.recipient!, country: 'AT', vatId: 'ATU12345678' },
    };
    await renderInvoices(EDIT, backend({ invoices: [eu] }));
    const sheet = await screen.findByRole('article');
    expect(within(sheet).getByText(/ATU12345678/)).toBeInTheDocument();
    expect(
      within(sheet).getByText(/Steuerschuldnerschaft des Leistungsempfängers/i),
    ).toBeInTheDocument();
  });
});

describe('InvoiceEditorPage – autosave (INV-09)', () => {
  it('saves one request at a time with ascending revisions', async () => {
    const user = userEvent.setup({ delay: 12 });
    let running = 0;
    let overlap = false;
    let revision = draftInvoice.revision;
    const network = backend({
      invoices: [draftInvoice],
      put: async (call, stored, content) => {
        running += 1;
        if (running > 1) overlap = true;
        // The answer takes a while: later changes must wait for it.
        await new Promise((resolve) => setTimeout(resolve, 30));
        running -= 1;
        const body = call.body as { revision: number };
        if (body.revision !== revision) return apiFailure(409, 'INVOICE_DRAFT_STALE');
        revision += 1;
        return json({ ...stored, revision, subject: content.subject });
      },
    });
    await renderInvoices(EDIT, network, 5);
    const subject = await screen.findByLabelText(/^Betreff/);
    await user.clear(subject);
    await user.type(subject, 'Neuer Betreff');
    await waitFor(() => {
      expect(screen.getByText(/Entwurf gespeichert/)).toBeInTheDocument();
    });
    expect(overlap).toBe(false);
    const revisions = putCalls(network).map((call) => (call.body as { revision: number }).revision);
    expect(revisions.length).toBeGreaterThan(1);
    expect(revisions).toEqual(revisions.map((_, index) => draftInvoice.revision + index));
    expect(lastContent(network).subject).toBe('Neuer Betreff');
  });

  it('does not overwrite after INVOICE_DRAFT_STALE and offers to reload', async () => {
    const user = userEvent.setup();
    const network = backend({
      invoices: [draftInvoice],
      put: () => apiFailure(409, 'INVOICE_DRAFT_STALE'),
    });
    await renderInvoices(EDIT, network, 5);
    const subject = await screen.findByLabelText(/^Betreff/);
    await user.type(subject, ' neu');
    expect(await screen.findByText('Der Entwurf wurde woanders geändert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Neu laden' })).toBeInTheDocument();
    const count = putCalls(network).length;
    await user.type(subject, ' noch mehr');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(putCalls(network).length).toBe(count);
  });

  it('keeps the input after a network error and saves again on retry', async () => {
    const user = userEvent.setup();
    let fail = true;
    const network = backend({
      invoices: [draftInvoice],
      put: (_call, stored, content) =>
        fail
          ? apiFailure(503, 'UNAVAILABLE')
          : json({ ...stored, revision: stored.revision + 1, subject: content.subject }),
    });
    await renderInvoices(EDIT, network, 5);
    const subject = await screen.findByLabelText(/^Betreff/);
    await user.clear(subject);
    await user.type(subject, 'Bleibt stehen');
    expect(
      await screen.findByText(/Der Entwurf konnte nicht gespeichert werden|Nicht gespeichert/),
    ).toBeInTheDocument();
    expect(subject).toHaveValue('Bleibt stehen');
    fail = false;
    await user.click(screen.getAllByRole('button', { name: /Erneut versuchen/ })[0] as HTMLElement);
    await waitFor(() => {
      expect(screen.getByText(/Entwurf gespeichert/)).toBeInTheDocument();
    });
    expect(subject).toHaveValue('Bleibt stehen');
  });

  it('does not send a quantity that cannot be read', async () => {
    const user = userEvent.setup();
    const network = backend({ invoices: [draftInvoice] });
    await renderInvoices(EDIT, network, 5);
    const quantity = await screen.findByRole('textbox', { name: /Menge/ });
    await user.clear(quantity);
    await user.type(quantity, '1.5');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(putCalls(network)).toHaveLength(0);
    expect(await screen.findByText(/Menge mit Komma/)).toBeInTheDocument();
  });
});

describe('InvoiceEditorPage – roles and states', () => {
  it('role readonly: fields are locked and there is no way to finalize', async () => {
    await renderInvoices(EDIT, backend({ invoices: [draftInvoice], role: 'readonly' }));
    expect(await screen.findByLabelText(/^Betreff/)).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Festschreiben/ })).toBeNull();
    expect(screen.getByText(/nur zum Lesen|ansehen, aber nicht ändern/)).toBeInTheDocument();
  });

  it('goes to the detail page when the invoice is finalized', async () => {
    const { router } = await renderInvoices(
      `/invoices/${ID.open}/edit`,
      backend({ invoices: [finalizedInvoice] }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.open}`);
    });
  });

  it('shows not found for an unknown draft', async () => {
    await renderInvoices(`/invoices/${ID.created}/edit`, backend({ invoices: [] }));
    expect(
      await screen.findByRole('heading', { name: 'Rechnung nicht gefunden' }),
    ).toBeInTheDocument();
  });

  it('warns when the company profile is incomplete', async () => {
    await renderInvoices(
      EDIT,
      backend({ invoices: [draftInvoice], context: { companyMissing: ['tax_id'] } }),
    );
    expect(await screen.findByText(/Steuernummer oder USt-IdNr\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Firmenprofil ergänzen' })).toBeInTheDocument();
  });
});

describe('InvoiceEditorPage – actions', () => {
  it('discards a draft after asking, and goes back to the list', async () => {
    const user = userEvent.setup();
    const network = backend({ invoices: [draftInvoice] });
    const { router } = await renderInvoices(EDIT, network);
    await user.click(
      await screen.findByRole('button', { name: 'Weitere Aktionen für den Entwurf' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Entwurf verwerfen …' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Entwurf verwerfen?' });
    await user.click(within(dialog).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/invoices');
    });
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
  });

  it('inserts a placeholder at the caret of the header text', async () => {
    const user = userEvent.setup();
    const network = backend({ invoices: [draftInvoice] });
    await renderInvoices(EDIT, network, 5);
    const header = await screen.findByLabelText('Kopftext');
    await user.type(header, 'Hallo ');
    const menus = screen.getAllByRole('button', { name: 'Platzhalter einfügen' });
    await user.click(menus[0] as HTMLElement);
    await user.click(
      await screen.findByRole('menuitem', { name: 'Platzhalter Rechnungsnummer einfügen' }),
    );
    await waitFor(() => {
      expect(header).toHaveValue('Hallo {{document.number}}');
    });
  });

  it('the preview toggle hides and shows the sheet', async () => {
    const user = userEvent.setup();
    await renderInvoices(EDIT, backend({ invoices: [draftInvoice] }));
    await screen.findByRole('article');
    await user.click(screen.getByRole('button', { name: 'Vorschau ausblenden' }));
    expect(screen.queryByRole('article')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Vorschau einblenden' }));
    expect(await screen.findByRole('article')).toBeInTheDocument();
  });
});
