// What the statement coverage puts on the worklist "Zu erledigen" (PLT-05, R-BANK-07, R-BANK-06):
// gaps between statements, a last import that is stale, a bank account without any statement, and
// a "Saldo laut Bank" that does not match. All of them are hints. Reading only: it uses the
// read-only account list, which creates no built-in accounts.
import type { WorkItem } from '@billjack/contracts';
import { formatMoney, germanDate } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { listAccountsReadOnly } from './accounts.ts';
import { readCoverage, type AccountReport } from './coverage.ts';

/** At most this many gap entries per account; the rest becomes one entry with a count. */
const MAX_GAPS_PER_ACCOUNT = 10;

const hrefOf = (accountId: string): string => `/bank/imports?account=${accountId}`;

/** `03.05.–21.05.2027`; across years each end carries its year. */
function shown(from: string, to: string): string {
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${germanDate(from)}–${germanDate(to)}`;
  return `${germanDate(from).slice(0, 6)}–${germanDate(to)}`;
}

/** An account name made short enough for the title of an entry. */
const nameOf = (name: string): string => (name.length > 60 ? `${name.slice(0, 59)}…` : name);

function itemsOf({ account, report }: AccountReport, staleDays: number): WorkItem[] {
  const label = `Konto „${nameOf(account.name)}“`;
  if (!report.hasImports) {
    return [
      {
        key: `bank.coverage:none:${account.id}`,
        kind: 'bank_coverage_none',
        severity: 'info',
        title: `${label}: Noch kein Kontoauszug importiert`,
        href: hrefOf(account.id),
      },
    ];
  }
  const items: WorkItem[] = [];
  // Newest gaps first: they are the ones that can still be fetched from the bank.
  const gaps = report.gaps.toReversed();
  for (const gap of gaps.slice(0, MAX_GAPS_PER_ACCOUNT)) {
    items.push({
      key: `bank.coverage:gap:${account.id}:${gap.from}`,
      kind: 'bank_coverage_gap',
      severity: 'warning',
      title: `${label}: Auszug ${shown(gap.from, gap.to)} fehlt möglicherweise`,
      detail: `${String(gap.days)} Tage ohne Kontoauszug`,
      href: hrefOf(account.id),
    });
  }
  if (gaps.length > MAX_GAPS_PER_ACCOUNT) {
    const more = gaps.length - MAX_GAPS_PER_ACCOUNT;
    items.push({
      key: `bank.coverage:gap-more:${account.id}`,
      kind: 'bank_coverage_gap',
      severity: 'warning',
      title: `${label}: ${String(more)} weitere Lücken in den Kontoauszügen`,
      href: hrefOf(account.id),
      count: more,
    });
  }
  // R-BANK-01/R-BANK-07: an import that skipped unreadable lines does not cover its period
  // without a gap – the skipped lines are in no total.
  for (const range of report.incomplete.toReversed().slice(0, MAX_GAPS_PER_ACCOUNT)) {
    items.push({
      key: `bank.coverage:incomplete:${account.id}:${range.importId}`,
      kind: 'bank_coverage_gap',
      severity: 'warning',
      title: `${label}: Import ${shown(range.from, range.to)} unvollständig`,
      detail:
        range.rowsInvalid === 1
          ? 'Eine Zeile konnte nicht gelesen werden und fehlt.'
          : `${String(range.rowsInvalid)} Zeilen konnten nicht gelesen werden und fehlen.`,
      href: hrefOf(account.id),
    });
  }
  if (report.stale && report.daysSinceLastCovered !== null && report.lastCoveredDay !== null) {
    items.push({
      key: `bank.coverage:stale:${account.id}`,
      kind: 'bank_coverage_stale',
      // From twice the threshold on it is worth more than a note.
      severity: report.daysSinceLastCovered > staleDays * 2 ? 'warning' : 'info',
      title: `${label}: Letzter Import vor ${String(report.daysSinceLastCovered)} Tagen`,
      detail: `Der letzte Kontoauszug reicht bis ${germanDate(report.lastCoveredDay)}.`,
      href: hrefOf(account.id),
    });
  }
  return items;
}

async function coverageItems(ctx: Ctx): Promise<WorkItem[]> {
  const reading = await readCoverage(ctx);
  const items = reading.accounts.flatMap((entry) => itemsOf(entry, reading.staleDays));
  // R-BANK-06: "Saldo laut Bank" differs from the balance of the account – the list shows it too.
  for (const account of await listAccountsReadOnly(ctx)) {
    const difference = account.bankBalanceDifferenceCents;
    if (account.kind !== 'bank' || difference === null || difference === 0) continue;
    items.push({
      key: `bank.coverage:balance:${account.id}`,
      kind: 'bank_balance_deviation',
      severity: 'warning',
      title: `Konto „${nameOf(account.name)}“: Saldo laut Bank weicht ab`,
      detail: `Differenz ${formatMoney(difference)}`,
      href: hrefOf(account.id),
    });
  }
  return items;
}

export const coverageItemSource = defineWorkItems({
  key: 'bank.coverage',
  label: 'Kontoauszüge',
  load: coverageItems,
});
