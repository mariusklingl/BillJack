// Profile `camt053` (BNK-08, R-BANK-01): the ISO 20022 bank-to-customer statement in the versions
// camt.053.001.02, .04 and .08. One entry `Ntry` becomes one bank line; a batch (several `TxDtls`)
// stays one line with the entry's amount, its details stay in the raw record and are split only
// when allocating.
//
// The XML is read as data: no DTD, no entities beyond the five predefined ones and character
// references, limited nesting; nothing from the file is run, used as a path or logged.
import {
  isValidIban,
  normalizeIban,
  type ImportRowProblem,
  type OriginalAmount,
  type TransactionType,
} from '@billjack/contracts';
import { isIsoDate } from '../shared/iso-date.ts';
import {
  attributeOf,
  childrenOf,
  decodeXmlText,
  hasXmlDeclarations,
  isWellFormedXml,
  isXmlNode,
  parseXmlSafely,
  rawTextOf,
  textOf,
  xmlAll,
  xmlAt,
  xmlTextAt,
} from '../shared/safe-xml.ts';
import { parseDecimalCents } from './amount.ts';
import { sniffBankFile, type Camt053Version } from './format.ts';
import type { ParsedMovement } from './profile.ts';

/** Deepest nesting a statement needs is about 12; anything far deeper is refused. */
const MAX_DEPTH = 40;
/** Limits of the raw record kept per line (the original file is kept whole anyway). */
const RAW_MAX_KEYS = 300;
const RAW_MAX_VALUE = 1000;

export interface CamtEntry {
  readonly ok: true;
  /** Number of the entry in the file, counting from 1 (pending entries included). */
  readonly index: number;
  readonly movement: ParsedMovement;
  /** `AcctSvcrRef`, else `NtryRef`; `null` when missing or a placeholder like `NONREF`. */
  readonly bankReference: string | null;
  readonly endToEndId: string | null;
  readonly mandateRef: string | null;
  /** Path → value of everything in the entry, as delivered (R-BANK-05). */
  readonly raw: Readonly<Record<string, string>>;
  /** What the fingerprint is taken over (R-BANK-02). */
  readonly fingerprintColumns: readonly string[];
}

export interface CamtInvalidEntry {
  readonly ok: false;
  readonly index: number;
  readonly problem: ImportRowProblem;
  readonly value: string | null;
  /** A short text form of the entry, shown as text. */
  readonly rawText: string;
}

export type CamtEntryResult = CamtEntry | CamtInvalidEntry;

export interface CamtStatement {
  readonly version: Camt053Version;
  /** Normalized IBAN of the account all statements of the file belong to. */
  readonly iban: string;
  /** `FrToDt` of all statements, when every statement states one. */
  readonly period: { readonly from: string; readonly to: string } | null;
  /**
   * R-BANK-07: `FrToDt` of each statement, in the order of the file, when every statement states
   * one – a file with January and March leaves February uncovered. `null` otherwise.
   */
  readonly periods: readonly { readonly from: string; readonly to: string }[] | null;
  /** The `CLBD` balance with the latest date. */
  readonly closingBalance: { readonly amountCents: number; readonly date: string } | null;
  /** Opening balance + booked entries = closing balance in every statement that can tell. */
  readonly balancesAddUp: boolean | null;
  /** Entries whose status is not `BOOK` (pending `PDNG`, `INFO`): skipped. */
  readonly pendingSkipped: number;
  /** The booked entries in the order of the file. */
  readonly entries: readonly CamtEntryResult[];
}

/** Why the whole file is refused. */
export type CamtRefusal =
  | 'xml_invalid'
  | 'format_unsupported'
  | 'too_many_entries'
  | 'account_missing'
  | 'several_accounts'
  | 'currency';

export type CamtReadResult =
  | { readonly ok: true; readonly statement: CamtStatement }
  | { readonly ok: false; readonly reason: CamtRefusal };

// ── reading XML as plain data (shared/safe-xml.ts) ─────────────────────────────────────────

const isNode = isXmlNode;
const parseXml = (text: string): unknown => parseXmlSafely(text, MAX_DEPTH);
const at = xmlAt;
const all = xmlAll;
const textAt = xmlTextAt;

export { decodeXmlText };

/** Path → value of everything below `node`; repeated elements get `[n]`, attributes `/@Name`. */
function flatten(node: unknown, prefix: string, out: Record<string, string>): void {
  if (Object.keys(out).length >= RAW_MAX_KEYS) return;
  const text = rawTextOf(node);
  if (text !== null && text.trim() !== '' && prefix !== '') {
    out[prefix] = text.trim().slice(0, RAW_MAX_VALUE);
  }
  if (!isNode(node)) return;
  for (const [key, value] of Object.entries(node)) {
    if (key === '#text' || key === '#cdata') continue;
    if (key.startsWith('@')) {
      if (typeof value === 'string' && prefix !== '') {
        out[`${prefix}/${key}`] = decodeXmlText(value).slice(0, RAW_MAX_VALUE);
      }
      continue;
    }
    if (!Array.isArray(value)) continue;
    value.forEach((item: unknown, index) => {
      const name = value.length > 1 ? `${key}[${String(index + 1)}]` : key;
      flatten(item, prefix === '' ? name : `${prefix}/${name}`, out);
    });
  }
}

// ── values ──────────────────────────────────────────────────────────────────────────────────

/** `Dt` or the day of `DtTm` (`2027-03-31T23:59:59+02:00` → `2027-03-31`, the bank's own day). */
function dayOf(node: unknown): string | null {
  const text = textAt(node, 'Dt') ?? textAt(node, 'DtTm') ?? textOf(node);
  return text === null ? null : text.slice(0, 10);
}

/** A placeholder some banks write where they have no reference. */
const PLACEHOLDER = /^(NONREF|NOTPROVIDED|NOT PROVIDED)$/iu;
const reference = (value: string | null): string | null =>
  value === null || PLACEHOLDER.test(value) ? null : value;

const EXCHANGE_RATE = /^\d{1,6}(\.\d{1,12})?$/u;
const CURRENCY = /^[A-Z]{3}$/u;

/** A signed amount of an `Amt` and a `CdtDbtInd`; `null` when either is unreadable. */
function signedAmount(amount: unknown, indicator: string | null): number | null {
  const cents = parseDecimalCents(textOf(amount) ?? '');
  if (cents === null || cents < 0) return null;
  if (indicator === 'CRDT') return cents;
  if (indicator === 'DBIT') return -cents;
  return null;
}

/** BNK-07 from the ISO bank transaction code (domain, family, sub-family). */
function transactionType(entry: unknown, credit: boolean): TransactionType {
  const family = textAt(entry, 'BkTxCd', 'Domn', 'Fmly', 'Cd');
  const sub = textAt(entry, 'BkTxCd', 'Domn', 'Fmly', 'SubFmlyCd');
  if (sub === 'CHRG' || sub === 'FEES' || sub === 'COMM') return 'fee';
  switch (family) {
    case 'RCDT':
    case 'ICDT':
      return 'transfer';
    case 'RDDT':
    case 'IDDT':
      return 'direct_debit';
    case 'CCRD':
    case 'MCRD':
      if (sub === 'CWDL' || sub === 'CDPT') return 'cash';
      return credit ? 'card_refund' : 'card';
    case 'CNTR':
      return 'cash';
    default:
      return 'other';
  }
}

/** The other party: the debtor of money coming in, the creditor of money going out. */
function counterparty(
  details: unknown,
  credit: boolean,
): { name: string | null; iban: string | null } {
  if (details === undefined) return { name: null, iban: null };
  const party = credit ? 'Dbtr' : 'Cdtr';
  const ultimate = credit ? 'UltmtDbtr' : 'UltmtCdtr';
  const parties = at(details, 'RltdPties');
  // From .08 on the party sits one level down, in `Pty`.
  const name =
    textAt(parties, party, 'Pty', 'Nm') ??
    textAt(parties, party, 'Nm') ??
    textAt(parties, ultimate, 'Pty', 'Nm') ??
    textAt(parties, ultimate, 'Nm');
  const iban = normalizeIban(textAt(parties, `${party}Acct`, 'Id', 'IBAN') ?? '');
  return { name, iban: iban !== '' && isValidIban(iban) ? iban : null };
}

function remittance(details: unknown): string | null {
  if (details === undefined) return null;
  const unstructured = all(details, 'RmtInf', 'Ustrd')
    .map(textOf)
    .filter((text): text is string => text !== null);
  if (unstructured.length > 0) return unstructured.join(' ');
  const structured = all(details, 'RmtInf', 'Strd', 'CdtrRefInf', 'Ref')
    .map(textOf)
    .filter((text): text is string => text !== null);
  return structured.length > 0 ? structured.join(' ') : null;
}

/** Original amount and currency of a payment in another currency (BNK-07). */
function originalAmount(entry: unknown, details: unknown): OriginalAmount | null {
  for (const source of [details, entry]) {
    if (source === undefined) continue;
    const instructed = at(source, 'AmtDtls', 'InstdAmt');
    const amount = at(instructed, 'Amt');
    const currency = attributeOf(amount, 'Ccy');
    if (amount === undefined || currency === null || currency === 'EUR') continue;
    const cents = parseDecimalCents(textOf(amount) ?? '');
    // Informational only: what cannot be read stays in the raw record instead of failing the line.
    if (!CURRENCY.test(currency) || cents === null || cents <= 0) return null;
    const rate =
      textAt(instructed, 'CcyXchg', 'XchgRate') ??
      textAt(source, 'AmtDtls', 'TxAmt', 'CcyXchg', 'XchgRate');
    return {
      amountCents: cents,
      currency,
      exchangeRate: rate !== null && EXCHANGE_RATE.test(rate) ? rate : null,
    };
  }
  return null;
}

function shortText(raw: Readonly<Record<string, string>>): string {
  return Object.entries(raw)
    .slice(0, 12)
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

// ── one entry ───────────────────────────────────────────────────────────────────────────────

function readEntry(entry: unknown, index: number, accountIban: string): CamtEntryResult {
  const raw: Record<string, string> = {};
  flatten(entry, '', raw);
  const invalid = (problem: ImportRowProblem, value: string | null): CamtInvalidEntry => ({
    ok: false,
    index,
    problem,
    value,
    rawText: shortText(raw),
  });

  const bookingDate = dayOf(at(entry, 'BookgDt'));
  if (bookingDate === null || !isIsoDate(bookingDate)) {
    return invalid('booking_date_invalid', bookingDate);
  }
  const valueNode = at(entry, 'ValDt');
  const valueDate = valueNode === undefined ? null : dayOf(valueNode);
  if (valueDate !== null && !isIsoDate(valueDate)) return invalid('value_date_invalid', valueDate);

  if (attributeOf(at(entry, 'Amt'), 'Ccy') === null) return invalid('currency_invalid', null);
  const indicator = textAt(entry, 'CdtDbtInd');
  if (indicator !== 'CRDT' && indicator !== 'DBIT') {
    return invalid('credit_debit_invalid', indicator);
  }
  const credit = indicator === 'CRDT';
  // The indicator is the direction of this very entry, also of a reversal (`RvslInd`): a
  // reversed debit comes back as CRDT. The sign is not turned a second time.
  const amountText = textAt(entry, 'Amt');
  const amountCents = signedAmount(at(entry, 'Amt'), indicator);
  if (amountCents === null) return invalid('amount_invalid', amountText);
  if (amountCents === 0) return invalid('amount_zero', amountText);

  const details = all(entry, 'NtryDtls', 'TxDtls');
  // A batch keeps one line; its parts stay in `raw` and are split when allocating.
  const single = details.length === 1 ? details[0] : undefined;
  const party = counterparty(single, credit);
  const additional = textAt(entry, 'AddtlNtryInf');
  const movement: ParsedMovement = {
    bookingDate,
    valueDate,
    counterpartyName: party.name,
    counterpartyIban: party.iban,
    type: transactionType(entry, credit),
    reference: remittance(single) ?? additional,
    amountCents,
    original: originalAmount(entry, single),
  };
  const bankReference =
    reference(textAt(entry, 'AcctSvcrRef')) ?? reference(textAt(entry, 'NtryRef'));
  // R-BANK-02: the bank's own reference identifies the entry; without one, its normalized content
  // does (and identical entries are counted up by their running number).
  const fingerprintColumns =
    bankReference === null
      ? [
          'camt053',
          'fields',
          accountIban,
          bookingDate,
          valueDate ?? '',
          String(amountCents),
          movement.counterpartyName ?? '',
          movement.counterpartyIban ?? '',
          movement.reference ?? '',
        ]
      : ['camt053', 'ref', accountIban, bankReference, bookingDate, String(amountCents)];
  return {
    ok: true,
    index,
    movement,
    bankReference,
    endToEndId: reference(textAt(single, 'Refs', 'EndToEndId')),
    mandateRef: reference(textAt(single, 'Refs', 'MndtId')),
    raw,
    fingerprintColumns,
  };
}

// ── balances ────────────────────────────────────────────────────────────────────────────────

interface Balance {
  readonly type: string | null;
  readonly amountCents: number | null;
  readonly currency: string | null;
  readonly date: string | null;
}

function balancesOf(statement: unknown): Balance[] {
  return childrenOf(statement, 'Bal').map((balance) => {
    const amount = at(balance, 'Amt');
    const date = dayOf(at(balance, 'Dt'));
    return {
      type: textAt(balance, 'Tp', 'CdOrPrtry', 'Cd'),
      amountCents: signedAmount(amount, textAt(balance, 'CdtDbtInd')),
      currency: attributeOf(amount, 'Ccy'),
      date: date !== null && isIsoDate(date) ? date : null,
    };
  });
}

// ── the file ────────────────────────────────────────────────────────────────────────────────

const refuse = (reason: CamtRefusal): CamtReadResult => ({ ok: false, reason });

/**
 * Reads a camt.053 file into lines. The whole file is refused when it is no safe, well-formed
 * statement of a known version, names no or several accounts, is in another currency than EUR,
 * or has more than `maxEntries` entries.
 */
export function readCamt053(
  text: string,
  options: { readonly maxEntries: number },
): CamtReadResult {
  // No document type declarations at all: they enable entity expansion and external entities.
  if (hasXmlDeclarations(text)) return refuse('xml_invalid');
  const sniffed = sniffBankFile(text);
  if (sniffed.kind !== 'camt053' || sniffed.version === null) return refuse('format_unsupported');
  const version = sniffed.version;
  if (!isWellFormedXml(text)) return refuse('xml_invalid');
  let parsed: unknown;
  try {
    parsed = parseXml(text);
  } catch {
    // Too deep, or a name that could pollute objects: the parser refuses, so do we.
    return refuse('xml_invalid');
  }
  const statements = all(parsed, 'Document', 'BkToCstmrStmt', 'Stmt');
  if (statements.length === 0) return refuse('xml_invalid');

  const entryCount = statements.reduce<number>(
    (sum, item) => sum + childrenOf(item, 'Ntry').length,
    0,
  );
  if (entryCount > options.maxEntries) return refuse('too_many_entries');

  // One account per file, in EUR.
  const ibans = new Set<string>();
  for (const statement of statements) {
    const iban = normalizeIban(textAt(statement, 'Acct', 'Id', 'IBAN') ?? '');
    if (iban === '' || !isValidIban(iban)) return refuse('account_missing');
    ibans.add(iban);
    const currency = textAt(statement, 'Acct', 'Ccy');
    if (currency !== null && currency !== 'EUR') return refuse('currency');
  }
  const [iban] = [...ibans];
  if (ibans.size !== 1 || iban === undefined) return refuse('several_accounts');

  const entries: CamtEntryResult[] = [];
  let pendingSkipped = 0;
  let index = 0;
  let closing: { amountCents: number; date: string } | null = null;
  const checks: boolean[] = [];
  const periods: { from: string; to: string }[] = [];

  for (const statement of statements) {
    const balances = balancesOf(statement);
    if (balances.some((balance) => balance.currency !== null && balance.currency !== 'EUR')) {
      return refuse('currency');
    }
    let sum = 0;
    let complete = true;
    for (const entry of childrenOf(statement, 'Ntry')) {
      index += 1;
      const currency = attributeOf(at(entry, 'Amt'), 'Ccy');
      if (currency !== null && currency !== 'EUR') return refuse('currency');
      const status =
        textAt(entry, 'Sts') ?? textAt(entry, 'Sts', 'Cd') ?? textAt(entry, 'Sts', 'Prtry');
      if (status !== 'BOOK') {
        pendingSkipped += 1;
        continue;
      }
      const result = readEntry(entry, index, iban);
      entries.push(result);
      if (result.ok) sum += result.movement.amountCents;
      else complete = false;
    }

    const opening = balances.find((balance) => balance.type === 'OPBD' || balance.type === 'PRCD');
    const close = balances.find((balance) => balance.type === 'CLBD');
    const closeCents = close?.amountCents ?? null;
    const closeDate = close?.date ?? null;
    if (closeCents !== null && closeDate !== null) {
      if (closing === null || closeDate >= closing.date) {
        closing = { amountCents: closeCents, date: closeDate };
      }
      const openingCents = opening?.amountCents ?? null;
      if (complete && openingCents !== null) checks.push(openingCents + sum === closeCents);
    }

    const from = dayOf(at(statement, 'FrToDt', 'FrDtTm')) ?? dayOf(at(statement, 'FrToDt', 'FrDt'));
    const to = dayOf(at(statement, 'FrToDt', 'ToDtTm')) ?? dayOf(at(statement, 'FrToDt', 'ToDt'));
    if (from !== null && to !== null && isIsoDate(from) && isIsoDate(to) && from <= to) {
      periods.push({ from, to });
    }
  }

  const period =
    periods.length === statements.length && periods.length > 0
      ? {
          from: periods.map((item) => item.from).sort()[0] ?? '',
          to:
            periods
              .map((item) => item.to)
              .sort()
              .at(-1) ?? '',
        }
      : null;
  return {
    ok: true,
    statement: {
      version,
      iban,
      period,
      periods: period === null ? null : periods,
      closingBalance: closing,
      balancesAddUp: checks.length === 0 ? null : checks.every(Boolean),
      pendingSkipped,
      entries,
    },
  };
}
