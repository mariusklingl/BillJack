import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  callsTo,
  ID,
  json,
  renderOffers,
  sampleDraft,
  sampleOffer,
} from './offers-test-kit.tsx';

describe('OffersPage', () => {
  it('lists offers with status, number, customer, validity and amount; no tax word', async () => {
    await renderOffers(
      '/offers',
      backend({
        offers: [sampleOffer(), sampleOffer({ id: ID.draft, isExpired: true, number: 'AN-1000' })],
      }),
    );
    const table = await screen.findByRole('table', { name: 'Angebote' });
    expect(within(table).getByText('AN-1001')).toBeInTheDocument();
    expect(within(table).getAllByText('Tischlerei Holzwerk GmbH')).toHaveLength(2);
    expect(within(table).getByText('Abgelaufen')).toBeInTheDocument();
    expect(within(table).getAllByText('04.04.2027')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/Umsatzsteuer|MwSt|netto/i);
  });

  it('asks the server for the tab', async () => {
    const user = userEvent.setup();
    const { network } = await renderOffers('/offers');
    await screen.findByRole('table', { name: 'Angebote' });
    await user.click(screen.getByRole('tab', { name: /Abgelaufen/ }));
    await waitFor(() => {
      expect(
        callsTo(network, 'GET', /^\/api\/v1\/offers$/).some(
          (call) => new URL(call.url).searchParams.get('tab') === 'expired',
        ),
      ).toBe(true);
    });
  });

  it('read-only: no "Neues Angebot"', async () => {
    await renderOffers('/offers', backend({ role: 'readonly' }));
    await screen.findByRole('table', { name: 'Angebote' });
    expect(screen.queryByRole('link', { name: 'Neues Angebot' })).not.toBeInTheDocument();
  });
});

describe('OfferEditorPage', () => {
  it('saves offer date and last valid day with the revision', async () => {
    const user = userEvent.setup();
    const { network } = await renderOffers(
      `/offers/${ID.draft}/edit`,
      backend({ offers: [sampleDraft()] }),
    );
    expect(await screen.findByRole('heading', { name: 'Angebot bearbeiten' })).toBeInTheDocument();
    expect(
      await screen.findByRole('article', { name: 'Angebot (Entwurf), A4' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(callsTo(network, 'PUT', /\/offers\//)).toHaveLength(1);
    });
    const [put] = callsTo(network, 'PUT', /\/offers\//);
    expect(put?.body).toMatchObject({
      revision: 2,
      content: {
        offerDate: '2027-03-05',
        validUntil: '2027-04-04',
        subject: 'Relaunch der Website',
      },
    });
  });

  it('finalizing lists what is missing and offers no confirmation', async () => {
    const user = userEvent.setup();
    const { network } = await renderOffers(
      `/offers/${ID.draft}/edit`,
      backend({
        offers: [sampleDraft()],
        check: () =>
          json({
            ready: false,
            findings: [{ code: 'valid_until_before_offer_date', path: 'validUntil' }],
            numberPreview: 'AN-1002',
          }),
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Festschreiben' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(
      await within(dialog).findByText('„Gültig bis“ liegt vor dem Angebotsdatum.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Festschreiben' }));
    expect(callsTo(network, 'POST', /\/finalize$/)).toHaveLength(0);
  });

  it('finalizing a ready draft names the number and opens the offer', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderOffers(
      `/offers/${ID.draft}/edit`,
      backend({ offers: [sampleDraft()] }),
    );
    await user.click(await screen.findByRole('button', { name: 'Festschreiben' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByText(/die Nummer AN-1002/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Festschreiben' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/offers/${ID.draft}`);
    });
    expect(callsTo(network, 'POST', /\/finalize$/)[0]?.body).toEqual({ revision: 2 });
  });

  it('finalizing does not ask for the check of the offer that is now locked (it would answer 409)', async () => {
    const user = userEvent.setup();
    let reads = 0;
    const { network, router } = await renderOffers(
      `/offers/${ID.draft}/edit`,
      backend({
        offers: [sampleDraft()],
        check: () => {
          reads += 1;
          return reads === 1
            ? json({ ready: true, findings: [], numberPreview: 'AN-1002' })
            : apiFailure(409, 'OFFER_NOT_DRAFT');
        },
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Festschreiben' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByText(/die Nummer AN-1002/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Festschreiben' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/offers/${ID.draft}`);
    });
    expect(callsTo(network, 'GET', /\/check$/)).toHaveLength(1);
  });
});

describe('OfferDetailPage', () => {
  it('shows the sheet as an offer; accepting asks first, then marks it', async () => {
    const user = userEvent.setup();
    const { network } = await renderOffers(`/offers/${ID.offer}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'AN-1001' })).toBeInTheDocument();
    expect(await screen.findByRole('article', { name: 'Angebot AN-1001, A4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Senden' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Angenommen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(callsTo(network, 'POST', /\/accept$/)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Angenommen' }));
    await waitFor(() => {
      expect(callsTo(network, 'POST', /\/accept$/)).toHaveLength(1);
    });
  });

  it('an accepted offer becomes an invoice draft after a confirmation', async () => {
    const user = userEvent.setup();
    const { network, router } = await renderOffers(
      `/offers/${ID.offer}`,
      backend({
        offers: [sampleOffer({ status: 'accepted', decidedAt: '2027-03-05T10:00:00.000Z' })],
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'In Rechnung umwandeln' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Entwurf erstellen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/invoices/${ID.invoice}/edit`);
    });
    expect(callsTo(network, 'POST', /\/convert$/)).toHaveLength(1);
  });

  it('read-only: no actions that change the offer', async () => {
    await renderOffers(`/offers/${ID.offer}`, backend({ role: 'readonly' }));
    await screen.findByRole('heading', { level: 1, name: 'AN-1001' });
    for (const name of ['Angenommen', 'Abgelehnt', 'Neue Version', 'Senden']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'PDF laden' })).toBeInTheDocument();
  });

  it('an unknown offer says so', async () => {
    await renderOffers(`/offers/${ID.invoice}`, backend());
    expect(await screen.findByText('Angebot nicht gefunden')).toBeInTheDocument();
  });
});
