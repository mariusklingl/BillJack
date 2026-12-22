// The terms of an asset – name, day of acquisition, method, useful life, category, note – as a
// form; used to create an asset from a receipt item and to change one. The useful life is the
// person's input: BillJack proposes only what the tax research names (computer and software,
// `USEFUL_LIFE_SUGGESTIONS`), never a value from memory.
import { ASSET_METHODS, type AssetMethod, type UpdateAssetRequest } from '@billjack/contracts';
import { USEFUL_LIFE_SUGGESTIONS, type LowValueCheck } from '@billjack/domain';
import { useState } from 'react';
import { Banner, Button, Checkbox, DateInput, FormField, Input, Select } from '../../ui/index.ts';
import { CategoryPicker } from '../categories/public.ts';
import { assetText } from './assets.messages.ts';

export type TermsState = {
  name: string;
  acquiredOn: string | null;
  method: AssetMethod;
  life: string;
  categoryId: string | null;
  note: string;
  /** R-BEL-08: confirmed that the price contains VAT and the net value is within 800 €. */
  lowValueConfirmed: boolean;
};

export function termsOf(input: {
  name: string | null;
  acquiredOn: string | null;
  method: AssetMethod;
  usefulLifeMonths: number | null;
  categoryId: string | null;
  note: string | null;
}): TermsState {
  return {
    name: input.name ?? '',
    acquiredOn: input.acquiredOn,
    method: input.method,
    life: input.usefulLifeMonths === null ? '' : String(input.usefulLifeMonths),
    categoryId: input.categoryId,
    note: input.note ?? '',
    lowValueConfirmed: false,
  };
}

type Problems = Partial<Record<'name' | 'acquiredOn' | 'life' | 'categoryId', string>>;

function problemsOf(state: TermsState): Problems {
  const problems: Problems = {};
  if (state.name.trim() === '') problems.name = assetText('required');
  if (state.acquiredOn === null) problems.acquiredOn = assetText('required');
  if (state.categoryId === null) problems.categoryId = assetText('required');
  if (state.method === 'linear') {
    const life = Number(state.life);
    if (!Number.isInteger(life) || life < 1 || life > 1200)
      problems.life = assetText('lifeInvalid');
  }
  return problems;
}

/** The request body, or `null` with the problems shown. */
export function requestOf(state: TermsState): UpdateAssetRequest | null {
  if (Object.keys(problemsOf(state)).length > 0) return null;
  return {
    name: state.name.trim(),
    acquiredOn: state.acquiredOn ?? '',
    method: state.method,
    usefulLifeMonths:
      state.method === 'linear' ? Number(state.life) : state.method === 'gwg' ? null : 12,
    categoryId: state.categoryId ?? '',
    note: state.note.trim() === '' ? null : state.note.trim(),
    lowValueConfirmed: state.method === 'gwg' && state.lowValueConfirmed,
  };
}

export function AssetTermsForm({
  state,
  onChange,
  submitted,
  termsLocked = false,
  lowValue = 'allowed',
}: {
  readonly state: TermsState;
  readonly onChange: (next: TermsState) => void;
  readonly submitted: boolean;
  /** Only name and note may change. */
  readonly termsLocked?: boolean;
  /** R-BEL-08: whether the item may be written off at once (`lowValueCheck` of the domain). */
  readonly lowValue?: LowValueCheck;
}) {
  const problems = submitted ? problemsOf(state) : {};
  const [suggested, setSuggested] = useState<string | null>(null);
  const set = (change: Partial<TermsState>) => {
    onChange({ ...state, ...change });
  };
  return (
    <div className="flex flex-col gap-4">
      <FormField label={assetText('fieldName')} required error={problems.name}>
        <Input
          value={state.name}
          maxLength={200}
          onChange={(event) => {
            set({ name: event.target.value });
          }}
        />
      </FormField>
      <FormField
        label={assetText('fieldAcquired')}
        hint={assetText('fieldAcquiredHint')}
        required
        error={problems.acquiredOn}
      >
        <DateInput
          value={state.acquiredOn}
          readOnly={termsLocked}
          onValueChange={(value) => {
            set({ acquiredOn: value });
          }}
        />
      </FormField>
      <FormField label={assetText('fieldMethod')} required>
        <Select
          options={ASSET_METHODS.map((method) => ({
            value: method,
            label: assetText(`option_${method}`),
          }))}
          value={state.method}
          disabled={termsLocked}
          onValueChange={(value) => {
            const method = ASSET_METHODS.find((entry) => entry === value) ?? 'linear';
            set({ method, life: method === 'one_year_digital' ? '12' : state.life });
          }}
        />
      </FormField>
      {state.method === 'gwg' && !termsLocked && lowValue === 'refused' ? (
        <Banner variant="inline" tone="warning" title={assetText('gwgRefused')} />
      ) : null}
      {state.method === 'gwg' && !termsLocked && lowValue === 'confirm' ? (
        <Checkbox
          label={assetText('gwgConfirm')}
          description={assetText('gwgConfirmHint')}
          checked={state.lowValueConfirmed}
          onCheckedChange={(checked) => {
            set({ lowValueConfirmed: checked });
          }}
        />
      ) : null}
      {state.method === 'linear' ? (
        <FormField
          label={assetText('fieldLife')}
          hint={assetText('fieldLifeHint')}
          required
          error={problems.life}
        >
          <Input
            inputMode="numeric"
            value={state.life}
            readOnly={termsLocked}
            onChange={(event) => {
              set({ life: event.target.value.replace(/\D/gu, '') });
            }}
          />
        </FormField>
      ) : null}
      {state.method === 'linear' && !termsLocked ? (
        <div className="flex flex-wrap gap-2">
          {USEFUL_LIFE_SUGGESTIONS.map((suggestion) => (
            <Button
              key={suggestion.key}
              variant="secondary"
              size="sm"
              aria-pressed={suggested === suggestion.key}
              onClick={() => {
                setSuggested(suggestion.key);
                set({ method: suggestion.method, life: String(suggestion.usefulLifeMonths) });
              }}
            >
              {assetText(`suggestion_${suggestion.key}`)}
            </Button>
          ))}
        </div>
      ) : null}
      <FormField label={assetText('fieldCategory')} required error={problems.categoryId}>
        <CategoryPicker
          value={state.categoryId}
          direction="expense"
          disabled={termsLocked}
          invalid={problems.categoryId !== undefined}
          onValueChange={(id) => {
            set({ categoryId: id });
          }}
        />
      </FormField>
      <FormField label={assetText('fieldNote')}>
        <Input
          value={state.note}
          maxLength={1000}
          onChange={(event) => {
            set({ note: event.target.value });
          }}
        />
      </FormField>
    </div>
  );
}
