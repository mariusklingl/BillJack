// Demo data: one invented year of a web freelancer, filled into a signed-in workspace through the
// public API of the running app (the same routes the browser uses – no SQL, no shortcuts).
//
//   DEMO_API_URL     where the API runs            (default http://127.0.0.1:3000)
//   DEMO_ORIGIN      the address of the web app    (default http://127.0.0.1:5173)
//   DEMO_EMAIL, DEMO_PASSWORD, DEMO_TOTP_SECRET   the owner of the workspace (first start done)
//   DEMO_CONFIRM     the exact name of the workspace that is filled
//
// The run is deterministic (a fixed pseudo-random sequence, fixed dates in 2026) and idempotent:
// a workspace that already has invoices is left alone. It refuses `NODE_ENV=production` and any
// API that is not on this machine. A local address can still lead somewhere else (a tunnel, a
// proxy), so nothing is written until `DEMO_CONFIRM` names the workspace the sign-in landed in.
// Every name, address, IBAN and amount is invented.
import { camt053, n26Csv, type BankRow } from './demo-data/bank-files.ts';
import { ApiError, DemoClient } from './demo-data/client.ts';
import { inventedIban } from './demo-data/iban.ts';
import { sampleReceiptPdf } from './demo-data/sample-pdf.ts';

const apiUrl = (process.env['DEMO_API_URL'] ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const origin = process.env['DEMO_ORIGIN'] ?? 'http://127.0.0.1:5173';

function refuseUnsafeTargets(): void {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error(
      'The demo data are never filled into a production system (NODE_ENV=production).',
    );
  }
  const host = new URL(apiUrl).hostname;
  const local =
    ['127.0.0.1', 'localhost', '[::1]'].includes(host) || /\.(localhost|test)$/.test(host);
  if (!local) throw new Error(`The demo data go only to an API on this machine, not to ${host}.`);
}

/** A fixed pseudo-random sequence (mulberry32): the same year on every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const next = random(20261215);
const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
const between = (low: number, high: number): number => low + Math.floor(next() * (high - low + 1));

/** `2026-01-05` plus a number of days, as text (UTC, no time zone surprises). */
function addDays(date: string, days: number): string {
  const moment = new Date(`${date}T12:00:00Z`);
  moment.setUTCDate(moment.getUTCDate() + days);
  return moment.toISOString().slice(0, 10);
}
const LAST_DAY = '2026-12-10';
const isoMonth = (date: string): string => date.slice(0, 7);

// ─────────────────────────────── the invented people and things ───────────────────────────────

const CUSTOMERS = [
  { name: 'Hafenlicht Verlag GmbH', city: 'Hamburg', zip: '20457', street: 'Kaistraße 4' },
  { name: 'Brunnenhof Catering', city: 'Lübeck', zip: '23552', street: 'Wakenitzufer 12' },
  { name: 'Praxis Dr. Lindqvist', city: 'Kiel', zip: '24103', street: 'Holstenstraße 31' },
  { name: 'Segelmacherei Tiedemann', city: 'Flensburg', zip: '24937', street: 'Schiffbrücke 7' },
  { name: 'Kornblume Naturkost', city: 'Rostock', zip: '18055', street: 'Kröpeliner Straße 20' },
  {
    name: 'Studio Weitblick Architekten',
    city: 'Schwerin',
    zip: '19053',
    street: 'Schlossstraße 9',
  },
  {
    name: 'Bergmann & Holm Steuerberatung',
    city: 'Hamburg',
    zip: '22085',
    street: 'Mundsburger Damm 18',
  },
  { name: 'Fahrradwerkstatt Rückenwind', city: 'Bremen', zip: '28195', street: 'Faulenstraße 55' },
] as const;

const SUPPLIERS = [
  { name: 'Wolkenhost GmbH', category: 'hosting_domains', cents: 2990, monthly: true },
  { name: 'Pixelwerk Software AG', category: 'software_subscriptions', cents: 2400, monthly: true },
  { name: 'Hafenblick Cowork', category: 'rent_coworking', cents: 18000, monthly: true },
  { name: 'Nordnetz Mobilfunk', category: 'phone_internet', cents: 2999, monthly: true },
] as const;

const SERVICES = [
  ['Relaunch Unternehmensseite', 45000],
  ['Wartung und Updates', 19000],
  ['Onlineshop Grundgerüst', 240000],
  ['Suchmaschinen-Optimierung', 38000],
  ['Gestaltung Newsletter-Vorlage', 29000],
  ['Barrierefreiheits-Prüfung', 52000],
  ['Pflege Inhalte (Stunden)', 6500],
  ['Fotografie-Einbindung', 14000],
] as const;

const ONE_OFFS = [
  ['Büro-Papeterie Nordland', 'office_supplies', 4290],
  ['Büro-Papeterie Nordland', 'office_supplies', 1890],
  ['Fortbildung Webwerkstatt Kiel', 'training', 18000],
  ['Fortbildung Webwerkstatt Kiel', 'training', 9500],
  ['Druckerei Möwenpost', 'marketing', 7400],
  ['Druckerei Möwenpost', 'marketing', 3900],
  ['Bahnreisen Nord', 'travel_other', 4690],
  ['Bahnreisen Nord', 'travel_other', 5880],
  ['Kanzlei Rehder Rechtsberatung', 'legal_tax_advice', 23800],
  ['Zubehör Kabelwerk', 'office_supplies', 3150],
  ['Messe-Service Küstenforum', 'marketing', 12900],
  ['Büro-Papeterie Nordland', 'office_supplies', 2290],
  ['Zubehör Kabelwerk', 'office_supplies', 1990],
] as const;

/** What a supplier's invoice line says, by category (the table of the sample PDF). */
const LINE_TEXT: Readonly<Record<string, string>> = {
  hosting_domains: 'Webhosting und Domain',
  software_subscriptions: 'Software-Abonnement',
  rent_coworking: 'Coworking-Arbeitsplatz',
  phone_internet: 'Mobilfunk und Internet',
  office_supplies: 'Büromaterial',
  training: 'Fortbildung',
  marketing: 'Druck und Werbung',
  travel_other: 'Bahnreise',
  legal_tax_advice: 'Rechtsberatung',
  depreciation_movable: 'Laptop 14 Zoll',
};

/** The invoices that stay unpaid or are paid in part – the rest of the year is settled. */
const UNPAID_INVOICE = 33;
const PARTLY_PAID_INVOICE = 36;
/** Payments that fall into the last month, so December has income as well as expenses. */
const PAID_IN_DECEMBER: Readonly<Record<number, string>> = { 35: '2026-12-03', 36: '2026-12-08' };
/** A receipt that nobody has paid yet (the worklist shows it). */
const UNPAID_RECEIPT = 'B-012';

type Invoice = { id: string; number: string; date: string; grossCents: number; contact: string };

async function main(): Promise<void> {
  refuseUnsafeTargets();
  const email = process.env['DEMO_EMAIL'];
  const password = process.env['DEMO_PASSWORD'];
  const totpSecret = process.env['DEMO_TOTP_SECRET'];
  if (!email || !password || !totpSecret) {
    throw new Error(
      'DEMO_EMAIL, DEMO_PASSWORD and DEMO_TOTP_SECRET name the owner of the workspace.',
    );
  }
  const api = new DemoClient(apiUrl, origin, { email, password, totpSecret });
  await api.signIn();

  const session = await api.get<{ activeWorkspace?: { name: string } }>('/session');
  const workspace = session.activeWorkspace?.name;
  if (workspace === undefined) throw new Error('The sign-in has no active workspace.');

  const existing = await api.get<{ items: unknown[] }>('/invoices?limit=1');
  if (existing.items.length > 0) {
    console.log('The workspace already has invoices – nothing to do.');
    return;
  }
  // The last check before the first write: the person names the workspace that is filled.
  if (process.env['DEMO_CONFIRM'] !== workspace) {
    throw new Error(
      `The demo data would be written into the workspace "${workspace}". ` +
        'Set DEMO_CONFIRM to exactly this name to confirm.',
    );
  }

  // ── the business ──
  const profile = await api.get<Record<string, unknown>>('/settings/company');
  if (profile['name'] === null) {
    const { logo: _logo, missing: _missing, updatedAt: _updatedAt, ...fields } = profile;
    await api.put('/settings/company', {
      ...fields,
      name: 'Nordlicht Webstudio',
      owner: 'Jana Petersen',
      legalForm: 'Einzelunternehmen',
      street: 'Speicherweg 3',
      zip: '24103',
      city: 'Kiel',
      phone: '0431 5550100',
      email: 'rechnung@nordlicht-webstudio.billjack.example',
      website: 'https://nordlicht-webstudio.billjack.example',
      taxNumber: '12/345/67890',
      ownPrivateIbans: [inventedIban(9100000001)],
    });
  }
  const periods = await api.get<{ periods: unknown[] }>('/settings/tax-status');
  if (periods.periods.length === 0) {
    await api.post('/settings/tax-status', {
      validFrom: '2026-01-01',
      regime: 'small_business',
      isFoundingYear: false,
      incomeType: 'freelance',
      reason: 'Kleinunternehmerregelung seit Beginn der Selbständigkeit',
    });
  }
  const bankDetails = await api.get<{ items: unknown[] }>('/settings/bank-details');
  const mainIban = inventedIban(1000000001);
  if (bankDetails.items.length === 0) {
    await api.post('/settings/bank-details', {
      bankName: 'Beispielbank Kiel',
      holder: 'Jana Petersen',
      iban: mainIban,
      bic: null,
      showOnDocuments: true,
    });
  }

  const categories = await api.get<{
    items: { id: string; key: string | null; allowsDirect: boolean }[];
  }>('/categories');
  const categoryId = (key: string): string => {
    const found = categories.items.find((category) => category.key === key);
    if (!found) throw new Error(`Category ${key} does not exist.`);
    return found.id;
  };
  const directKeys = categories.items
    .filter((category) => category.allowsDirect && category.key !== null)
    .map((category) => category.key as string)
    .filter(
      (key) =>
        ![
          'private_withdrawal',
          'private_deposit',
          'internal_transfer',
          'income_tax_prepayment',
          'bank_fees',
          'fees_insurance',
          'other_income',
          'vat_payment',
          'vat_refund',
          'asset_sale',
        ].includes(key),
    );

  // ── contacts ──
  const contacts: { id: string; name: string; number: string }[] = [];
  for (const [index, customer] of CUSTOMERS.entries()) {
    const slug = customer.name
      .toLowerCase()
      .replace(/[^a-z]+/g, '-')
      .replace(/^-|-$/g, '');
    const created = await api.post<{ id: string; number: string }>('/contacts', {
      kind: 'organization',
      roles: ['customer'],
      salutation: null,
      title: null,
      firstName: null,
      lastName: null,
      nameAddition: null,
      organizationName: customer.name,
      parentOrganizationId: null,
      position: null,
      formOfAddress: 'formal',
      paymentTermDays: index % 4 === 3 ? 30 : null,
      isBusiness: true,
      vatId: null,
      notes: null,
      customFields: {},
      addresses: [
        {
          label: null,
          street: customer.street,
          addressAddition: null,
          zip: customer.zip,
          city: customer.city,
          country: 'DE',
          isBilling: true,
        },
      ],
      channels: [
        {
          kind: 'email',
          value: `buero@${slug}.billjack.example`,
          label: null,
          isBillingEmail: true,
        },
      ],
      bankAccounts: [],
    });
    contacts.push({ id: created.id, name: customer.name, number: created.number });
  }
  const supplierIds = new Map<string, string>();
  for (const name of new Set([...SUPPLIERS.map((s) => s.name), ...ONE_OFFS.map((o) => o[0])])) {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z]+/g, '-')
      .replace(/^-|-$/g, '');
    if (supplierIds.size >= 4) break;
    const created = await api.post<{ id: string }>('/contacts', {
      kind: 'organization',
      roles: ['supplier'],
      salutation: null,
      title: null,
      firstName: null,
      lastName: null,
      nameAddition: null,
      organizationName: name,
      parentOrganizationId: null,
      position: null,
      formOfAddress: 'formal',
      paymentTermDays: null,
      isBusiness: true,
      vatId: null,
      notes: null,
      customFields: {},
      addresses: [],
      channels: [
        {
          kind: 'email',
          value: `service@${slug}.billjack.example`,
          label: null,
          isBillingEmail: true,
        },
      ],
      bankAccounts: [],
    });
    supplierIds.set(name, created.id);
  }

  // ── invoices: forty over the year, in the order of their dates ──
  type Spec = {
    index: number;
    date: string;
    contact: (typeof contacts)[number];
    items: { name: string; qty: number; cents: number }[];
  };
  const specs: Spec[] = [];
  for (let index = 0; index < 40; index += 1) {
    const date = addDays('2026-01-07', Math.round((index * 328) / 39));
    const count = between(1, 3);
    const items = Array.from({ length: count }, () => {
      const [name, cents] = pick(SERVICES);
      return { name, qty: cents < 10000 ? between(2, 12) : 1, cents };
    });
    specs.push({
      index,
      date,
      contact: contacts[(index * 3 + between(0, 2)) % contacts.length]!,
      items,
    });
  }
  // The last two invoices are paid in December: a sizeable amount each, so the month has income.
  specs[35]!.items = [
    { name: SERVICES[0][0], qty: 1, cents: SERVICES[0][1] },
    { name: SERVICES[5][0], qty: 1, cents: SERVICES[5][1] },
  ];
  specs[36]!.items = [
    { name: SERVICES[3][0], qty: 1, cents: SERVICES[3][1] },
    { name: SERVICES[1][0], qty: 2, cents: SERVICES[1][1] },
  ];
  const DRAFTS = new Set([38, 39]);
  const invoices = new Map<number, Invoice>();
  for (const spec of specs) {
    const draft = await api.post<{ id: string; revision: number }>('/invoices', {});
    const customer = CUSTOMERS[contacts.indexOf(spec.contact)]!;
    const items = spec.items.map((item) => ({
      productId: null,
      name: item.name,
      description: null,
      quantityMilli: item.qty * 1000,
      unit: null,
      unitPriceCents: item.cents,
      discount: null,
    }));
    const saved = await api.put<{ revision: number }>(`/invoices/${draft.id}`, {
      revision: draft.revision,
      content: {
        contactId: spec.contact.id,
        recipient: {
          name: customer.name,
          contactPerson: null,
          addressLines: [customer.street, `${customer.zip} ${customer.city}`],
          country: 'DE',
          vatId: null,
          number: spec.contact.number,
        },
        placeOfSupply: 'DE',
        invoiceDate: spec.date,
        serviceDate: spec.date,
        servicePeriodStart: null,
        servicePeriodEnd: null,
        paymentTermDays: 14,
        reference: null,
        subject: spec.items[0]!.name,
        headerText: 'Vielen Dank für den Auftrag. Ich stelle die folgenden Leistungen in Rechnung:',
        footerText:
          'Zahlbar bis zum {{invoice.due_date}} unter Angabe der Rechnungsnummer {{document.number}}.',
        items,
        totalDiscount: null,
        paymentCode: spec.index % 5 === 0,
      },
    });
    if (DRAFTS.has(spec.index)) continue;
    const done = await api.post<{
      id: string;
      number: string;
      grossCents?: number;
      totals?: { grossCents: number };
    }>(`/invoices/${draft.id}/finalize`, {
      revision: saved.revision,
      acknowledge: { thresholdExceeded: false, dateBeforeLastReason: null },
    });
    const gross = spec.items.reduce((sum, item) => sum + item.qty * item.cents, 0);
    invoices.set(spec.index, {
      id: draft.id,
      number: done.number,
      date: spec.date,
      grossCents: done.grossCents ?? done.totals?.grossCents ?? gross,
      contact: customer.name,
    });
  }

  // An XRechnung for one of them; a cancellation of another (R-STO).
  await api.post(`/invoices/${invoices.get(12)!.id}/e-invoice`, {});
  await api.post('/corrections/cancel', {
    invoiceId: invoices.get(5)!.id,
    reason: 'Auftrag wurde vom Kunden zurückgezogen',
  });

  // ── receipts: sixty, each with its PDF ──
  type Receipt = { id: string; number: string; date: string; cents: number; supplier: string };
  const receipts: Receipt[] = [];
  let receiptCount = 0;
  const createReceipt = async (
    supplier: string,
    category: string,
    cents: number,
    date: string,
    recurring: boolean,
    number: string,
  ): Promise<Receipt> => {
    const bytes = sampleReceiptPdf({
      supplier,
      number,
      date,
      grossCents: cents,
      description: LINE_TEXT[category] ?? 'Leistung',
      recipient: ['Nordlicht Webstudio', 'Jana Petersen', 'Speicherweg 3', '24103 Kiel'],
      lineCount: (receiptCount += 1) % 3 === 0 ? 2 : 1,
    });
    const uploaded = await api.upload<{ receipt: { id: string; revision: number } }>(
      '/receipts/upload',
      { name: `${number}.pdf`, type: 'application/pdf', bytes },
      { direction: 'expense' },
    );
    const saved = await api.put<{ revision: number }>(`/receipts/${uploaded.receipt.id}`, {
      revision: uploaded.receipt.revision,
      content: {
        direction: 'expense',
        number,
        receiptDate: date,
        contactId: supplierIds.get(supplier) ?? null,
        counterpartyName: supplier,
        serviceDate: null,
        servicePeriodStart: null,
        servicePeriodEnd: null,
        dueDate: null,
        isRecurring: recurring,
        original: null,
        reverseCharge: 'none',
        paymentMethod: 'bank',
        paidOn: null,
        selfMade: null,
        tags: [],
        notes: null,
        items: [
          {
            categoryId: categoryId(category),
            amountCents: cents,
            description: null,
            privateSharePct: 0,
            details: {},
            statedTax: null,
          },
        ],
      },
    });
    await api.post(`/receipts/${uploaded.receipt.id}/finalize`, { revision: saved.revision });
    return { id: uploaded.receipt.id, number, date, cents, supplier };
  };
  for (let month = 1; month <= 12; month += 1) {
    for (const [index, supplier] of SUPPLIERS.entries()) {
      const date = `2026-${String(month).padStart(2, '0')}-${String(3 + index * 6).padStart(2, '0')}`;
      if (date > LAST_DAY) continue;
      const number = `${supplier.name.slice(0, 2).toUpperCase()}-${String(month).padStart(2, '0')}${String(index + 1)}`;
      receipts.push(
        await createReceipt(supplier.name, supplier.category, supplier.cents, date, true, number),
      );
    }
  }
  for (const [index, [supplier, category, cents]] of ONE_OFFS.entries()) {
    const date = addDays('2026-02-11', index * 27);
    if (date > LAST_DAY) continue;
    receipts.push(
      await createReceipt(
        supplier,
        category,
        cents,
        date,
        false,
        `B-${String(index + 1).padStart(3, '0')}`,
      ),
    );
  }
  const laptop = await createReceipt(
    'Rechnerwerk Kiel',
    'depreciation_movable',
    180000,
    '2026-03-14',
    false,
    'RW-2026-17',
  );
  receipts.push(laptop);
  const laptopDetail = await api.get<{ items: { id: string }[] }>(`/receipts/${laptop.id}`);
  await api
    .post('/assets', {
      name: 'Laptop 14 Zoll für die Entwicklung',
      acquiredOn: laptop.date,
      method: 'linear',
      usefulLifeMonths: 36,
      categoryId: categoryId('depreciation_movable'),
      note: null,
      receiptId: laptop.id,
      receiptItemId: laptopDetail.items[0]!.id,
    })
    .catch((error: unknown) => {
      // The terms of an asset differ by method; the demo falls back to the one-year rule.
      if (!(error instanceof ApiError)) throw error;
      return api.post('/assets', {
        name: 'Laptop 14 Zoll für die Entwicklung',
        acquiredOn: laptop.date,
        method: 'one_year_digital',
        usefulLifeMonths: 12,
        categoryId: categoryId('depreciation_movable'),
        note: null,
        receiptId: laptop.id,
        receiptItemId: laptopDetail.items[0]!.id,
      });
    });

  // ── bank: the movements of the year ──
  const settled = [...invoices.entries()].filter(
    ([index]) => index !== 5 && index !== UNPAID_INVOICE && index !== PARTLY_PAID_INVOICE,
  );
  const rows: (BankRow & {
    kind: 'invoice' | 'receipt' | 'direct';
    target?: string;
    category?: string;
  })[] = [];
  for (const [index, invoice] of settled) {
    const date = PAID_IN_DECEMBER[index] ?? addDays(invoice.date, between(3, 18));
    rows.push({
      kind: 'invoice',
      target: invoice.id,
      date: date > LAST_DAY ? LAST_DAY : date,
      name: invoice.contact,
      iban: inventedIban(5000000000 + rows.length),
      reference: `Rechnung ${invoice.number}`,
      cents: invoice.grossCents,
    });
  }
  const partial = invoices.get(PARTLY_PAID_INVOICE);
  if (partial) {
    rows.push({
      kind: 'invoice',
      target: partial.id,
      date: PAID_IN_DECEMBER[PARTLY_PAID_INVOICE] ?? addDays(partial.date, 9),
      name: partial.contact,
      iban: inventedIban(5000000100),
      reference: `Anzahlung ${partial.number}`,
      cents: Math.round(partial.grossCents / 2),
    });
  }
  for (const receipt of receipts) {
    if (receipt.number === UNPAID_RECEIPT) continue;
    const date = addDays(receipt.date, between(1, 5));
    rows.push({
      kind: 'receipt',
      // (a payment that would fall after the end of the data is booked on the last day)
      target: receipt.id,
      date: date > LAST_DAY ? LAST_DAY : date,
      name: receipt.supplier,
      iban: inventedIban(6000000000 + rows.length),
      reference: `Beleg ${receipt.number}`,
      cents: -receipt.cents,
    });
  }
  for (let month = 1; month <= 12; month += 1) {
    const mm = String(month).padStart(2, '0');
    const when = (day: number): string => `2026-${mm}-${String(day).padStart(2, '0')}`;
    // The last month of the data ends on the 10th: its fixed payments fall on the 8th.
    const day = month === 12 ? 8 : 28;
    const monthly: [string, string, string, number][] = [
      ['Beispielbank Kiel', `Kontoführung ${mm}/2026`, 'bank_fees', -990],
      ['Nordstern Versicherungen', `Berufshaftpflicht ${mm}/2026`, 'fees_insurance', -4250],
      ['Jana Petersen', `Privatentnahme ${mm}/2026`, 'private_withdrawal', -150000],
    ];
    for (const [name, reference, category, cents] of monthly) {
      if (when(day) > LAST_DAY) continue;
      rows.push({ kind: 'direct', category, date: when(day), name, reference, cents });
    }
  }
  for (const [quarter, day] of [
    ['2026-03-10', 'I'],
    ['2026-06-10', 'II'],
    ['2026-09-10', 'III'],
  ] as const) {
    rows.push({
      kind: 'direct',
      category: 'income_tax_prepayment',
      date: quarter,
      name: 'Finanzamt Kiel',
      reference: `Einkommensteuer Vorauszahlung ${day}/2026`,
      cents: -45000,
    });
  }
  for (let index = 0; index < 60; index += 1) {
    const date = addDays('2026-01-12', index * 5);
    if (date > LAST_DAY) continue;
    rows.push({
      kind: 'direct',
      category: pick(directKeys),
      date,
      name: pick([
        'Lieferdienst Nordwind',
        'Kiosk am Hafen',
        'Parkhaus Holstentor',
        'Bäckerei Sandkrug',
        'Versandhaus Kogge',
      ]),
      reference: `Kartenzahlung ${String(index + 1).padStart(3, '0')}`,
      cents: -between(450, 6900),
    });
  }
  // A few lines stay unallocated for the worklist.
  const OPEN = [
    ['Unbekannter Absender', 'Überweisung ohne Verwendungszweck', 12000, '2026-11-26'],
    ['Online-Shop Leuchtturm', 'Bestellung 55021', -8990, '2026-12-02'],
    ['Lastschrift Stadtwerke Kiel', 'Abschlag Strom', -7400, '2026-12-04'],
  ] as const;
  for (const [index, [name, reference, cents, date]] of OPEN.entries()) {
    rows.push({
      kind: 'direct',
      date,
      name,
      iban: inventedIban(7000000000 + index),
      reference,
      cents,
      category: undefined,
    });
  }
  rows.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.reference.localeCompare(b.reference),
  );

  const main = await api.post<{ id: string }>('/bank/accounts', {
    name: 'Geschäftskonto',
    kind: 'bank',
    iban: mainIban,
    importProfile: 'n26_csv',
    openingBalanceCents: 0,
    openingDate: null,
    bankBalanceCents: null,
    bankBalanceDate: null,
  });
  const months = [...new Set(rows.map((row) => isoMonth(row.date)))];
  for (const month of months) {
    const monthRows = rows.filter((row) => isoMonth(row.date) === month);
    const file = n26Csv(monthRows, 'Geschäftskonto');
    const preview = await api.upload<{ sha256: string }>(
      '/bank/imports/preview',
      { name: `geschaeftskonto-${month}.csv`, type: 'text/csv', bytes: file },
      { accountId: main.id },
    );
    await api.upload(
      '/bank/imports',
      { name: `geschaeftskonto-${month}.csv`, type: 'text/csv', bytes: file },
      { accountId: main.id, sha256: preview.sha256 },
    );
  }

  // A second account with two CAMT statements and a gap between them.
  const camtRows = (from: string): BankRow[] =>
    Array.from({ length: 6 }, (_, index) => ({
      date: addDays(from, index * 9 + 2),
      name: pick(['Kiosk am Hafen', 'Bäckerei Sandkrug', 'Lieferdienst Nordwind']),
      reference: `Kartenzahlung Z${from.slice(5, 7)}${String(index + 1)}`,
      cents: -between(500, 4500),
    }));
  const statements = [
    { id: 'DEMO-Z1', from: '2026-01-01', to: '2026-02-28', opening: 150000 },
    { id: 'DEMO-Z2', from: '2026-10-01', to: '2026-12-10', opening: 90000 },
  ].map((statement) => ({ ...statement, rows: camtRows(statement.from) }));
  // The balance the bank states at the end of the last statement is the one the app computes:
  // the account starts with what makes the first statement's movements end there.
  const firstSum = statements[0]!.rows.reduce((sum, row) => sum + row.cents, 0);
  const second = await api.post<{ id: string }>('/bank/accounts', {
    name: 'Zweitkonto',
    kind: 'bank',
    iban: inventedIban(2000000002),
    importProfile: 'camt053',
    openingBalanceCents: statements[1]!.opening - firstSum,
    openingDate: '2026-01-01',
    bankBalanceCents: null,
    bankBalanceDate: null,
  });
  for (const statement of statements) {
    const file = camt053({
      messageId: statement.id,
      ownIban: inventedIban(2000000002),
      ownName: 'Nordlicht Webstudio',
      from: statement.from,
      to: statement.to,
      openingCents: statement.opening,
      rows: statement.rows,
    });
    const preview = await api.upload<{ sha256: string }>(
      '/bank/imports/preview',
      { name: `${statement.id}.xml`, type: 'application/xml', bytes: file },
      { accountId: second.id },
    );
    await api.upload(
      '/bank/imports',
      { name: `${statement.id}.xml`, type: 'application/xml', bytes: file },
      { accountId: second.id, sha256: preview.sha256 },
    );
  }
  // The stretch March to June is confirmed as "nothing happened"; July to September stays a gap.
  await api.post('/bank/coverage/confirmations', {
    accountId: second.id,
    from: '2026-03-01',
    to: '2026-06-30',
  });

  // ── allocation: the lines to their documents ──
  const transactions = await api.all<{ id: string; reference: string | null; accountId: string }>(
    `/bank/transactions?accountId=${main.id}&limit=100`,
  );
  const byReference = new Map(
    transactions.map((transaction) => [transaction.reference ?? '', transaction.id]),
  );
  for (const row of rows) {
    const transactionId = byReference.get(row.reference);
    if (!transactionId) continue;
    if (row.kind === 'direct') {
      if (row.category)
        await api.post('/allocation/allocations/direct', {
          transactionId,
          categoryId: categoryId(row.category),
        });
    } else if (row.target) {
      await api.post('/allocation/allocations', {
        transactionId,
        targets: [{ type: row.kind, id: row.target, amountCents: Math.abs(row.cents) }],
      });
    }
  }

  // The card payments of the second account are booked as expenses, too.
  const secondTransactions = await api.all<{ id: string }>(
    `/bank/transactions?accountId=${second.id}&limit=100`,
  );
  for (const transaction of secondTransactions) {
    await api.post('/allocation/allocations/direct', {
      transactionId: transaction.id,
      categoryId: categoryId(pick(directKeys)),
    });
  }

  // ── subscriptions: three contracts ──
  const recurring = [
    {
      contact: contacts[0]!,
      name: 'Wartungsvertrag Webseite',
      cents: 19000,
      unit: 'month' as const,
      count: 1,
      start: '2027-01-05',
      runs: 2,
    },
    {
      contact: contacts[2]!,
      name: 'Hosting und Pflege Praxis-Seite',
      cents: 4900,
      unit: 'month' as const,
      count: 1,
      start: '2027-01-12',
      runs: 1,
    },
    {
      contact: contacts[4]!,
      name: 'Jahrespaket Shop-Betreuung',
      cents: 96000,
      unit: 'year' as const,
      count: 1,
      start: '2027-01-01',
      runs: 0,
    },
  ];
  for (const [index, template] of recurring.entries()) {
    const customer = CUSTOMERS[contacts.indexOf(template.contact)]!;
    const created = await api.post<{ id: string }>('/recurring', {
      contactId: template.contact.id,
      content: {
        recipient: {
          name: customer.name,
          contactPerson: null,
          addressLines: [customer.street, `${customer.zip} ${customer.city}`],
          country: 'DE',
          vatId: null,
          number: template.contact.number,
        },
        placeOfSupply: 'DE',
        paymentTermDays: 14,
        reference: null,
        subject: template.name,
        headerText: 'Ich stelle die vereinbarte Leistung in Rechnung:',
        footerText:
          'Zahlbar bis zum {{invoice.due_date}} unter Angabe der Rechnungsnummer {{document.number}}.',
        items: [
          {
            productId: null,
            name: template.name,
            description: null,
            quantityMilli: 1000,
            unit: null,
            unitPriceCents: template.cents,
            discount: null,
          },
        ],
        totalDiscount: null,
        paymentCode: false,
      },
      schedule: {
        intervalCount: template.count,
        intervalUnit: template.unit,
        startDate: template.start,
        endDate: null,
        servicePeriodRule: 'none',
      },
      automation: index === 0 ? 'finalize' : 'draft',
      mail: null,
    });
    // The worker bills a date when it comes; the first invoices are created early by hand
    // ("Jetzt erzeugen"), so the contracts have a history.
    for (let run = 0; run < template.runs; run += 1) {
      await api.post(`/recurring/${created.id}/generate`, {});
    }
  }

  // ── offers: one open, one accepted and turned into an invoice ──
  for (const [index, accepted] of [false, true].entries()) {
    const contact = contacts[index + 5]!;
    const customer = CUSTOMERS[index + 5]!;
    const draft = await api.post<{ id: string; revision: number }>('/offers', {});
    const saved = await api.put<{ revision: number }>(`/offers/${draft.id}`, {
      revision: draft.revision,
      content: {
        contactId: contact.id,
        recipient: {
          name: customer.name,
          contactPerson: null,
          addressLines: [customer.street, `${customer.zip} ${customer.city}`],
          country: 'DE',
          vatId: null,
          number: contact.number,
        },
        placeOfSupply: 'DE',
        offerDate: '2026-12-01',
        validUntil: '2027-01-15',
        reference: null,
        subject: index === 0 ? 'Angebot Relaunch Kanzlei-Seite' : 'Angebot Onlineshop Grundgerüst',
        headerText: 'Vielen Dank für die Anfrage. Gern biete ich die folgenden Leistungen an:',
        footerText: 'Über eine Zusage freue ich mich.',
        items: [
          {
            productId: null,
            name: index === 0 ? 'Relaunch Unternehmensseite' : 'Onlineshop Grundgerüst',
            description: null,
            quantityMilli: 1000,
            unit: null,
            unitPriceCents: index === 0 ? 450000 : 240000,
            discount: null,
          },
        ],
        totalDiscount: null,
      },
    });
    await api.post(`/offers/${draft.id}/finalize`, { revision: saved.revision });
    if (accepted) {
      await api.post(`/offers/${draft.id}/accept`, {});
      await api.post(`/offers/${draft.id}/convert`, {});
    }
  }

  // ── dunning: the payment reminder for the invoice nobody has paid ──
  const overdue = invoices.get(UNPAID_INVOICE)!;
  const today = new Date().toISOString().slice(0, 10);
  await api.post('/dunning/notices', {
    invoiceId: overdue.id,
    level: 1,
    paymentDeadline: addDays(today, 14),
    feeCents: 0,
    interestCents: 0,
    letterText:
      '{{contact.greeting}},\n\ndie Rechnung {{document.number}} vom {{document.date}} über {{document.total}} ist seit dem {{invoice.due_date}} fällig. Vielleicht ist sie dir durchgerutscht. Offen sind {{dunning.total}}.\n\nBitte überweise den Betrag bis zum {{dunning.payment_deadline}}.\n\nViele Grüße\n{{company.owner}}',
  });

  // ── tax reserve ──
  await api.put('/tax-reserve/settings', { enabled: true, rateBp: 3000 });
  await api.post('/tax-reserve/notices', {
    taxYear: 2026,
    q1Cents: 45000,
    q2Cents: 45000,
    q3Cents: 45000,
    q4Cents: 45000,
    noticeDate: null,
  });

  console.log(
    `Demo data filled: ${String(contacts.length + supplierIds.size)} contacts, ${String(invoices.size)} invoices (+${String(DRAFTS.size)} drafts), ${String(receipts.length)} receipts, ${String(rows.length)} bank movements on the main account.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
