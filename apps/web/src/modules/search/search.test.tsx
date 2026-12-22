// The palette hits, the timeline and the document list of a contact, against a
// scripted server. Invented data only.
import type { Activity, SearchHit } from '@billjack/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { CommandPalette, TooltipProvider } from '../../ui/index.ts';
import { ActivityTimeline, ContactDocuments, SearchResultGroups } from './public.ts';

beforeAll(() => {
  // cmdk scrolls the selected row into view and observes sizes; jsdom has neither.
  Element.prototype.scrollIntoView = () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const id = (n: number) => `01939c4e-0000-7000-8000-${String(n).padStart(12, '0')}`;

function Shell({ children, fetch }: { children: ReactNode; fetch: FetchLike }) {
  const [queryClient] = useState(() => createQueryClient());
  const [api] = useState(() =>
    createApi(createClient({ baseUrl: 'http://billjack.example', fetch })),
  );
  const [router] = useState(() => {
    const root = createRootRoute({ component: () => <>{children}</> });
    const any = createRoute({ getParentRoute: () => root, path: '$', component: () => null });
    return createRouter({
      routeTree: root.addChildren([any]),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    });
  });
  return (
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </ApiProvider>
  );
}

type RecordedCall = { url: string; method: string };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const apiFailure = (status: number, code: string): Response =>
  json({ error: { code, message: 'x', requestId: 'req-1' } }, status);

/** A fake network: answers every call with `reply` and records the calls. */
function scriptedFetch(reply: (call: RecordedCall) => Response) {
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const call = { url, method: (init?.method ?? 'GET').toUpperCase() };
    calls.push(call);
    return Promise.resolve(reply(call));
  };
  return { fetch: fetchLike, calls };
}

const requests = (fetchLike: ReturnType<typeof scriptedFetch>) =>
  fetchLike.calls.map((call) => new URL(call.url));

// ── palette ─────────────────────────────────────────────────────────────────────────────────

const hits: SearchHit[] = [
  {
    entityType: 'contact',
    entityId: id(1),
    title: 'Sonnenhof GmbH',
    subtitle: 'K-1001 · Kiel',
    date: null,
    amountCents: null,
    status: null,
  },
  {
    entityType: 'invoice',
    entityId: id(2),
    title: 'RE-2677',
    subtitle: 'Sonnenhof GmbH · Relaunch',
    date: '2027-03-01',
    amountCents: 25500,
    status: 'open',
  },
  {
    entityType: 'transaction',
    entityId: id(3),
    title: 'Sonnenhof GmbH',
    subtitle: 'Rechnung RE-2677',
    date: '2027-03-03',
    amountCents: 25500,
    status: 'open',
  },
];

function Palette({
  onOpen,
  query,
}: {
  onOpen: (to: string, search?: object) => void;
  query: string;
}) {
  const [typed, setTyped] = useState(query);
  return (
    <CommandPalette
      open
      onOpenChange={vi.fn()}
      query={typed}
      onQueryChange={setTyped}
      label="Befehle"
      placeholder="Was möchtest du tun?"
      emptyLabel="Nichts gefunden."
    >
      <SearchResultGroups
        query={typed}
        onOpen={({ to, search }) => {
          onOpen(to, search);
        }}
      />
    </CommandPalette>
  );
}

describe('SearchResultGroups', () => {
  it('shows the hits grouped by kind, with subtitle, date and amount, and opens a hit', async () => {
    const network = scriptedFetch(() => json({ items: hits }));
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(
      <Shell fetch={network.fetch}>
        <Palette query="" onOpen={onOpen} />
      </Shell>,
    );
    await user.type(await screen.findByRole('combobox'), 'sonnen');
    expect(await screen.findByText('Kontakte')).toBeInTheDocument();
    expect(screen.getByText('Rechnungen')).toBeInTheDocument();
    expect(screen.getByText('Bankbewegungen')).toBeInTheDocument();
    expect(screen.getByText('RE-2677')).toBeInTheDocument();
    expect(
      screen.getByText(/Sonnenhof GmbH · Relaunch · 01\.03\.2027 · 255,00/),
    ).toBeInTheDocument();
    expect(screen.getByText(/\+255,00/)).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /^RE-2677/ }));
    expect(onOpen).toHaveBeenCalledWith(`/invoices/${id(2)}`, undefined);
    expect(requests(network).every((url) => url.searchParams.get('q') === 'sonnen')).toBe(true);
  });

  it('does not ask for one character and asks once per pause', async () => {
    const network = scriptedFetch(() => json({ items: [] }));
    const user = userEvent.setup();
    render(
      <Shell fetch={network.fetch}>
        <Palette query="" onOpen={vi.fn()} />
      </Shell>,
    );
    const field = await screen.findByRole('combobox');
    await user.type(field, 's');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(network.calls).toHaveLength(0);
    await user.type(field, 'onne');
    await waitFor(() => {
      expect(network.calls).toHaveLength(1);
    });
    expect(requests(network)[0]?.searchParams.get('q')).toBe('sonne');
  });

  it('shows a quiet note when the search fails', async () => {
    const network = scriptedFetch(() => apiFailure(500, 'INTERNAL'));
    const user = userEvent.setup();
    render(
      <Shell fetch={network.fetch}>
        <Palette query="" onOpen={vi.fn()} />
      </Shell>,
    );
    await user.type(await screen.findByRole('combobox'), 'sonnen');
    expect(await screen.findByText('Die Suche ist gerade nicht erreichbar.')).toBeInTheDocument();
  });

  it('sends products and bank movements to their list with the title as text', async () => {
    const network = scriptedFetch(() =>
      json({
        items: [
          { ...hits[0], entityType: 'product', title: 'Website-Pflege', subtitle: 'P-100' },
          { ...hits[2], title: 'Papierhaus Nord GmbH' },
        ],
      }),
    );
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(
      <Shell fetch={network.fetch}>
        <Palette query="" onOpen={onOpen} />
      </Shell>,
    );
    await user.type(await screen.findByRole('combobox'), 'pflege');
    await user.click(await screen.findByRole('option', { name: /Website-Pflege/ }));
    expect(onOpen).toHaveBeenCalledWith('/products', { q: 'Website-Pflege' });
    await user.click(screen.getByRole('option', { name: /Papierhaus/ }));
    expect(onOpen).toHaveBeenLastCalledWith('/bank', { q: 'Papierhaus Nord GmbH' });
  });
});

// ── timeline ────────────────────────────────────────────────────────────────────────────────

const activity = (n: number, change: Partial<Activity>): Activity => ({
  id: id(100 + n),
  entityType: 'invoice',
  entityId: id(2),
  contactId: id(1),
  kind: 'document_finalized',
  occurredAt: '2027-03-01T09:00:00.000Z',
  actor: { kind: 'user', id: id(9) },
  ref: {},
  ...change,
});

const EMPTY = { title: 'Noch keine Ereignisse', description: 'Hier erscheint, was passiert.' };

describe('ActivityTimeline', () => {
  it('writes each activity in words and marks the kind', async () => {
    const items = [
      activity(1, { kind: 'document_paid' }),
      activity(2, { kind: 'payment_allocated', ref: { amountCents: 25500 } }),
      activity(3, { kind: 'document_sent', actor: { kind: 'job', label: 'delivery.send' } }),
      activity(4, { kind: 'document_finalized', ref: { number: 'RE-2677', amountCents: 25500 } }),
    ];
    const network = scriptedFetch(() => json({ items, total: 4 }));
    render(
      <Shell fetch={network.fetch}>
        <ActivityTimeline entityType="invoice" entityId={id(2)} empty={EMPTY} />
      </Shell>,
    );
    const list = await screen.findByRole('list', { name: 'Zeitleiste' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.getAttribute('data-kind'))).toEqual([
      'payment-matched',
      'payment-matched',
      'sent',
      'committed',
    ]);
    expect(screen.getByText('Vollständig bezahlt')).toBeInTheDocument();
    expect(screen.getByText('255,00 € zugeordnet')).toBeInTheDocument();
    expect(screen.getByText('Rechnung versendet')).toBeInTheDocument();
    expect(screen.getByText('Rechnung RE-2677 festgeschrieben')).toBeInTheDocument();
    const call = requests(network)[0];
    expect(call?.pathname).toBe('/api/v1/activities');
    expect(call?.searchParams.get('entityType')).toBe('invoice');
    expect(call?.searchParams.get('entityId')).toBe(id(2));
  });

  it('names the changed fields of a contact in German, an unknown field neutrally', async () => {
    const items = [
      activity(1, {
        entityType: 'contact',
        kind: 'contact_updated',
        ref: { fields: ['displayName', 'addresses', 'paymentTermDays', 'someNewField'] },
      }),
    ];
    const network = scriptedFetch(() => json({ items, total: 1 }));
    render(
      <Shell fetch={network.fetch}>
        <ActivityTimeline entityType="contact" entityId={id(1)} empty={EMPTY} />
      </Shell>,
    );
    expect(
      await screen.findByText('Geändert: Name, Anschriften, Zahlungsziel, weitere Angaben'),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/displayName|paymentTermDays|someNewField/);
  });

  it('names a correction and a cancellation by their kind', async () => {
    const items = [
      activity(1, { kind: 'document_cancelled', ref: { documentKind: 'invoice' } }),
      activity(3, {
        kind: 'document_finalized',
        ref: { documentKind: 'correction', correctionKind: 'cancellation', number: 'ST-1' },
      }),
      activity(2, {
        kind: 'document_finalized',
        ref: { documentKind: 'correction', correctionKind: 'partial', number: 'KR-1' },
      }),
    ];
    const network = scriptedFetch(() => json({ items, total: items.length }));
    render(
      <Shell fetch={network.fetch}>
        <ActivityTimeline entityType="invoice" entityId={id(2)} empty={EMPTY} />
      </Shell>,
    );
    expect(await screen.findByText('Rechnung storniert')).toBeInTheDocument();
    expect(screen.getByText('Storno ST-1 festgeschrieben')).toBeInTheDocument();
    expect(screen.getByText('Korrektur KR-1 festgeschrieben')).toBeInTheDocument();
  });

  it('offers the older events and loads all of them on request', async () => {
    const network = scriptedFetch((call) => {
      const limit = new URL(call.url).searchParams.get('limit');
      return json({ items: [activity(1, {})], total: limit === '200' ? 1 : 7 });
    });
    const user = userEvent.setup();
    render(
      <Shell fetch={network.fetch}>
        <ActivityTimeline entityType="invoice" entityId={id(2)} empty={EMPTY} />
      </Shell>,
    );
    await user.click(await screen.findByRole('button', { name: /6 ältere Ereignisse/ }));
    await waitFor(() => {
      expect(requests(network).map((url) => url.searchParams.get('limit'))).toEqual(['20', '200']);
    });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /ältere Ereignisse/ })).toBeNull();
    });
  });

  it('shows the empty state and the error state', async () => {
    const empty = scriptedFetch(() => json({ items: [], total: 0 }));
    const { unmount } = render(
      <Shell fetch={empty.fetch}>
        <ActivityTimeline entityType="contact" entityId={id(1)} empty={EMPTY} />
      </Shell>,
    );
    expect(await screen.findByText('Noch keine Ereignisse')).toBeInTheDocument();
    unmount();
    const broken = scriptedFetch(() => apiFailure(500, 'INTERNAL'));
    render(
      <Shell fetch={broken.fetch}>
        <ActivityTimeline entityType="contact" entityId={id(1)} empty={EMPTY} />
      </Shell>,
    );
    expect(
      await screen.findByText('Die Zeitleiste konnte nicht geladen werden.'),
    ).toBeInTheDocument();
  });
});

// ── documents of a contact ──────────────────────────────────────────────────────────────────

const invoiceItem = (n: number, change: Record<string, unknown>) => ({
  id: id(200 + n),
  kind: 'invoice',
  status: 'open',
  isOverdue: false,
  number: `RE-${String(2670 + n)}`,
  contactId: id(1),
  recipientName: 'Sonnenhof GmbH',
  subject: null,
  invoiceDate: '2027-03-01',
  dueDate: '2027-03-15',
  grossCents: 25500,
  openCents: 25500,
  finalizedAt: '2027-03-01T09:00:00.000Z',
  firstSentAt: null,
  updatedAt: '2027-03-01T09:00:00.000Z',
  ...change,
});

const receiptItem = {
  id: id(300),
  status: 'paid',
  isOverdue: false,
  direction: 'expense',
  number: 'ER-4711',
  contactId: id(1),
  counterpartyName: 'Sonnenhof GmbH',
  receiptDate: '2027-03-04',
  dueDate: null,
  grossCents: 4990,
  openCents: 0,
  categoryName: null,
  itemCount: 1,
  hasFile: true,
  finalizedAt: '2027-03-04T09:00:00.000Z',
  createdAt: '2027-03-04T09:00:00.000Z',
};

describe('ContactDocuments', () => {
  it('lists invoices, corrections and receipts of the contact, newest first, with links', async () => {
    const network = scriptedFetch((call) => {
      const path = new URL(call.url).pathname;
      if (path === '/api/v1/invoices') {
        const kind = new URL(call.url).searchParams.get('kind');
        return json({
          items:
            kind === 'correction'
              ? [invoiceItem(2, { kind: 'correction', number: 'KR-1', invoiceDate: '2027-03-05' })]
              : [invoiceItem(1, {})],
        });
      }
      return json({ items: [receiptItem] });
    });
    render(
      <Shell fetch={network.fetch}>
        <ContactDocuments contactId={id(1)} empty={EMPTY} />
      </Shell>,
    );
    const table = await screen.findByRole('table', { name: 'Dokumente des Kontakts' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(
      within(rows[0] as HTMLElement).getByRole('link', { name: 'Korrektur KR-1' }),
    ).toHaveAttribute('href', `/corrections/${id(202)}`);
    expect(
      within(rows[1] as HTMLElement).getByRole('link', { name: 'Beleg ER-4711' }),
    ).toHaveAttribute('href', `/receipts/${id(300)}`);
    expect(
      within(rows[2] as HTMLElement).getByRole('link', { name: 'Rechnung RE-2671' }),
    ).toHaveAttribute('href', `/invoices/${id(201)}`);
    for (const url of requests(network)) expect(url.searchParams.get('contactId')).toBe(id(1));
  });

  it('shows the empty state when there is nothing', async () => {
    const network = scriptedFetch(() => json({ items: [] }));
    render(
      <Shell fetch={network.fetch}>
        <ContactDocuments contactId={id(1)} empty={EMPTY} />
      </Shell>,
    );
    expect(await screen.findByText('Noch keine Ereignisse')).toBeInTheDocument();
  });

  it('shows an error when a list cannot be loaded', async () => {
    const network = scriptedFetch((call) =>
      new URL(call.url).pathname === '/api/v1/invoices'
        ? apiFailure(500, 'INTERNAL')
        : json({ items: [] }),
    );
    render(
      <Shell fetch={network.fetch}>
        <ContactDocuments contactId={id(1)} empty={EMPTY} />
      </Shell>,
    );
    expect(
      await screen.findByText('Die Dokumente konnten nicht geladen werden.'),
    ).toBeInTheDocument();
  });
});
