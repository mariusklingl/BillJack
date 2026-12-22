// How a template and its runs read on screen: the schedule in words, the stage, the status badge,
// the result of a run. Pure functions over the contract; the texts live in the messages file.
import type {
  IntervalUnit,
  RecurringAutomation,
  RecurringRun,
  RecurringTemplateStatus,
  ServicePeriodRule,
} from '@billjack/contracts';
import { formatDate, type AutomationMode, type Status } from '../../ui/index.ts';
import { recurringText } from './recurring.messages.ts';

const UNIT_TEXT = {
  day: 'unitDay',
  week: 'unitWeek',
  month: 'unitMonth',
  year: 'unitYear',
} as const satisfies Record<IntervalUnit, string>;

/** "monatlich", "alle 2 Wochen", "vierteljährlich". */
export function intervalText(count: number, unit: IntervalUnit): string {
  if (unit === 'month' && count === 3) return recurringText('quarterly');
  if (unit === 'month' && count === 6) return recurringText('halfYearly');
  return recurringText(UNIT_TEXT[unit], { count });
}

/** "monatlich, ab 31.01.2027" / "jährlich, 01.06.2027 bis 31.05.2030". */
export function scheduleText(schedule: {
  intervalCount: number;
  intervalUnit: IntervalUnit;
  startDate: string;
  endDate: string | null;
}): string {
  const interval = intervalText(schedule.intervalCount, schedule.intervalUnit);
  return schedule.endDate === null
    ? recurringText('scheduleSince', { interval, date: formatDate(schedule.startDate) })
    : recurringText('scheduleUntil', {
        interval,
        from: formatDate(schedule.startDate),
        to: formatDate(schedule.endDate),
      });
}

export const AUTOMATION_LABEL = {
  remind: 'automationRemind',
  draft: 'automationDraft',
  finalize: 'automationFinalize',
  finalize_and_send: 'automationSend',
} as const satisfies Record<RecurringAutomation, string>;

export const AUTOMATION_TEXT = {
  remind: 'automationRemindText',
  draft: 'automationDraftText',
  finalize: 'automationFinalizeText',
  finalize_and_send: 'automationSendText',
} as const satisfies Record<RecurringAutomation, string>;

/** The symbol of the library for each stage. */
export const AUTOMATION_MODE = {
  remind: 'remind',
  draft: 'draft',
  finalize: 'lock',
  finalize_and_send: 'send',
} as const satisfies Record<RecurringAutomation, AutomationMode>;

export const RULE_LABEL = {
  calendar_month: 'ruleCalendarMonth',
  previous_month: 'rulePreviousMonth',
  run_to_next: 'ruleRunToNext',
  none: 'ruleNone',
} as const satisfies Record<ServicePeriodRule, string>;

export const RULE_HINT = {
  calendar_month: 'ruleCalendarMonthHint',
  previous_month: 'rulePreviousMonthHint',
  run_to_next: 'ruleRunToNextHint',
  none: 'ruleNoneHint',
} as const satisfies Record<ServicePeriodRule, string>;

export const STATUS_BADGE = {
  active: { status: 'subscriptionActive', text: 'statusActive' },
  paused: { status: 'subscriptionPaused', text: 'statusPaused' },
  ended: { status: 'subscriptionEnded', text: 'statusEnded' },
} as const satisfies Record<RecurringTemplateStatus, { status: Status; text: string }>;

/** Why a step stopped, from the stored code (never a message of the server). */
export function reasonText(code: string | null): string {
  switch (code) {
    case 'RECURRING_AUTO_SEND_NOT_POSSIBLE':
      return recurringText('reasonAutoSend');
    case 'INVOICE_PDF_FAILED':
      return recurringText('reasonPdf');
    case 'INVOICE_INCOMPLETE':
    case 'INVOICE_ACKNOWLEDGEMENT_REQUIRED':
      return recurringText('reasonIncomplete');
    case 'COMPANY_INCOMPLETE':
      return recurringText('reasonCompany');
    case 'MAIL_ACCOUNT_MISSING':
    case 'MAIL_ACCOUNT_NOT_VERIFIED':
      return recurringText('reasonMailbox');
    case 'VALIDATION_FAILED':
      return recurringText('reasonValidation');
    case 'RECURRING_PERIOD_ALREADY_BILLED':
      return recurringText('reasonPeriodBilled');
    default:
      return recurringText('reasonOther', { code: code ?? '–' });
  }
}

/** The result of a run in one line: "Verschickt", "Entwurf · Nicht verschickt: …". */
export function runResultText(run: RecurringRun): string {
  if (run.status === 'due') return recurringText('runDue');
  if (run.status === 'skipped') {
    // R-ABO-05: skipped by BillJack because its period was billed already.
    return run.errorCode === null
      ? recurringText('runSkipped')
      : `${recurringText('runSkipped')} · ${reasonText(run.errorCode)}`;
  }
  if (run.status === 'failed') {
    return `${recurringText('runFailed')} · ${recurringText('failedReason', { reason: reasonText(run.errorCode) })}`;
  }
  const parts: string[] = [];
  if (run.invoiceId === null) parts.push(recurringText('runDiscarded'));
  else if (run.outcome === 'queued') parts.push(recurringText('runQueued'));
  else if (run.outcome === 'finalized') parts.push(recurringText('runFinalized'));
  else parts.push(recurringText('runDraft'));
  if (run.issue === 'finalize_blocked') {
    parts.push(recurringText('issueFinalize', { reason: reasonText(run.errorCode) }));
  }
  if (run.issue === 'send_blocked') {
    parts.push(recurringText('issueSend', { reason: reasonText(run.errorCode) }));
  }
  return parts.join(' · ');
}

/** Small marks after the result: made up later, started by hand. */
export function runMarks(run: RecurringRun): string[] {
  return [
    ...(run.caughtUp ? [recurringText('runCaughtUp')] : []),
    ...(run.trigger === 'manual' ? [recurringText('runManual')] : []),
  ];
}

/** Whether a run still wants something from a person. */
export function runNeedsAttention(run: RecurringRun): boolean {
  if (run.status === 'due' || run.status === 'failed') return true;
  if (run.status === 'skipped') return run.errorCode !== null && run.acknowledgedAt === null;
  return (
    run.status === 'created' && run.acknowledgedAt === null && (run.issue !== null || run.caughtUp)
  );
}

/** The local day as `YYYY-MM-DD`. */
export function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear())}-${month}-${day}`;
}
