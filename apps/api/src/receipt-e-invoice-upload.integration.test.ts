// An e-invoice uploaded by hand (RCP-13, R-KU-05) is filled from its structured data – the AI does
// not read it on its own, even with reading receipts switched on (RCP-14): the receipts and the AI
// module together, over HTTP, with the fake provider. A plain PDF next to it is read, so the
// set-up is shown to work. Invented data only.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { receiptUploadResponseSchema, type ReceiptUploadResponse } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createFakeAi, type FakeAi } from './kernel/ai/testing.ts';
import { composeApp } from './kernel/app-factory.ts';
import { createHandlerIndex } from './kernel/bootstrap.ts';
import { runAsSystem } from './kernel/ctx/unit-of-work.ts';
import { deliverEvent } from './kernel/events/dispatcher.ts';
import { startJobWorkers } from './kernel/jobs/runner.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
} from './kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from './kernel/testing/test-sessions.ts';
import { createAiModule } from './modules/ai/module.ts';
import { receiptsModule } from './modules/receipts/module.ts';

let bed: Testbed;
let fake: FakeAi;
let owner: string;
let app: ReturnType<typeof composeApp>;
let settle: () => Promise<void>;

const fixture = (name: string): Uint8Array =>
  readFileSync(
    fileURLToPath(
      new URL(`../../../packages/domain/src/e-invoice/read/fixtures/${name}`, import.meta.url),
    ),
  );

/** A hybrid PDF (ZUGFeRD / Factur-X) with the XML as an embedded file, uncompressed. */
function zugferdPdf(xml: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n` +
      `2 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Length ${String(xml.length)} >>\nstream\n`,
  );
  const tail = encoder.encode('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
  return new Uint8Array([...head, ...xml, ...tail]);
}

const plainPdf = (label: string): Uint8Array =>
  new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ${label}\n%%EOF\n`);

function call(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { [TEST_SESSION_HEADER]: owner };
  if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
  let payload: string | FormData | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  return Promise.resolve(
    app.request(`/api/v1${path}`, {
      method,
      headers,
      ...(payload === undefined ? {} : { body: payload }),
    }),
  );
}

async function json(response: Response, status = 200): Promise<unknown> {
  const text = await response.text();
  expect(response.status, text).toBe(status);
  return JSON.parse(text) as unknown;
}

async function upload(bytes: Uint8Array, name: string): Promise<ReceiptUploadResponse> {
  const form = new FormData();
  form.append('file', new File([new Uint8Array(bytes)], name));
  return receiptUploadResponseSchema.parse(
    await json(await call('POST', '/receipts/upload', form), 201),
  );
}

const aiCallsFor = async (receiptId: string) =>
  (await bed.inWorkspace(bed.workspaces.a, (ctx) => ctx.db.select().from(schema.aiCalls))).filter(
    (row) => row.subjectId === receiptId,
  );

beforeAll(async () => {
  bed = await startTestbed();
  fake = createFakeAi();
  const aiModule = createAiModule({
    policy: { allowPrivateHosts: false },
    providerFor: fake.factory,
  });
  const modules = [receiptsModule, aiModule] as const;
  const handlers = createHandlerIndex(modules);
  await startJobWorkers(bed.runtime, bed.queue, aiModule.jobs ?? [], handlers, TEST_JOB_SETTINGS);
  app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
      },
    },
    modules,
  );
  owner = bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.a.id });
  // Events go straight to the handlers of these two modules; jobs run from the queue.
  settle = async () => {
    for (let round = 0; round < 40; round += 1) {
      const events = await runAsSystem(bed.runtime, 'test.deliver', (system) =>
        system.db
          .select()
          .from(schema.outboxEvents)
          .orderBy(asc(schema.outboxEvents.occurredAt), asc(schema.outboxEvents.id)),
      );
      let delivered = 0;
      for (const event of events) {
        for (const handler of handlers.forEvent(event.type, event.version)) {
          const result = await deliverEvent(bed.runtime, handlers, {
            eventId: event.id,
            workspaceId: event.workspaceId,
            handler: handler.name,
          });
          if (result === 'delivered') delivered += 1;
        }
      }
      const processed = await bed.queue.drain();
      if (delivered === 0 && processed === 0) return;
    }
    throw new Error('settle(): events or jobs keep coming');
  };
  // Reading receipts with the AI is switched on, with the agreement.
  await json(await call('PUT', '/ai/settings/key', { apiKey: 'sk-test-Erfunden-2027-RX8v' }));
  await json(
    await call('PUT', '/ai/settings', {
      model: 'claude-opus-5-5',
      baseUrl: null,
      enabledCapabilities: ['receipt_extraction'],
      monthlyCallLimit: 50,
      acceptDataTransfer: true,
    }),
  );
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

beforeEach(() => {
  fake.reset();
});

describe('an uploaded e-invoice and the AI (RCP-13, RCP-14)', () => {
  it('R-KU-05: an XML e-invoice is not read by the AI on its own; a plain PDF is', async () => {
    const xml = await upload(fixture('cii-xrechnung.xml'), 'xrechnung.xml');
    expect(xml.receipt.source).toBe('e_invoice');
    await settle();
    expect(fake.records).toHaveLength(0);
    expect(await aiCallsFor(xml.receipt.id)).toEqual([]);

    const plain = await upload(plainPdf('ki-gegenprobe'), 'beleg.pdf');
    expect(plain.receipt.source).toBe('upload');
    await settle();
    expect(fake.records).toHaveLength(1);
    expect(await aiCallsFor(plain.receipt.id)).toHaveLength(1);
  });

  it('R-KU-05: a ZUGFeRD PDF is not read on its own; "Mit KI lesen" by hand stays as for the inbox', async () => {
    const hybrid = await upload(zugferdPdf(fixture('ubl-invoice.xml')), 'hybrid.pdf');
    expect(hybrid.eInvoice).toMatchObject({ syntax: 'ubl', embedded: true });
    await settle();
    expect(fake.records).toHaveLength(0);

    // By hand: a PDF can be read, an XML original cannot (unchanged from the inbox's drafts).
    expect((await call('POST', `/ai/receipts/${hybrid.receipt.id}/extract`)).status).toBe(202);
    await settle();
    expect(fake.records).toHaveLength(1);
    const xml = await upload(fixture('ubl-invoice.xml'), 'peppol.xml');
    const refused = await call('POST', `/ai/receipts/${xml.receipt.id}/extract`);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: 'AI_FILE_UNSUITABLE', details: { reason: 'file_missing' } },
    });
  });
});
