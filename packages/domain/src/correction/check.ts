// The check before a correction is finalized (R-KOR-01, R-KOR-04, R-KU-08; COR-02). Pure:
// everything it needs is passed in. Every finding blocks.
import {
  PLACEHOLDER_KEYS,
  type CompanyRequirement,
  type CorrectionCheckCode,
  type CorrectionCheckFinding,
  type CorrectionDraftContent,
  type TaxRegime,
} from '@billjack/contracts';
import { findPlaceholders } from '../placeholders/placeholders.ts';
import { findTaxStatements } from '../invoice/tax-statements.ts';
import {
  partialCorrectionOf,
  type CorrectionBase,
  type CorrectionCalculation,
} from './calculate.ts';

export interface CorrectionCheckInput {
  readonly content: CorrectionDraftContent;
  /** The invoice with what earlier finalized corrections credited. */
  readonly base: CorrectionBase;
  /** Date of the corrected invoice. */
  readonly invoiceDate: string;
  /** What the company profile lacks (`checkCompanyComplete`). */
  readonly companyMissing: readonly CompanyRequirement[];
  /** The regime the invoice was written in; a correction keeps it (R-KU-03). */
  readonly taxMode: TaxRegime | null;
  /** A cancellation: what `cancellationOf` calculated; the selection is not checked then. */
  readonly calculation?: CorrectionCalculation;
  /**
   * The address lines the correction would print for its recipient (R-KOR-01 → R-RE-02). Left
   * out: not checked.
   */
  readonly recipientAddressLines?: readonly string[] | null;
}

export interface CorrectionCheckResult {
  readonly findings: CorrectionCheckFinding[];
  /** `null` while the selection cannot be calculated. */
  readonly calculation: CorrectionCalculation | null;
}

const blank = (value: string | null): boolean => value === null || value.trim() === '';

/** Every finding about the draft, in the order of the editor. */
export function checkCorrection(input: CorrectionCheckInput): CorrectionCheckResult {
  const { content } = input;
  const findings: CorrectionCheckFinding[] = [];
  const add = (
    code: CorrectionCheckCode,
    path: string | null,
    detail?: CorrectionCheckFinding['detail'],
  ) => {
    findings.push({
      code,
      severity: 'blocker',
      path,
      ...(detail === undefined ? {} : { detail }),
    });
  };

  // Sender (R-KOR-01 → R-RE-02).
  const missing = [...input.companyMissing];
  if (input.taxMode === null && !missing.includes('tax_status')) missing.push('tax_status');
  if (missing.length > 0) add('company_incomplete', null, { missing });
  // Recipient (R-KOR-01 → R-RE-02): name and address, as on the invoice.
  if (
    input.recipientAddressLines !== undefined &&
    (input.recipientAddressLines ?? []).every((line) => line.trim() === '')
  ) {
    add('recipient_address_missing', null);
  }

  if (blank(content.reason)) add('reason_missing', 'reason');
  if (content.invoiceDate === null) add('invoice_date_missing', 'invoiceDate');
  else if (content.invoiceDate < input.invoiceDate) {
    add('invoice_date_before_invoice', 'invoiceDate');
  }

  // What is credited (R-KOR-04). A cancellation brings its own calculation.
  let calculation: CorrectionCalculation | null = input.calculation ?? null;
  if (input.calculation === undefined) {
    if (content.items.length === 0) add('items_missing', 'items');
    else {
      const result = partialCorrectionOf(input.base, content.items);
      calculation = result.ok ? result.calculation : null;
      for (const problem of result.problems) add(problem.code, problem.path);
    }
  }

  // Texts: no tax statement (R-KU-08), no unknown placeholder.
  if (input.taxMode !== 'standard') {
    const texts = [
      ['subject', content.subject],
      ['reason', content.reason],
      ['headerText', content.headerText],
      ['footerText', content.footerText],
    ] as const;
    for (const [path, text] of texts) {
      const [first] = findTaxStatements(text ?? '');
      if (first) add('tax_statement_in_text', path, { excerpt: first.excerpt });
    }
  }
  const allowed = new Set<string>(PLACEHOLDER_KEYS);
  for (const path of ['headerText', 'footerText'] as const) {
    for (const found of findPlaceholders(content[path] ?? '')) {
      if (!allowed.has(found.key))
        add('unknown_placeholder', path, { excerpt: `{{${found.key}}}` });
    }
  }
  return { findings, calculation };
}
