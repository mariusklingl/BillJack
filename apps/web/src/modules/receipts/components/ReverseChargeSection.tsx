// A service from abroad without German VAT (§ 13b UStG, R-KU-09): the buyer owes the tax even as a
// small business. When the switch is on, the section shows the base, the 19 % and the quarter it
// is declared in – calculated by `reverseChargeResult` of the domain (the server counts again):
// EU by the service day, third country by the invoice, at the latest the end of the next month.
// In foreign currency the base in EUR at the monthly average rate of the BMF is entered here
// (R-BEL-05); without it the result is provisional. What had to be assumed is said, not hidden.
// There is no input tax deduction. Not possible for an income.
import {
  REVERSE_CHARGE_TAX_RATE_BP,
  type ReceiptCheckFinding,
  type ReceiptDraftContent,
  type ReverseChargeAssumption,
} from '@billjack/contracts';
import { reverseChargeResult } from '@billjack/domain';
import {
  Banner,
  FormField,
  KeyValueList,
  MoneyInput,
  SegmentedControl,
  Switch,
  formatMoney,
} from '../../../ui/index.ts';
import type { FormState } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';
import { notesFor } from './notes.tsx';

/** `2027-Q2` → `Q2/2027`. */
export function quarterText(period: string): string {
  const [year, quarter] = period.split('-');
  return year && quarter ? `${quarter}/${year}` : period;
}

const ASSUMPTION_TEXT = {
  service_date_missing: 'reverseChargeAssumeServiceDate',
  invoice_date_missing: 'reverseChargeAssumeInvoiceDate',
  exchange_rate_estimated: 'reverseChargeAssumeRate',
} as const satisfies Record<ReverseChargeAssumption, string>;

/** The texts of what a § 13b result had to assume. */
export function assumptionTexts(assumptions: readonly ReverseChargeAssumption[]): string[] {
  return assumptions.map((assumption) => receiptText(ASSUMPTION_TEXT[assumption]));
}

type Props = {
  form: FormState;
  findings: readonly ReceiptCheckFinding[];
  /** The sum of the items. */
  totalCents: number;
  /** The content as it would be saved: service day, invoice date, foreign amount, base. */
  content: ReceiptDraftContent;
  disabled: boolean;
  onChange: (patch: Partial<FormState>) => void;
};

export function ReverseChargeSection({
  form,
  findings,
  totalCents,
  content,
  disabled,
  onChange,
}: Props) {
  const on = form.reverseCharge !== 'none';
  const income = form.direction === 'income';
  const serviceDay = content.serviceDate ?? content.servicePeriodEnd;
  const foreign = content.original !== null;
  const result =
    on && !income && totalCents >= 0 && (serviceDay !== null || content.receiptDate !== null)
      ? reverseChargeResult({
          kind: form.reverseCharge === 'third_country' ? 'third_country' : 'eu',
          grossCents: totalCents,
          foreignCurrency: foreign,
          baseInputCents: content.reverseChargeBaseCents ?? null,
          serviceDay,
          invoiceDate: content.receiptDate,
        })
      : null;
  const notes = notesFor('reverseCharge', {}, findings);
  const provisional = result?.assumptions.includes('exchange_rate_estimated') ?? false;
  return (
    <section aria-labelledby="receipt-tax" className="flex flex-col gap-4">
      <h2 id="receipt-tax" className="text-section m-0">
        {receiptText('reverseChargeTitle')}
      </h2>
      <div data-field="reverseCharge" className="flex flex-col gap-2">
        <Switch
          label={receiptText('reverseChargeLabel')}
          description={
            income ? receiptText('reverseChargeIncome') : receiptText('reverseChargeDescription')
          }
          disabled={disabled || income}
          checked={on && !income}
          onCheckedChange={(checked) => {
            onChange({ reverseCharge: checked ? 'eu' : 'none' });
          }}
        />
        {notes.error ? (
          <p role="alert" className="text-meta m-0 text-status-critical">
            {notes.error}
          </p>
        ) : null}
      </div>
      {on && !income ? (
        <div className="flex flex-col gap-3">
          <FormField label={receiptText('reverseChargeKind')} disabled={disabled}>
            <SegmentedControl
              aria-label={receiptText('reverseChargeKind')}
              value={form.reverseCharge}
              items={[
                { value: 'eu', label: receiptText('reverseChargeEu'), disabled },
                { value: 'third_country', label: receiptText('reverseChargeThird'), disabled },
              ]}
              onValueChange={(value) => {
                if (value === 'eu' || value === 'third_country') onChange({ reverseCharge: value });
              }}
            />
          </FormField>
          {foreign ? (
            <FormField
              data-field="reverseChargeBaseCents"
              label={receiptText('reverseChargeBaseInput')}
              hint={receiptText('reverseChargeBaseInputHint')}
              disabled={disabled}
            >
              <MoneyInput
                value={form.reverseChargeBaseCents}
                onValueChange={(cents) => {
                  onChange({ reverseChargeBaseCents: cents });
                }}
              />
            </FormField>
          ) : null}
          {result ? (
            <>
              <KeyValueList
                aria-label={receiptText('reverseChargeTitle')}
                items={[
                  {
                    label: receiptText('reverseChargeBase'),
                    value: formatMoney(result.baseCents),
                    ...(provisional ? { sub: receiptText('reverseChargeProvisional') } : {}),
                  },
                  {
                    label: receiptText('reverseChargeTax'),
                    value: formatMoney(result.taxCents),
                    sub: `${String(REVERSE_CHARGE_TAX_RATE_BP / 100)} %`,
                  },
                  {
                    label: receiptText('reverseChargePeriod'),
                    value: quarterText(result.period),
                  },
                ]}
              />
              {assumptionTexts(result.assumptions).map((text) => (
                <Banner key={text} variant="inline" tone="info" title={text} />
              ))}
              <p className="text-meta m-0 text-muted">{receiptText('reverseChargeNoDeduction')}</p>
            </>
          ) : (
            <Banner variant="inline" tone="info" title={receiptText('reverseChargeNeedDay')} />
          )}
        </div>
      ) : null}
    </section>
  );
}
