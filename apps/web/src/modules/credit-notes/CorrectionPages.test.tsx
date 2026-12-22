import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  draft,
  ID,
  json,
  renderCorrections,
  source,
} from './corrections-test-kit.tsx';

const callsTo = (network: ReturnType<typeof backend>, method: string, pattern: RegExp) =>
  network.calls.filter(
    (call) => call.method === method && pattern.test(new URL(call.url).pathname),
  );

describe('CorrectionsPage (SCR-29)', () => {
  it('lists cancellations and drafts with their invoice and the refund still owed', async () => {
    await renderCorrections('/corrections');
    const table = await screen.findByRole('table', { name: 'Korrekturen' });
    expect(within(table).getByText('RK-1001')).toBeInTheDocument();
    expect(within(table).getByText('Stornorechnung')).toBeInTheDocument();
    expect(within(table).getByText('RE-2044')).toBeInTheDocument();
    expect(within(table).getByText('Erstattung fällig')).toBeInTheDocument();
    expect(within(table).getAllByText('Entwurf').length).toBeGreaterThan(0);
    // Never "Gutschrift" (R-KOR naming).
    expect(document.body.textContent).not.toMatch(/Gutschrift/);
  });

  it('asks the server for the tab', async () => {
    const user = userEvent.setup();
    const { network } = await renderCorrections('/corrections');
    await screen.findByRole('table', { name: 'Korrekturen' });
    await user.click(screen.getByRole('tab', { name: 'Erstattung offen' }));
    await waitFor(() => {
      expect(
        callsTo(network, 'GET', /^\/api\/v1\/corrections$/).some(
          (call) => new URL(call.url).searchParams.get('tab') === 'refund_due',
        ),
      ).toBe(true);
    });
  });
});

describe('CorrectionDetailPage – finalized', () => {
  it('R-KOR-01: shows the sheet, the corrected invoice and the refund owed', async () => {
    await renderCorrections(`/corrections/${ID.storno}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'RK-1001' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'RE-2044' })).toHaveAttribute(
      'href',
      `/invoices/${ID.invoice}`,
    );
    expect(screen.getByText('Rechnung doppelt gestellt')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'PDF herunterladen' })).toHaveAttribute(
      'href',
      expect.stringContaining(`/corrections/${ID.storno}/pdf?download=1`),
    );
    const sheet = await screen.findByRole('article');
    expect(within(sheet).getAllByText(/RE-2044/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Festschreiben' })).toBeNull();
  });

  it('shows not found', async () => {
    await renderCorrections(`/corrections/${ID.invoice}`);
    expect(
      await screen.findByRole('heading', { name: 'Korrektur nicht gefunden' }),
    ).toBeInTheDocument();
  });
});

describe('CorrectionDetailPage – draft (SCR-25)', () => {
  it('R-KOR-05: shows the effect of the selection before anything is written', async () => {
    const user = userEvent.setup();
    await renderCorrections(`/corrections/${ID.draft}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Rechnungskorrektur zu RE-2050' }),
    ).toBeInTheDocument();
    const effect = screen.getByRole('region', { name: 'Wirkung' });
    // Everything selected: 267,00 € of 267,00 € open – the invoice is cancelled by it.
    expect(within(effect).getByText(/sinkt von 267,00\s€ auf 0,00\s€/)).toBeInTheDocument();
    expect(within(effect).getByText(/vollständig storniert/)).toBeInTheDocument();

    // Leave out the domain and credit one hour less: 2 × 85,00 € = 170,00 €.
    await user.click(screen.getByRole('checkbox', { name: /^Domain korrigieren/ }));
    const quantity = screen.getAllByRole('textbox', { name: 'Menge' })[0];
    if (!quantity) throw new Error('no quantity field');
    await user.clear(quantity);
    await user.type(quantity, '2');
    expect(within(effect).getByText(/sinkt von 267,00\s€ auf 97,00\s€/)).toBeInTheDocument();
    expect(within(effect).queryByText(/Erstattung fällig/)).toBeNull();
  });

  it('R-KOR-04: a quantity above the invoice shows that the limit is passed', async () => {
    const user = userEvent.setup();
    await renderCorrections(`/corrections/${ID.draft}`);
    const quantity = (await screen.findAllByRole('textbox', { name: 'Menge' }))[0];
    if (!quantity) throw new Error('no quantity field');
    await user.clear(quantity);
    await user.type(quantity, '4');
    expect(
      within(screen.getByRole('region', { name: 'Wirkung' })).getByText(/höchstens 267,00\s€/),
    ).toBeInTheDocument();
  });

  it('a paid invoice: the effect names the refund due', async () => {
    await renderCorrections(
      `/corrections/${ID.draft}`,
      backend({ source: { ...source, openCents: 0, status: 'paid' } }),
    );
    const effect = await screen.findByRole('region', { name: 'Wirkung' });
    expect(within(effect).getByText(/Erstattung fällig: 267,00\s€/)).toBeInTheDocument();
  });

  it('requires a reason, then saves, checks and finalizes with an Idempotency-Key', async () => {
    const user = userEvent.setup();
    const { network } = await renderCorrections(`/corrections/${ID.draft}`);
    await user.click(await screen.findByRole('button', { name: 'Festschreiben' }));
    expect(await screen.findByText('Gib einen Grund an.')).toBeInTheDocument();
    expect(callsTo(network, 'PUT', /\/corrections\//)).toHaveLength(0);

    await user.type(
      screen.getByRole('textbox', { name: /Grund der Korrektur/ }),
      'Eine Stunde zu viel',
    );
    await user.click(screen.getByRole('button', { name: 'Festschreiben' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/Nummer RK-1002/)).toBeInTheDocument();
    const [put] = callsTo(network, 'PUT', /\/corrections\//);
    expect(put?.body).toEqual({
      revision: draft.revision,
      content: {
        reason: 'Eine Stunde zu viel',
        invoiceDate: draft.invoiceDate,
        subject: draft.subject,
        headerText: null,
        footerText: null,
        items: [
          { position: 1, quantityMilli: 3000, unitPriceCents: 8500 },
          { position: 2, quantityMilli: 1000, unitPriceCents: 1200 },
        ],
      },
    });

    await user.click(within(dialog).getByRole('button', { name: 'Festschreiben' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /\/finalize$/)).toHaveLength(1);
    });
    const [finalize] = callsTo(network, 'POST', /\/finalize$/);
    expect(finalize?.body).toEqual({ revision: draft.revision + 1 });
    expect(finalize?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/);
    expect(await screen.findByRole('heading', { level: 1, name: 'RK-1002' })).toBeInTheDocument();
  });

  it('R-KOR-04: a refused finalize shows what is left of the invoice', async () => {
    const user = userEvent.setup();
    await renderCorrections(
      `/corrections/${ID.draft}`,
      backend({
        // As `credit-notes.integration.test.ts` answers it.
        finalize: () =>
          apiFailure(409, 'CORRECTION_TOTAL_EXCEEDED', {
            correctableCents: 20000,
            creditedCents: 25500,
          }),
      }),
    );
    await user.type(
      await screen.findByRole('textbox', { name: /Grund der Korrektur/ }),
      'Eine Stunde zu viel',
    );
    await user.click(screen.getByRole('button', { name: 'Festschreiben' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Festschreiben' }),
    );
    expect(
      await screen.findByText(/höchstens 200,00\s€ lassen sich noch korrigieren/),
    ).toBeInTheDocument();
  });

  it('shows the findings of the check instead of finalizing', async () => {
    const user = userEvent.setup();
    const { network } = await renderCorrections(
      `/corrections/${ID.draft}`,
      backend({
        check: () =>
          json({
            ready: false,
            findings: [
              {
                code: 'company_incomplete',
                severity: 'blocker',
                path: null,
                detail: { missing: ['tax_id'] },
              },
            ],
            numberPreview: 'RK-1002',
            effect: null,
          }),
      }),
    );
    await user.type(
      await screen.findByRole('textbox', { name: /Grund der Korrektur/ }),
      'Eine Stunde zu viel',
    );
    await user.click(screen.getByRole('button', { name: 'Festschreiben' }));
    expect(await screen.findByText(/Firmendaten sind unvollständig/)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(callsTo(network, 'POST', /\/finalize$/)).toHaveLength(0);
  });

  it('discards the draft and goes back to the invoice', async () => {
    const user = userEvent.setup();
    const { router, network } = await renderCorrections(`/corrections/${ID.draft}`);
    await user.click(await screen.findByRole('button', { name: 'Entwurf verwerfen' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Entwurf verwerfen',
      }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.invoice}`);
    });
    expect(callsTo(network, 'DELETE', /\/corrections\//)).toHaveLength(1);
  });

  it('role readonly: reads the draft, changes nothing', async () => {
    await renderCorrections(`/corrections/${ID.draft}`, backend({ role: 'readonly' }));
    await screen.findByRole('heading', { level: 1, name: 'Rechnungskorrektur zu RE-2050' });
    expect(screen.queryByRole('button', { name: 'Festschreiben' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entwurf verwerfen' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /^Domain korrigieren/ })).toBeDisabled();
  });
});
