// The suggestion slot of the receipt editor with a scripted network. Answers have the shapes of
// the contract (`aiReceiptStateSchema`, `aiDecisionResponseSchema`) as the API tests produce them;
// error answers are the codes the API tests prove. Everything invented.
import type {
  AiDecisionResponse,
  AiReceiptState,
  AiSuggestion,
  WorkspaceRole,
} from '@billjack/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { Toaster, TooltipProvider } from '../../ui/index.ts';
import { ReceiptSuggestionSlot } from './ReceiptSuggestionSlot.tsx';

const RECEIPT_ID = '0190a000-0000-7000-8000-0000000003a1';
const SUGGESTION_ID = '0190a000-0000-7000-8000-0000000003b1';
const OFFICE = '0190a000-0000-7000-8000-0000000003c1';

const suggestion = (overrides: Partial<AiSuggestion> = {}): AiSuggestion => ({
  id: SUGGESTION_ID,
  capability: 'receipt_extraction',
  source: 'model:claude-opus-5-5',
  subjectType: 'receipt',
  subjectId: RECEIPT_ID,
  status: 'open',
  confidence: 'certain',
  fieldConfidence: { counterpartyName: 'high', receiptDate: 'high', grossCents: 'high' },
  reason: 'Rechnung eines Bürobedarfshändlers.',
  proposal: {
    kind: 'receipt',
    counterpartyName: 'Papierhaus Nord GmbH',
    contactId: null,
    number: 'R-2027-118',
    receiptDate: '2027-03-04',
    dueDate: null,
    serviceDate: null,
    grossCents: 5950,
    original: null,
    categoryId: OFFICE,
    items: [],
  },
  createdAt: '2027-03-05T09:30:00.000Z',
  decidedAt: null,
  ...overrides,
});

const state = (overrides: Partial<AiReceiptState> = {}): AiReceiptState => ({
  enabled: true,
  blocker: null,
  suggestion: null,
  lastCall: null,
  ...overrides,
});

type Call = { method: string; path: string; body: unknown };
type Answer = (call: Call) => Response;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const failure = (status: number, code: string) =>
  json({ error: { code, message: 'x', requestId: 'req-1' } }, status);

function renderSlot(
  answers: Record<string, Answer | Response | Response[]>,
  options: { role?: WorkspaceRole; prepare?: () => Promise<number | null> } = {},
) {
  const calls: Call[] = [];
  const fetchLike: FetchLike = (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const raw = init?.body;
    const call: Call = {
      method: (init?.method ?? 'GET').toUpperCase(),
      path: url.pathname.replace('/api/v1/', ''),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
    };
    calls.push(call);
    if (call.path === 'session') {
      const role = options.role ?? 'owner';
      const workspace = { id: '0190a000-0000-7000-8000-000000000011', name: 'Nordlicht', role };
      return Promise.resolve(
        json({
          user: {
            id: '0190a000-0000-7000-8000-000000000001',
            name: 'Jana Petersen',
            email: 'jana@billjack.example',
            initials: 'JP',
            locale: 'de',
            isInstanceAdmin: false,
            twoFactorEnabled: true,
          },
          activeWorkspace: workspace,
          workspaces: [workspace],
        }),
      );
    }
    const answer = answers[`${call.method} ${call.path}`];
    if (answer === undefined) return Promise.resolve(failure(404, 'NOT_FOUND'));
    if (Array.isArray(answer)) {
      const next = answer.length > 1 ? answer.shift() : answer[0];
      return Promise.resolve((next ?? failure(500, 'INTERNAL')).clone());
    }
    return Promise.resolve(typeof answer === 'function' ? answer(call) : answer.clone());
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const onFilled = vi.fn();
  const prepare = options.prepare ?? (() => Promise.resolve(3));
  render(
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ReceiptSuggestionSlot
            receiptId={RECEIPT_ID}
            prepare={prepare}
            onFilled={onFilled}
            pollMs={10}
          />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ApiProvider>,
  );
  return { calls, onFilled };
}

const STATE = `GET ai/receipts/${RECEIPT_ID}`;
const ACCEPT = `POST ai/suggestions/${SUGGESTION_ID}/accept`;
const REJECT = `POST ai/suggestions/${SUGGESTION_ID}/reject`;

describe('ReceiptSuggestionSlot (RCP-14)', () => {
  it('shows the suggestion; accepting saves first, fills the draft with the revision and reloads', async () => {
    const prepare = vi.fn(() => Promise.resolve(3));
    const decided: AiDecisionResponse = {
      suggestion: suggestion({ status: 'accepted', decidedAt: '2027-03-05T09:31:00.000Z' }),
      receipt: null,
    };
    const { calls, onFilled } = renderSlot(
      { [STATE]: json(state({ suggestion: suggestion() })), [ACCEPT]: json(decided) },
      { prepare },
    );
    expect(await screen.findByText('Papierhaus Nord GmbH')).toBeInTheDocument();
    expect(screen.getByText('Belegdaten')).toBeInTheDocument();
    expect(screen.getByText('Quelle: KI')).toBeInTheDocument();
    expect(screen.getByText('R-2027-118 · 04.03.2027')).toBeInTheDocument();
    expect(screen.getByText('59,50', { exact: false })).toBeInTheDocument();
    expect(
      screen.getByText('Füllt nur leere Felder des Entwurfs. Festgeschrieben wird nichts.'),
    ).toBeInTheDocument();
    // Nothing is taken over before the click.
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    await userEvent.click(screen.getByRole('button', { name: /Übernehmen/ }));
    expect(await screen.findByText('Vorschlag übernommen')).toBeInTheDocument();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(calls.find((call) => call.method === 'POST')).toEqual({
      method: 'POST',
      path: `ai/suggestions/${SUGGESTION_ID}/accept`,
      body: { revision: 3 },
    });
    expect(onFilled).toHaveBeenCalledTimes(1);
  });

  it('takes nothing over when the draft cannot be saved first', async () => {
    const { calls, onFilled } = renderSlot(
      { [STATE]: json(state({ suggestion: suggestion() })) },
      { prepare: () => Promise.resolve(null) },
    );
    await userEvent.click(await screen.findByRole('button', { name: /Übernehmen/ }));
    expect(await screen.findByText('Speichere zuerst den Entwurf')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    expect(onFilled).not.toHaveBeenCalled();
  });

  it('says so when the draft changed in the meantime', async () => {
    const { onFilled } = renderSlot({
      [STATE]: json(state({ suggestion: suggestion() })),
      [ACCEPT]: failure(409, 'RECEIPT_DRAFT_STALE'),
    });
    await userEvent.click(await screen.findByRole('button', { name: /Übernehmen/ }));
    expect(await screen.findByText('Der Entwurf wurde inzwischen geändert')).toBeInTheDocument();
    expect(onFilled).not.toHaveBeenCalled();
  });

  it('rejecting records the decision only', async () => {
    const rejected: AiDecisionResponse = {
      suggestion: suggestion({ status: 'rejected', decidedAt: '2027-03-05T09:31:00.000Z' }),
      receipt: null,
    };
    const { calls, onFilled } = renderSlot({
      [STATE]: [
        json(state({ suggestion: suggestion() })),
        json(state({ suggestion: rejected.suggestion, lastCall: lastOk })),
      ],
      [REJECT]: json(rejected),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Ablehnen' }));
    expect(await screen.findByText('Vorschlag verworfen')).toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'POST').map((call) => call.path)).toEqual([
      `ai/suggestions/${SUGGESTION_ID}/reject`,
    ]);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Übernehmen/ })).not.toBeInTheDocument();
    });
    expect(onFilled).not.toHaveBeenCalled();
  });

  it('shows that the file is being read and the suggestion once it is there', async () => {
    // The reading ends only after the test has seen the notice: otherwise a slow machine may ask
    // again before the notice was ever drawn.
    let read = false;
    renderSlot({
      [STATE]: () => json(read ? state({ suggestion: suggestion(), lastCall: lastOk }) : state()),
    });
    expect(await screen.findByText('Die KI liest den Beleg')).toBeInTheDocument();
    read = true;
    expect(await screen.findByText('Papierhaus Nord GmbH')).toBeInTheDocument();
  });

  it('a failed reading says why in German and offers to read again', async () => {
    const { calls } = renderSlot({
      [STATE]: [
        json(
          state({
            lastCall: {
              status: 'failed',
              failure: 'rate_limited',
              occurredAt: '2027-03-05T09:30:00.000Z',
            },
          }),
        ),
      ],
      [`POST ai/receipts/${RECEIPT_ID}/extract`]: json(
        state({
          lastCall: {
            status: 'failed',
            failure: 'rate_limited',
            occurredAt: '2027-03-05T09:30:00.000Z',
          },
        }),
        202,
      ),
    });
    expect(await screen.findByText('Die KI konnte den Beleg nicht lesen')).toBeInTheDocument();
    expect(
      screen.getByText('Der Anbieter bremst gerade. Versuche es später noch einmal.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Erneut lesen/ }));
    await waitFor(() => {
      expect(calls.some((call) => call.path.endsWith('/extract'))).toBe(true);
    });
  });

  it('an unusable answer is reported as discarded', async () => {
    renderSlot({
      [STATE]: json(
        state({
          lastCall: { status: 'invalid', failure: null, occurredAt: '2027-03-05T09:30:00.000Z' },
        }),
      ),
    });
    expect(
      await screen.findByText('Die Antwort der KI war nicht brauchbar und wurde verworfen.'),
    ).toBeInTheDocument();
  });

  it('says what is missing when the capability cannot be used', async () => {
    renderSlot({ [STATE]: json(state({ blocker: 'limit_reached' })) });
    expect(
      await screen.findByText('Das Monatslimit für KI-Aufrufe ist erreicht'),
    ).toBeInTheDocument();
  });

  it('shows nothing when switched off, and nothing to read-only users', async () => {
    const off = renderSlot({ [STATE]: json(state({ enabled: false, blocker: 'disabled' })) });
    await waitFor(() => {
      expect(off.calls.some((call) => call.path.startsWith('ai/'))).toBe(true);
    });
    expect(screen.queryByText(/KI/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /lesen|Übernehmen/ })).not.toBeInTheDocument();
  });

  it('does not even ask for read-only users', async () => {
    const { calls } = renderSlot(
      { [STATE]: json(state({ suggestion: suggestion() })) },
      { role: 'readonly' },
    );
    await waitFor(() => {
      expect(calls.some((call) => call.path === 'session')).toBe(true);
    });
    expect(screen.queryByText('Papierhaus Nord GmbH')).not.toBeInTheDocument();
    expect(calls.some((call) => call.path.startsWith('ai/'))).toBe(false);
  });
});

const lastOk = { status: 'ok' as const, failure: null, occurredAt: '2027-03-05T09:30:00.000Z' };
