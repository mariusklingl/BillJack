import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  apiFailure,
  backend,
  contentOfCall,
  draftReceipt,
  ID,
  json,
  putCalls,
  renderReceipts,
} from './receipts-test-kit.tsx';

const EDIT = `/receipts/${ID.draft}`;

beforeEach(() => {
  Object.assign(URL, {
    createObjectURL: vi.fn(() => 'blob:test'),
    revokeObjectURL: vi.fn(),
  });
});

const lastContent = (network: ReturnType<typeof backend>) => {
  const call = putCalls(network).at(-1);
  if (!call) throw new Error('no save yet');
  return contentOfCall(call);
};

const open = async (
  receipt = draftReceipt,
  options: Parameters<typeof backend>[0] = {},
  path = `/receipts/${receipt.id}`,
) => {
  const network = backend({ receipts: [receipt], ...options });
  await renderReceipts(path, network);
  await screen.findByRole('textbox', { name: /Gegenseite/ });
  return network;
};

describe('ReceiptEditor – positions (RCP-05, R-BEL-01, R-BEL-10)', { timeout: 20_000 }, () => {
  it('R-BEL-01: the sum follows the positions, also after splitting', async () => {
    const user = userEvent.setup();
    await open();
    expect(screen.getAllByText('49,90 €').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Betrag aufteilen' }));
    const second = await screen.findByLabelText(/^Betrag · Position 2/);
    await user.type(second, '10,10{Tab}');
    await waitFor(() => {
      expect(screen.getAllByText('60,00 €').length).toBeGreaterThan(0);
    });
  });

  it('R-BEL-01: removing a position takes its amount out of the sum', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: 'Betrag aufteilen' }));
    await user.type(await screen.findByLabelText(/^Betrag · Position 2/), '10,00{Tab}');
    await user.click(screen.getByRole('button', { name: 'Position 2 entfernen' }));
    await waitFor(() => {
      expect(screen.queryByLabelText(/Position 2/)).not.toBeInTheDocument();
    });
    expect(screen.getAllByText('49,90 €').length).toBeGreaterThan(0);
  });

  it('R-BEL-10: 30 % private of 49,90 € shows 14,97 € and is saved as 30', async () => {
    const user = userEvent.setup();
    const network = await open();
    await user.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    await user.type(screen.getByLabelText('Privater Anteil'), '30');
    expect(await screen.findByText(/30 % von 49,90 € sind 14,97 €/)).toBeInTheDocument();
    await waitFor(() => {
      expect(lastContent(network).items[0]?.privateSharePct).toBe(30);
    });
  });

  it('R-BEL-04: the stated tax is information only and says so', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole('button', { name: /Weitere Angaben/ }));
    expect(
      screen.getByText('Nur zur Information – als Kleinunternehmer ziehst du keine Vorsteuer ab.'),
    ).toBeInTheDocument();
  });

  it('R-EUR-10: a category that asks for details shows them as required fields', async () => {
    const meals = {
      ...draftReceipt,
      items: [{ ...draftReceipt.items[0]!, categoryId: ID.meals, categoryName: 'Bewirtung' }],
    };
    await open(meals);
    expect(await screen.findByLabelText(/^Anlass/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Teilnehmer/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Ort/)).toBeInTheDocument();
  });
});

describe('ReceiptEditor – header, payment and § 13b', { timeout: 20_000 }, () => {
  it('R-BEL-09: a day of service and a period exclude each other', async () => {
    const user = userEvent.setup();
    const network = await open();
    expect(screen.getByLabelText('Leistungstag')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Zeitraum' }));
    expect(await screen.findByLabelText('Zeitraum von')).toBeInTheDocument();
    expect(screen.queryByLabelText('Leistungstag')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(putCalls(network).length).toBeGreaterThan(0);
    });
    expect(lastContent(network).serviceDate).toBeNull();
  });

  it('R-BEL-06: cash asks for the day of payment, bank hides and clears it', async () => {
    const user = userEvent.setup();
    const cash = { ...draftReceipt, paymentMethod: 'cash' as const, paidOn: '2027-06-11' };
    const network = await open(cash);
    expect(screen.getByLabelText(/^Bezahlt am/)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Bankkonto' }));
    await waitFor(() => {
      expect(screen.queryByLabelText(/^Bezahlt am/)).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(lastContent(network).paidOn).toBeNull();
    });
    expect(lastContent(network).paymentMethod).toBe('bank');
  });

  it('R-KU-09: § 13b shows base, 19 % and the quarter; an income cannot choose it', async () => {
    const user = userEvent.setup();
    const network = await open();
    await user.click(screen.getByRole('switch', { name: /§ 13b/ }));
    expect(await screen.findByText('Grundlage')).toBeInTheDocument();
    expect(screen.getByText('9,48 €')).toBeInTheDocument();
    expect(screen.getByText('Q2/2027')).toBeInTheDocument();
    await waitFor(() => {
      expect(lastContent(network).reverseCharge).toBe('eu');
    });
    await user.click(screen.getByRole('radio', { name: 'Einnahme' }));
    await waitFor(() => {
      expect(screen.getByRole('switch', { name: /§ 13b/ })).toBeDisabled();
    });
  });

  it('copies the name of a chosen contact and keeps it editable', async () => {
    const user = userEvent.setup();
    const empty = { ...draftReceipt, contactId: null, counterpartyName: null };
    const network = await open(empty);
    await user.click(await screen.findByRole('combobox', { name: /Kontakt/ }));
    await user.click(await screen.findByRole('option', { name: /Cloudhost AG/ }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /Gegenseite/ })).toHaveValue('Cloudhost AG');
    });
    await waitFor(() => {
      expect(lastContent(network).contactId).toBe(ID.cloudhost);
    });
  });
});

describe('ReceiptEditor – autosave (R-BEL-03)', { timeout: 20_000 }, () => {
  it('saves one request at a time with a rising revision', async () => {
    const user = userEvent.setup();
    let running = 0;
    let overlap = false;
    const network = backend({
      receipts: [draftReceipt],
      put: async (_call, stored, content) => {
        running += 1;
        overlap ||= running > 1;
        await new Promise((resolve) => setTimeout(resolve, 60));
        running -= 1;
        return json({
          ...stored,
          revision: stored.revision + 1,
          counterpartyName: content.counterpartyName,
        });
      },
    });
    await renderReceipts(EDIT, network);
    const field = await screen.findByRole('textbox', { name: /Gegenseite/ });
    await user.type(field, 'A');
    await waitFor(() => {
      expect(putCalls(network).length).toBe(1);
    });
    await user.type(field, 'B');
    await waitFor(() => {
      expect(putCalls(network).length).toBe(2);
    });
    expect(overlap).toBe(false);
    const revisions = putCalls(network).map((call) => (call.body as { revision: number }).revision);
    expect(revisions).toEqual([1, 2]);
  });

  it('RECEIPT_DRAFT_STALE stops saving and offers "Neu laden"', async () => {
    const user = userEvent.setup();
    const network = backend({
      receipts: [draftReceipt],
      put: () => apiFailure(409, 'RECEIPT_DRAFT_STALE'),
    });
    await renderReceipts(EDIT, network);
    await user.type(await screen.findByRole('textbox', { name: /Gegenseite/ }), 'X');
    expect(await screen.findByRole('button', { name: 'Neu laden' })).toBeInTheDocument();
    const before = putCalls(network).length;
    await user.type(screen.getByRole('textbox', { name: /Gegenseite/ }), 'Y');
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(putCalls(network).length).toBe(before);
  });
});

describe('ReceiptEditor – finalize (R-BEL-03)', { timeout: 20_000 }, () => {
  it('lists the blockers of the check and does not finalize', async () => {
    const user = userEvent.setup();
    const network = backend({
      receipts: [draftReceipt],
      check: () =>
        json({
          ready: false,
          findings: [{ code: 'file_missing', severity: 'blocker', path: 'file' }],
          duplicates: [],
        }),
    });
    await renderReceipts(EDIT, network);
    await user.click(await screen.findByRole('button', { name: /Festschreiben/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(
      await within(dialog).findByText(/Ohne Datei brauchst du einen Eigenbeleg/),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /Festschreiben/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('shows the findings of a 422 RECEIPT_INCOMPLETE and sends no second request', async () => {
    const user = userEvent.setup();
    const network = backend({
      receipts: [draftReceipt],
      finalize: () =>
        apiFailure(422, 'RECEIPT_INCOMPLETE', {
          findings: [
            { code: 'counterparty_missing', severity: 'blocker', path: 'counterpartyName' },
          ],
        }),
    });
    await renderReceipts(EDIT, network);
    await user.click(await screen.findByRole('button', { name: /Festschreiben/ }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = await within(dialog).findByRole('button', { name: /Festschreiben/ });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    expect(await within(dialog).findByText('Die Gegenseite fehlt.')).toBeInTheDocument();
    expect(network.calls.filter((call) => call.url.endsWith('/finalize'))).toHaveLength(1);
  });

  it('sends the revision and an Idempotency-Key, then shows the locked receipt', async () => {
    const user = userEvent.setup();
    const network = backend({ receipts: [draftReceipt] });
    await renderReceipts(EDIT, network);
    await user.click(await screen.findByRole('button', { name: /Festschreiben/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/nicht mehr ändern/)).toBeInTheDocument();
    const confirm = await within(dialog).findByRole('button', { name: /Festschreiben/ });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    await user.click(confirm);
    await waitFor(() => {
      expect(screen.getByText(/Unveränderlich/)).toBeInTheDocument();
    });
    const call = network.calls.find((candidate) => candidate.url.endsWith('/finalize'));
    expect(call?.headers.get('Idempotency-Key')).toBeTruthy();
    expect(call?.body).toMatchObject({ revision: 1 });
  });
});

describe('ReceiptEditor – states and roles', { timeout: 20_000 }, () => {
  it('says "nicht gefunden" for an unknown receipt', async () => {
    await renderReceipts(`/receipts/${ID.other}`, backend({ receipts: [] }));
    expect(await screen.findByText('Beleg nicht gefunden')).toBeInTheDocument();
  });

  it('offers "Erneut versuchen" when loading fails', async () => {
    let fails = true;
    const network = backend({
      other: () => apiFailure(500, 'INTERNAL'),
      receipts: [draftReceipt],
    });
    const original = network.fetch;
    network.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (fails && url.endsWith(`/receipts/${ID.draft}`) && (init?.method ?? 'GET') === 'GET') {
        return Promise.resolve(apiFailure(500, 'INTERNAL'));
      }
      return original(input, init);
    };
    const user = userEvent.setup();
    await renderReceipts(EDIT, network);
    expect(await screen.findByText('Der Beleg konnte nicht geladen werden')).toBeInTheDocument();
    fails = false;
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('textbox', { name: /Gegenseite/ })).toBeInTheDocument();
  });

  it('a reader sees the draft, cannot edit and sends no save', async () => {
    const network = await open(draftReceipt, { role: 'readonly' });
    expect(screen.getByRole('textbox', { name: /Gegenseite/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Festschreiben/ })).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(putCalls(network)).toHaveLength(0);
  });
});

describe('ReceiptEditor – file and keyboard', { timeout: 20_000 }, () => {
  it('attaches a file to a draft without one and does not touch the revision', async () => {
    const user = userEvent.setup();
    const bare = { ...draftReceipt, file: null };
    const network = backend({
      receipts: [bare],
      other: (call, path) =>
        call.method === 'PUT' && path.endsWith('/file')
          ? json({ receipt: draftReceipt, duplicates: [] })
          : apiFailure(500, 'INTERNAL'),
    });
    await renderReceipts(EDIT, network);
    await screen.findByText('Keine Datei');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    await user.upload(
      input as HTMLInputElement,
      new File(['%PDF-1.4'], 'neu.pdf', { type: 'application/pdf' }),
    );
    await waitFor(() => {
      expect(
        network.calls.some((call) => call.method === 'PUT' && call.url.endsWith('/file')),
      ).toBe(true);
    });
    await waitFor(() => {
      expect(document.querySelector('iframe')).not.toBeNull();
    });
    expect(putCalls(network)).toHaveLength(0);
  });

  it('gives the focus back to "Festschreiben" when the dialog is closed with Esc', async () => {
    const user = userEvent.setup();
    await renderReceipts(EDIT, backend({ receipts: [draftReceipt] }));
    const button = await screen.findByRole('button', { name: /Festschreiben/ });
    await user.click(button);
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
  });

  it('opens the finalize dialog with Mod+Enter', async () => {
    const user = userEvent.setup();
    await renderReceipts(EDIT, backend({ receipts: [draftReceipt] }));
    await screen.findByRole('textbox', { name: /Gegenseite/ });
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('discards a draft after confirming and returns to the list', async () => {
    const user = userEvent.setup();
    const network = backend({ receipts: [draftReceipt] });
    const { router } = await renderReceipts(EDIT, network);
    await user.click(await screen.findByRole('button', { name: 'Weitere Aktionen' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Entwurf verwerfen' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/receipts');
    });
    expect(network.calls.some((call) => call.method === 'DELETE')).toBe(true);
  });
});
