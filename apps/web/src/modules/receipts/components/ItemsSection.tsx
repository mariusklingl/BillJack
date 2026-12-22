// UI-CANDIDATE: `LineItemTable columns="receipt"` holds a plain name field per row; a row with a
// category picker, required details and a foldable private share needs its own block. Composed
// here from library parts until a variant exists.
// The positions of a receipt (RCP-05, R-BEL-01, R-BEL-10, R-EUR-10): one line per category with its
// amount, "Betrag aufteilen" adds a line, the sum follows at once (`receiptTotal` of the domain –
// the server counts again). Per line, behind "Weitere Angaben": the private share in percent and
// the tax printed on the receipt (information only, R-BEL-04). The details a category asks for
// (occasion, participants, place, recipient …) stand open under the line.
import type { Category, ReceiptCheckFinding } from '@billjack/contracts';
import { privateCents } from '@billjack/domain';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  Amount,
  Banner,
  Button,
  Disclosure,
  FormField,
  IconButton,
  Input,
  MoneyInput,
  Select,
  formatMoney,
} from '../../../ui/index.ts';
import { CategoryPicker } from '../../categories/public.ts';
import {
  MAX_ITEMS,
  TAX_RATES_BP,
  emptyItem,
  type DetailKey,
  type FieldErrors,
  type ItemDraft,
} from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';
import { noteProps, notesFor } from './notes.tsx';

const DETAIL_TEXT = {
  occasion: ['detailOccasion', 'detailOccasionHint'],
  participants: ['detailParticipants', 'detailParticipantsHint'],
  place: ['detailPlace', 'detailPlaceHint'],
  recipient: ['detailRecipient', 'detailRecipientHint'],
  kilometers: ['detailKilometers', undefined],
  route: ['detailRoute', undefined],
  days: ['detailDays', undefined],
} as const satisfies Record<DetailKey, readonly [string, string | undefined]>;

/** Details that are sentences or lists, not one word. */
const LONG_DETAILS: readonly DetailKey[] = ['occasion', 'participants'];

type Props = {
  items: readonly ItemDraft[];
  direction: 'expense' | 'income';
  errors: FieldErrors;
  findings: readonly ReceiptCheckFinding[];
  totalCents: number;
  disabled: boolean;
  /** The details the category of an item asks for. */
  requiredDetailsOf: (categoryId: string | null) => readonly DetailKey[];
  onItemsChange: (items: readonly ItemDraft[]) => void;
  /** A category was chosen: the editor applies what it presets beyond the line (recurring). */
  onCategoryChosen: (category: Category) => void;
  onUnreadable: (field: string, unreadable: boolean) => void;
};

function ItemRow({
  item,
  index,
  count,
  direction,
  errors,
  findings,
  disabled,
  required,
  onChange,
  onRemove,
  onCategoryChosen,
  onUnreadable,
}: {
  item: ItemDraft;
  index: number;
  count: number;
  direction: 'expense' | 'income';
  errors: FieldErrors;
  findings: readonly ReceiptCheckFinding[];
  disabled: boolean;
  required: readonly DetailKey[];
  onChange: (patch: Partial<ItemDraft>) => void;
  onRemove: () => void;
  onCategoryChosen: (category: Category) => void;
  onUnreadable: (field: string, unreadable: boolean) => void;
}) {
  const at = `items.${String(index)}`;
  const n = index + 1;
  const several = count > 1;
  const label = (
    one: Parameters<typeof receiptText>[0],
    many: Parameters<typeof receiptText>[0],
  ) => (several ? receiptText(many, { n }) : receiptText(one));
  const taxNotes = notesFor(`${at}.statedTax.cents`, errors, findings);
  const [moreOpen, setMoreOpen] = useState(item.privateSharePct > 0 || item.taxCents !== null);
  const privatePart =
    item.amountCents !== null && item.amountCents >= 1
      ? privateCents(item.amountCents, item.privateSharePct)
      : null;

  return (
    <li
      data-field={at}
      className="flex flex-col gap-3 border-b-hairline border-line py-4 first:pt-0 last:border-b-0"
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <FormField
          data-field={`${at}.categoryId`}
          label={label('itemCategory', 'itemCategoryOf')}
          required
          disabled={disabled}
          className="col-span-2"
          {...noteProps(notesFor(`${at}.categoryId`, errors, findings))}
        >
          <CategoryPicker
            value={item.categoryId}
            direction={direction}
            disabled={disabled}
            onValueChange={(id, category) => {
              // What the category presets never overwrites what is typed already.
              onChange({
                categoryId: id,
                ...(item.privateSharePct === 0
                  ? { privateSharePct: category.defaultPrivateSharePct }
                  : {}),
              });
              onCategoryChosen(category);
              if (category.defaultPrivateSharePct > 0 && item.privateSharePct === 0) {
                setMoreOpen(true);
              }
            }}
          />
        </FormField>
        <FormField
          data-field={`${at}.amountCents`}
          label={label('itemAmount', 'itemAmountOf')}
          required
          disabled={disabled}
          {...noteProps(notesFor(`${at}.amountCents`, errors, findings))}
        >
          <MoneyInput
            value={item.amountCents}
            onValueChange={(cents) => {
              onChange({ amountCents: cents });
            }}
            onUnreadableChange={(bad) => {
              onUnreadable(`${at}.amountCents`, bad);
            }}
          />
        </FormField>
        <FormField
          data-field={`${at}.description`}
          label={label('itemDescription', 'itemDescriptionOf')}
          disabled={disabled}
        >
          <Input
            value={item.description}
            maxLength={500}
            onChange={(event) => {
              onChange({ description: event.target.value });
            }}
          />
        </FormField>
      </div>

      {required.length > 0 ? (
        <div className="flex flex-col gap-3 rounded-panel bg-surface-tray p-4">
          <span className="text-caps text-muted">{receiptText('itemDetailsTitle')}</span>
          {required.map((key) => {
            const [labelKey, hintKey] = DETAIL_TEXT[key];
            const long = LONG_DETAILS.includes(key);
            return (
              <FormField
                key={key}
                data-field={`${at}.details.${key}`}
                label={receiptText(labelKey)}
                required
                disabled={disabled}
                {...(hintKey ? { hint: receiptText(hintKey) } : {})}
                {...noteProps(notesFor(`${at}.details.${key}`, errors, findings))}
              >
                {long ? (
                  <Input
                    multiline
                    rows={2}
                    maxLength={500}
                    value={item.details[key] ?? ''}
                    onChange={(event) => {
                      onChange({ details: { ...item.details, [key]: event.target.value } });
                    }}
                  />
                ) : (
                  <Input
                    maxLength={500}
                    value={item.details[key] ?? ''}
                    onChange={(event) => {
                      onChange({ details: { ...item.details, [key]: event.target.value } });
                    }}
                  />
                )}
              </FormField>
            );
          })}
        </div>
      ) : null}

      <Disclosure
        title={several ? receiptText('itemMoreOf', { n }) : receiptText('itemMore')}
        open={moreOpen || taxNotes.error !== undefined}
        onOpenChange={setMoreOpen}
      >
        <div className="flex flex-col gap-4 pb-3">
          <FormField
            data-field={`${at}.privateSharePct`}
            label={receiptText('itemPrivateShare')}
            disabled={disabled}
            hint={
              privatePart !== null && item.amountCents !== null && item.privateSharePct > 0
                ? receiptText('itemPrivateShareAmount', {
                    pct: item.privateSharePct,
                    amount: formatMoney(item.amountCents),
                    private: formatMoney(privatePart),
                  })
                : undefined
            }
          >
            <Input
              inputMode="numeric"
              addon={receiptText('itemPrivateShareAddon')}
              placeholder="0"
              value={item.privateSharePct === 0 ? '' : String(item.privateSharePct)}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, '').slice(0, 3);
                onChange({ privateSharePct: Math.min(100, Number(digits === '' ? '0' : digits)) });
              }}
            />
          </FormField>
          {privatePart !== null && item.amountCents !== null && item.privateSharePct > 0 ? (
            <p className="text-meta m-0 text-muted">
              {receiptText('itemPrivateShareHint', {
                business: formatMoney(item.amountCents - privatePart),
                private: formatMoney(privatePart),
              })}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            <FormField
              label={receiptText('itemStatedTaxRate')}
              disabled={disabled}
              className="col-span-1"
            >
              <Select
                value={String(item.taxRateBp)}
                options={TAX_RATES_BP.map((rate) => ({
                  value: String(rate),
                  label: `${String(rate / 100)} %`,
                }))}
                onValueChange={(value) => {
                  onChange({ taxRateBp: Number(value) });
                }}
              />
            </FormField>
            <FormField
              data-field={`${at}.statedTax.cents`}
              label={receiptText('itemStatedTaxAmount')}
              disabled={disabled}
              className="col-span-1"
              {...noteProps(taxNotes)}
            >
              <MoneyInput
                value={item.taxCents}
                onValueChange={(cents) => {
                  onChange({ taxCents: cents });
                }}
                onUnreadableChange={(bad) => {
                  onUnreadable(`${at}.statedTax.cents`, bad);
                }}
              />
            </FormField>
          </div>
          <p className="text-meta m-0 text-muted">{receiptText('itemStatedTaxHint')}</p>
        </div>
      </Disclosure>

      {disabled ? null : (
        <div className="flex justify-end">
          <IconButton
            variant="quiet"
            size="sm"
            icon={Trash2}
            label={receiptText('itemRemove', { n })}
            disabled={count <= 1}
            onClick={onRemove}
          />
        </div>
      )}
    </li>
  );
}

export function ItemsSection({
  items,
  direction,
  errors,
  findings,
  totalCents,
  disabled,
  requiredDetailsOf,
  onItemsChange,
  onCategoryChosen,
  onUnreadable,
}: Props) {
  const add = () => {
    if (items.length >= MAX_ITEMS) return;
    onItemsChange([...items, emptyItem()]);
  };
  // Shift+Enter inside the section adds a line; the fields keep their own meaning of Enter.
  const section = useRef<HTMLElement>(null);
  const addRef = useRef(add);
  useEffect(() => {
    addRef.current = add;
  });
  useEffect(() => {
    const node = section.current;
    if (!node || disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.key !== 'Enter') return;
      if (event.target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      addRef.current();
    };
    node.addEventListener('keydown', onKeyDown);
    return () => {
      node.removeEventListener('keydown', onKeyDown);
    };
  }, [disabled]);
  const itemsNotes = notesFor('items', errors, findings);

  return (
    <section
      aria-labelledby="receipt-items"
      data-field="items"
      className="flex flex-col gap-4"
      ref={section}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="receipt-items" className="text-section m-0">
          {receiptText('sectionItems')}
        </h2>
        <span className="text-meta text-muted">
          {receiptText('itemsCountText', { count: items.length })}
        </span>
      </div>
      {itemsNotes.error ? (
        <Banner variant="inline" tone="critical" title={itemsNotes.error} />
      ) : null}

      <ul aria-label={receiptText('sectionItems')} className="m-0 flex list-none flex-col p-0">
        {items.map((item, index) => (
          <ItemRow
            key={item.key}
            item={item}
            index={index}
            count={items.length}
            direction={direction}
            errors={errors}
            findings={findings}
            disabled={disabled}
            required={requiredDetailsOf(item.categoryId)}
            onChange={(patch) => {
              onItemsChange(
                items.map((candidate) =>
                  candidate.key === item.key ? { ...candidate, ...patch } : candidate,
                ),
              );
            }}
            onRemove={() => {
              onItemsChange(items.filter((candidate) => candidate.key !== item.key));
            }}
            onCategoryChosen={onCategoryChosen}
            onUnreadable={onUnreadable}
          />
        ))}
      </ul>

      {disabled ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="quiet"
            size="sm"
            icon={Plus}
            shortcut="⇧↵"
            disabled={items.length >= MAX_ITEMS}
            onClick={add}
          >
            {receiptText('itemSplit')}
          </Button>
          <span className="text-meta text-muted">
            {items.length >= MAX_ITEMS ? receiptText('itemsMax') : receiptText('itemSplitHint')}
          </span>
        </div>
      )}

      <dl className="text-body m-0 flex w-full flex-col gap-1 self-end border-t-hairline border-line-strong pt-2 font-semibold">
        <div className="flex justify-between">
          <dt>{receiptText('itemsTotal')}</dt>
          <dd className="m-0 text-end">
            <Amount value={totalCents} weight="total" />
          </dd>
        </div>
      </dl>
    </section>
  );
}
