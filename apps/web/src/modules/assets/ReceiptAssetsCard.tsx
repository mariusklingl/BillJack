// RCP-16 in the receipt's detail: per item of a finalized expense receipt "Als Anlagegut führen",
// or the asset it already is. Shown only where it matters – an item above the limit of work
// equipment (250 € net, R-BEL-08) or one that already is an asset; the receipt stays unchanged.
import type { Receipt } from '@billjack/contracts';
import { classifyAcquisition } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useApiClient, useCan } from '../../api/index.ts';
import { Button, Card, formatMoney } from '../../ui/index.ts';
import { receiptAssetsOptions } from './api.ts';
import { assetText } from './assets.messages.ts';

function candidates(receipt: Receipt) {
  return receipt.items.filter(
    (item) =>
      item.amountCents !== null &&
      item.amountCents > 0 &&
      classifyAcquisition({
        grossCents: item.amountCents,
        statedTaxCents: item.statedTax?.cents ?? null,
      }).class !== 'work_equipment',
  );
}

export function ReceiptAssetsCard({ receipt }: { readonly receipt: Receipt }) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const eligible =
    receipt.direction === 'expense' && receipt.finalizedAt !== null && receipt.cancelledAt === null;
  const assets = useQuery({ ...receiptAssetsOptions(client, receipt.id), enabled: eligible });
  if (!eligible) return null;
  const owned = new Map((assets.data?.items ?? []).map((asset) => [asset.receiptItemId, asset]));
  const items = receipt.items.filter(
    (item) => owned.has(item.id) || candidates(receipt).includes(item),
  );
  if (items.length === 0) return null;
  return (
    <Card title={assetText('receiptCardTitle')}>
      <Card.Section>
        <p className="m-0 text-muted">{assetText('receiptCardText')}</p>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((item) => {
            const asset = owned.get(item.id);
            return (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {assetText('receiptItemLabel', {
                    name: item.description ?? item.categoryName ?? '–',
                    amount: formatMoney(item.amountCents ?? 0),
                  })}
                </span>
                {asset ? (
                  <Button variant="secondary" size="sm" asChild>
                    <Link to="/assets/$assetId" params={{ assetId: asset.id }}>
                      {assetText('receiptItemAsset', { name: asset.name })}
                    </Link>
                  </Button>
                ) : canWrite && assets.isSuccess ? (
                  <Button variant="secondary" size="sm" asChild>
                    <Link
                      to="/assets/new"
                      search={{ receiptId: receipt.id, receiptItemId: item.id }}
                    >
                      {assetText('receiptItemAction')}
                    </Link>
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card.Section>
    </Card>
  );
}
