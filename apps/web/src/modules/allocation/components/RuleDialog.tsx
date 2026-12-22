// Creating or changing an allocation rule (ALC-08, SCR-43): "if … then book as …". Opened from the
// workbench (prefilled from the bank line or from an allocation) and from the rules page.
import type { Category, RuleInput } from '@billjack/contracts';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  Banner,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  IconButton,
  Input,
  MoneyInput,
  Radio,
  RadioGroup,
  Select,
  Switch,
  Button,
  toast,
} from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import { useSaveRule } from '../api.ts';
import { allocationNotice, type AllocationNotice } from '../errors.ts';
import {
  emptyRow,
  hasProblems,
  newRowKey,
  toInput,
  validate,
  type ConditionRow,
  type RuleFormState,
} from '../rule-form.ts';

export type RuleDialogProps = {
  /** `null`: a new rule. */
  readonly ruleId: string | null;
  readonly initial: RuleFormState;
  /** Shown under the title: where the draft comes from. */
  readonly origin?: string | undefined;
  readonly categories: readonly Category[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
};

const FIELD_OPTIONS = [
  { value: 'counterparty_name', label: allocationText('ruleFieldName') },
  { value: 'reference', label: allocationText('ruleFieldReference') },
  { value: 'counterparty_iban', label: allocationText('ruleFieldIban') },
  { value: 'amount', label: allocationText('ruleFieldAmount') },
  { value: 'direction', label: allocationText('ruleFieldDirection') },
] as const;

const OP_OPTIONS = [
  { value: 'contains', label: allocationText('ruleOpContains') },
  { value: 'starts_with', label: allocationText('ruleOpStartsWith') },
] as const;

function convert(row: ConditionRow, field: string): ConditionRow {
  const key = row.key;
  switch (field) {
    case 'counterparty_name':
    case 'reference':
      return { key, field, op: 'contains', value: '' };
    case 'counterparty_iban':
      return { key, field, value: '' };
    case 'amount':
      return { key, field, minCents: null, maxCents: null };
    default:
      return { key, field: 'direction', value: 'out' };
  }
}

export function RuleDialog({
  ruleId,
  initial,
  origin,
  categories,
  onClose,
  onSaved,
}: RuleDialogProps) {
  const save = useSaveRule(ruleId);
  const [state, setState] = useState<RuleFormState>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [notice, setNotice] = useState<AllocationNotice | null>(null);

  const directChoices = categories.filter((category) => category.archivedAt === null);
  const categoryId = state.action?.kind === 'direct' ? state.action.categoryId : null;
  const category = directChoices.find((one) => one.id === categoryId) ?? null;
  const contactRule = state.action?.kind === 'contact';
  const problems = validate(state, contactRule || category !== null);
  const autoAllowed = category?.allowsDirect === true;

  const patchRow = (key: string, row: ConditionRow) => {
    setState((current) => ({
      ...current,
      rows: current.rows.map((one) => (one.key === key ? row : one)),
    }));
  };

  const confirm = async () => {
    setSubmitted(true);
    setNotice(null);
    const input: RuleInput | null = hasProblems(problems) ? null : toInput(state);
    if (hasProblems(problems)) return;
    if (input === null) {
      setNotice({ title: allocationText('ruleInvalid') });
      return;
    }
    if (save.isPending) return;
    try {
      await save.mutateAsync(input);
    } catch (error) {
      setNotice(allocationNotice(error));
      return;
    }
    toast({ tone: 'positive', title: allocationText('ruleSaved') });
    onSaved();
  };

  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
    >
      <DialogContent
        busy={save.isPending}
        title={allocationText(ruleId === null ? 'ruleCreateTitle' : 'ruleEditTitle')}
        {...(origin ? { description: origin } : {})}
        footer={
          <DialogFooter
            confirm={{
              label: allocationText(ruleId === null ? 'ruleConfirm' : 'ruleConfirmEdit'),
              shortcut: '⌘↵',
              loading: save.isPending,
              onClick: () => {
                void confirm();
              },
            }}
          />
        }
      >
        <div className="flex flex-col gap-5">
          {notice ? (
            <Banner variant="inline" tone="critical" title={notice.title}>
              {notice.text}
            </Banner>
          ) : null}
          <FormField
            label={allocationText('ruleName')}
            hint={allocationText('ruleNameHint')}
            error={submitted ? problems.name : undefined}
          >
            <Input
              value={state.name}
              maxLength={120}
              onChange={(event) => {
                setState({ ...state, name: event.target.value });
              }}
            />
          </FormField>

          <section aria-label={allocationText('ruleConditions')} className="flex flex-col gap-3">
            <h3 className="text-heading m-0">{allocationText('ruleConditions')}</h3>
            <p className="text-meta m-0 text-muted">{allocationText('ruleConditionsHint')}</p>
            {submitted && problems.general ? (
              <Banner variant="inline" tone="warning" title={problems.general} />
            ) : null}
            {state.rows.map((row, index) => {
              const n = index + 1;
              const error = submitted ? problems.rows[row.key] : undefined;
              return (
                <div key={row.key} className="flex flex-wrap items-start gap-2">
                  <Select
                    aria-label={allocationText('ruleFieldLabel', { n })}
                    options={FIELD_OPTIONS}
                    value={row.field}
                    onValueChange={(field) => {
                      patchRow(row.key, convert(row, field));
                    }}
                  />
                  {row.field === 'counterparty_name' || row.field === 'reference' ? (
                    <>
                      <Select
                        aria-label={allocationText('ruleOpLabel', { n })}
                        options={OP_OPTIONS}
                        value={row.op}
                        onValueChange={(op) => {
                          patchRow(row.key, {
                            ...row,
                            op: op === 'starts_with' ? 'starts_with' : 'contains',
                          });
                        }}
                      />
                      <FormField label={allocationText('ruleValueLabel', { n })} error={error}>
                        <Input
                          value={row.value}
                          maxLength={200}
                          onChange={(event) => {
                            patchRow(row.key, { ...row, value: event.target.value });
                          }}
                        />
                      </FormField>
                    </>
                  ) : null}
                  {row.field === 'counterparty_iban' ? (
                    <FormField label={allocationText('ruleIbanLabel', { n })} error={error}>
                      <Input
                        value={row.value}
                        maxLength={40}
                        onChange={(event) => {
                          patchRow(row.key, { ...row, value: event.target.value });
                        }}
                      />
                    </FormField>
                  ) : null}
                  {row.field === 'amount' ? (
                    <>
                      <FormField label={allocationText('ruleAmountFrom')} error={error}>
                        <MoneyInput
                          className="w-field-min"
                          value={row.minCents}
                          onValueChange={(minCents) => {
                            patchRow(row.key, { ...row, minCents });
                          }}
                        />
                      </FormField>
                      <FormField label={allocationText('ruleAmountTo')}>
                        <MoneyInput
                          className="w-field-min"
                          value={row.maxCents}
                          onValueChange={(maxCents) => {
                            patchRow(row.key, { ...row, maxCents });
                          }}
                        />
                      </FormField>
                    </>
                  ) : null}
                  {row.field === 'direction' ? (
                    <Select
                      aria-label={allocationText('ruleDirectionLabel', { n })}
                      options={[
                        { value: 'in', label: allocationText('ruleDirectionIn') },
                        { value: 'out', label: allocationText('ruleDirectionOut') },
                      ]}
                      value={row.value}
                      onValueChange={(value) => {
                        patchRow(row.key, { ...row, value: value === 'in' ? 'in' : 'out' });
                      }}
                    />
                  ) : null}
                  <IconButton
                    icon={Trash2}
                    label={allocationText('ruleRemoveCondition', { n })}
                    variant="quiet"
                    disabled={state.rows.length === 1}
                    onClick={() => {
                      setState({ ...state, rows: state.rows.filter((one) => one.key !== row.key) });
                    }}
                  />
                </div>
              );
            })}
            <div>
              <Button
                variant="quiet"
                icon={Plus}
                disabled={state.rows.length >= 10}
                onClick={() => {
                  setState({
                    ...state,
                    rows: [...state.rows, { ...emptyRow(), key: newRowKey() }],
                  });
                }}
              >
                {allocationText('ruleAddCondition')}
              </Button>
            </div>
          </section>

          <section aria-label={allocationText('ruleResult')} className="flex flex-col gap-3">
            <h3 className="text-heading m-0">{allocationText('ruleResult')}</h3>
            {contactRule ? (
              <Banner
                variant="inline"
                tone="info"
                title={allocationText('ruleActionContactHint')}
              />
            ) : (
              <FormField
                label={allocationText('ruleThen')}
                error={submitted ? problems.action : undefined}
              >
                <Select
                  options={directChoices.map((one) => ({ value: one.id, label: one.name }))}
                  {...(categoryId ? { value: categoryId } : {})}
                  placeholder={allocationText('ruleActionCategory')}
                  onValueChange={(id) => {
                    const next = directChoices.find((one) => one.id === id);
                    setState({
                      ...state,
                      action: { kind: 'direct', categoryId: id },
                      autoApply: state.autoApply && next?.allowsDirect === true,
                    });
                  }}
                />
              </FormField>
            )}
            {!contactRule ? (
              <RadioGroup
                aria-label={allocationText('ruleMode')}
                value={state.autoApply ? 'auto' : 'suggest'}
                onValueChange={(value) => {
                  setState({ ...state, autoApply: value === 'auto' && autoAllowed });
                }}
              >
                <Radio
                  value="suggest"
                  label={allocationText('ruleModeSuggest')}
                  description={allocationText('ruleModeSuggestText')}
                />
                <Radio
                  value="auto"
                  label={allocationText('ruleModeAuto')}
                  description={
                    autoAllowed
                      ? allocationText('ruleModeAutoText')
                      : allocationText('ruleModeAutoOnlyDirect')
                  }
                  disabled={!autoAllowed}
                />
              </RadioGroup>
            ) : null}
          </section>

          <Switch
            layout="between"
            checked={state.active}
            onCheckedChange={(active) => {
              setState({ ...state, active });
            }}
            label={allocationText('ruleActive')}
          />
          {/* CONTRACT-GAP: no route previews how many past bank lines a rule would match. */}
          <p className="text-meta m-0 text-muted">{allocationText('ruleNote')}</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
