// The items of the invoice (INV-07): the table of the library with name, description, quantity,
// unit, price and the amount of every line; discounts per line and in total; the total. The
// amounts come from `calculateInvoice` (R-GELD-02, R-GELD-03) – nothing is calculated here.
import type { Product } from '@billjack/contracts';
import type { InvoiceCalculation } from '@billjack/domain';
import { useState } from 'react';
import {
  Button,
  Disclosure,
  LineItemTable,
  type LineItem,
  type LineItemTotal,
} from '../../../ui/index.ts';
import {
  emptyItem,
  quantityText,
  type DiscountDraft,
  type FieldErrors,
  type ItemDraft,
} from '../editor-state.ts';
import { invoiceText } from '../invoices.messages.ts';
import { DiscountControl } from './DiscountControl.tsx';
import { ProductPicker } from './ProductPicker.tsx';

type Props = {
  items: readonly ItemDraft[];
  totalDiscount: DiscountDraft;
  calculation: InvoiceCalculation;
  errors: FieldErrors;
  /** The labels of the units of the workspace; `undefined` while they load. */
  units: readonly string[] | undefined;
  /** The notice of § 19 from the sender; shown as the sentence that stands under the sum. */
  smallBusinessNotice: string | null;
  disabled: boolean;
  onItemsChange: (items: readonly ItemDraft[]) => void;
  onTotalDiscountChange: (discount: DiscountDraft) => void;
};

/** A line of the table back to a draft: what the person edits comes from the table, the rest stays. */
function draftsOf(rows: readonly LineItem[], before: readonly ItemDraft[]): ItemDraft[] {
  return rows.map((row) => {
    // A duplicated row arrives with the id of its source plus "-copy-…": it keeps the source's extras.
    const source =
      before.find((item) => item.key === row.id) ??
      before.find((item) => row.id.startsWith(`${item.key}-copy-`));
    const own = before.some((item) => item.key === row.id);
    return {
      key: own ? row.id : `${row.id}`,
      productId: source?.productId ?? null,
      name: row.name,
      description: row.description,
      quantity: row.quantity,
      unit: row.unit,
      unitPriceCents: row.unitPriceCents,
      discount: source?.discount ?? null,
    };
  });
}

function itemOfProduct(product: Product): ItemDraft {
  return emptyItem({
    productId: product.id,
    name: product.name,
    description: product.description ?? '',
    unit: product.unit ?? '',
    unitPriceCents: product.priceCents,
  });
}

export function ItemsSection({
  items,
  totalDiscount,
  calculation,
  errors,
  units,
  smallBusinessNotice,
  disabled,
  onItemsChange,
  onTotalDiscountChange,
}: Props) {
  const [picking, setPicking] = useState(false);
  const [totalOpen, setTotalOpen] = useState(false);
  const showTotal = totalDiscount !== null || totalOpen;

  const rows: LineItem[] = items.map((item, index) => {
    const quantityError = errors[`items.${String(index)}.quantityMilli`];
    return {
      id: item.key,
      name: item.name,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
      amountCents: calculation.items[index]?.netCents ?? null,
      ...(quantityError ? { error: { field: 'quantity' as const, message: quantityError } } : {}),
    };
  });

  const totals: LineItemTotal[] =
    calculation.totalDiscountCents !== 0 || totalDiscount !== null
      ? [
          { label: invoiceText('subtotal'), cents: calculation.subtotalCents },
          { label: invoiceText('totalDiscountLine'), cents: calculation.totalDiscountCents },
        ]
      : [];

  const add = (after?: string) => {
    const created = emptyItem();
    if (after === undefined) {
      onItemsChange([...items, created]);
      return;
    }
    const at = items.findIndex((item) => item.key === after);
    const next = [...items];
    next.splice(at + 1, 0, created);
    onItemsChange(next);
  };

  const hasDiscounts = items.some((item) => item.discount !== null);

  return (
    <section aria-labelledby="invoice-items" className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="invoice-items" className="text-section m-0">
          {invoiceText('sectionItems')}
        </h2>
        <span className="text-meta text-muted">
          {invoiceText('itemsCount', { count: items.length })}
        </span>
      </div>

      <div data-field="items">
        <LineItemTable
          items={rows}
          readOnly={disabled}
          {...(units ? { units } : {})}
          totals={totals}
          total={{ label: invoiceText('total'), cents: calculation.grossCents }}
          onChange={(next) => {
            onItemsChange(draftsOf(next, items));
          }}
          {...(disabled
            ? {}
            : {
                onAdd: () => {
                  add();
                },
                onAddAfter: (id: string) => {
                  add(id);
                },
                onPickProduct: () => {
                  setPicking(true);
                },
              })}
        />
      </div>

      {disabled ? null : (
        <div className="flex flex-wrap gap-1">
          <Button
            variant="quiet"
            size="sm"
            data-field="totalDiscount"
            onClick={() => {
              setTotalOpen(true);
              if (totalDiscount === null) onTotalDiscountChange({ kind: 'percent', text: '' });
            }}
          >
            {invoiceText('totalDiscount')}
          </Button>
        </div>
      )}

      {showTotal ? (
        <div className="flex flex-col gap-2" data-field="totalDiscount">
          <h3 className="text-strong m-0">{invoiceText('totalDiscountTitle')}</h3>
          <DiscountControl
            name={invoiceText('totalDiscountTitle')}
            value={totalDiscount}
            allowNone={false}
            disabled={disabled}
            error={errors['totalDiscount']}
            onChange={onTotalDiscountChange}
          />
          {disabled ? null : (
            <div>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  setTotalOpen(false);
                  onTotalDiscountChange(null);
                }}
              >
                {invoiceText('totalDiscountRemove')}
              </Button>
            </div>
          )}
        </div>
      ) : null}

      {/* UI-CANDIDATE: the line table has no discount column; the discounts of the lines sit in a list below it. */}
      {items.length > 0 && (!disabled || hasDiscounts) ? (
        <Disclosure title={invoiceText('itemDiscounts')} defaultOpen={hasDiscounts}>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {items.map((item, index) => (
              <li
                key={item.key}
                className="flex flex-col gap-1"
                data-field={`items.${String(index)}.discount`}
              >
                <span className="text-meta text-muted">
                  {invoiceText('itemDiscountFor', {
                    n: index + 1,
                    name: item.name || invoiceText('itemNameFallback'),
                  })}
                </span>
                <DiscountControl
                  name={`Position ${String(index + 1)}`}
                  value={item.discount}
                  allowNone
                  disabled={disabled}
                  error={errors[`items.${String(index)}.discount`]}
                  onChange={(discount) => {
                    onItemsChange(
                      items.map((candidate) =>
                        candidate.key === item.key ? { ...candidate, discount } : candidate,
                      ),
                    );
                  }}
                />
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}

      <p className="text-meta m-0 text-muted">
        {smallBusinessNotice ?? invoiceText('smallBusinessFallback')}
      </p>
      {picking ? (
        <ProductPicker
          onPick={(product) => {
            onItemsChange([...items, itemOfProduct(product)]);
          }}
          onClose={() => {
            setPicking(false);
          }}
        />
      ) : null}
    </section>
  );
}

export { quantityText };
