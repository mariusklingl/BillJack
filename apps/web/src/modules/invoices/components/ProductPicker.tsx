// "Aus Produkten wählen": search the catalog and put the product on the invoice as a new line.
// The line copies name, description, unit and price (PRD-03); the product is not touched again.
import type { Product } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useApiClient } from '../../../api/index.ts';
import { Combobox, Dialog, DialogContent, formatMoney } from '../../../ui/index.ts';
import { productSearchOptions } from '../api.ts';
import { invoiceText } from '../invoices.messages.ts';

type Props = {
  onPick: (product: Product) => void;
  onClose: () => void;
};

// UI-CANDIDATE: a product picker for line tables (search, then append a line); local dialog for now.
export function ProductPicker({ onPick, onClose }: Props) {
  const client = useApiClient();
  const [text, setText] = useState('');
  const products = useQuery(productSearchOptions(client, text));
  const items = products.data?.items ?? [];
  return (
    <Dialog
      variant="form"
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        title={invoiceText('productDialogTitle')}
        description={invoiceText('productDialogText')}
      >
        <Combobox
          aria-label={invoiceText('productSearch')}
          placeholder={invoiceText('productSearchPlaceholder')}
          options={items.map((product) => ({
            value: product.id,
            label: product.name,
            meta: formatMoney(product.priceCents),
          }))}
          loading={products.isFetching}
          emptyText={(query) => invoiceText('productNoHit', { query })}
          onSearch={setText}
          onValueChange={(id) => {
            const product = items.find((candidate) => candidate.id === id);
            if (product) {
              onPick(product);
              onClose();
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
