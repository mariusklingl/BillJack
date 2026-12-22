// A stand-in for the AI provider of the end-to-end stack: an HTTPS server on localhost that speaks
// just enough of the Messages API of the Claude provider (kernel/ai/claude.ts) – nothing leaves the
// machine and no real key is involved. It reads the invented receipts of the tests (plain text in
// an uncompressed PDF: the sender in 16-point bold, "Rechnungsnummer: …", "Rechnungsdatum: …",
// "Gesamtbetrag: … EUR") and answers with the structured output the receipt extractor asks for.
// The reason it gives ends in "(Testantwort)" so that a test can tell it from a real answer;
// E2E_FAKE_AI_NATURAL=1 leaves the marker out (the screenshot run). The certificate is
// issued for `localhost` on every start; the worker trusts it through NODE_EXTRA_CA_CERTS.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { resolve } from 'node:path';

export function createTlsFiles(directory) {
  mkdirSync(directory, { recursive: true });
  const key = resolve(directory, 'fake-ai-key.pem');
  const cert = resolve(directory, 'fake-ai-cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '2',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  );
  return { key, cert };
}

const NATURAL = process.env['E2E_FAKE_AI_NATURAL'] === '1';

// The PDF writes umlauts as octal escapes (\\374); read them back.
const unescape = (text) =>
  text.replace(/\\([0-7]{3})/g, (_all, code) => String.fromCharCode(Number.parseInt(code, 8)));
const field = (text, label) => {
  const found =
    new RegExp(`${label}: ([^\\n\\r]+?)\\) Tj`).exec(text)?.[1] ??
    new RegExp(`${label}: ([^\\n\\r)]+)`).exec(text)?.[1];
  return found === undefined ? null : unescape(found).trim();
};

/** The supplier: the sender line, a text run in 16-point bold at the top left of the page. */
const supplier = (text) => {
  const found = /\/F2 16 Tf\s+1 0 0 1 56\.0 780 Tm\s+\((.+?)\) Tj/.exec(text)?.[1];
  return found === undefined ? null : unescape(found).trim();
};

/** `03.06.2026` → `2026-06-03` */
const isoDate = (german) => {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(german ?? '');
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
};

function cents(text) {
  const match = /Gesamtbetrag: ([\d.]+),(\d{2}) EUR/.exec(text);
  return match ? Number(`${match[1].replaceAll('.', '')}${match[2]}`) : null;
}

/** The structured answer for one request of the receipt extractor. */
function extraction(blocks) {
  const document = blocks.find((block) => block.type === 'document' || block.type === 'image');
  const prompt = blocks.find((block) => block.type === 'text')?.text ?? '';
  const printed = document ? Buffer.from(document.source.data, 'base64').toString('latin1') : '';
  const categories = [...prompt.matchAll(/^([0-9a-f-]{36}): (.+)$/gm)].map((m) => ({
    id: m[1],
    name: m[2],
  }));
  const wanted = field(printed, 'Kategorie');
  const category =
    categories.find((entry) => wanted && entry.name.includes(wanted)) ?? categories[0] ?? null;
  const total = cents(printed);
  return {
    counterparty_name: supplier(printed),
    receipt_number: field(printed, 'Rechnungsnummer'),
    receipt_date: isoDate(field(printed, 'Rechnungsdatum')),
    due_date: null,
    service_date: null,
    currency: 'EUR',
    total_cents: total,
    category_id: category?.id ?? null,
    items:
      total === null
        ? []
        : [
            {
              description: 'Leistung laut Beleg',
              amount_cents: total,
              category_id: category?.id ?? null,
            },
          ],
    confidence: {
      counterparty_name: 'high',
      receipt_number: 'high',
      receipt_date: 'high',
      total_cents: 'high',
      items: 'medium',
      category_id: 'medium',
    },
    reason: NATURAL
      ? 'Rechnung eines Lieferanten für eine Dienstleistung; die Kategorie passt zur Art der Leistung.'
      : 'Rechnung eines Lieferanten (Testantwort).',
  };
}

/** Starts the fake provider; returns a function that closes it. */
export async function startFakeAi({ port, tlsDirectory }) {
  const { key, cert } = createTlsFiles(tlsDirectory);
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        // not JSON: answer as an empty request
      }
      const content = body.messages?.[0]?.content;
      const answer = Array.isArray(content) ? JSON.stringify(extraction(content)) : 'OK';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: 'msg_e2e_fake',
          type: 'message',
          role: 'assistant',
          model: body.model ?? 'claude-opus-5-5',
          content: [{ type: 'text', text: answer }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1200, output_tokens: 180 },
        }),
      );
    });
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', done));
  return { cert, close: () => server.close() };
}
