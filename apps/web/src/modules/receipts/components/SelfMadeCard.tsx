// What stands instead of a file on an own receipt (R-GOBD-09): what it was for and why there is
// no original. The texts are the person's own words; they are shown as text.
import type { SelfMadeReceipt } from '@billjack/contracts';
import { Card, KeyValueList } from '../../../ui/index.ts';
import { receiptText } from '../receipts.messages.ts';

export function SelfMadeCard({ selfMade }: { selfMade: SelfMadeReceipt }) {
  return (
    <Card title={receiptText('selfMadeCardTitle')}>
      <Card.Section>
        <KeyValueList
          aria-label={receiptText('selfMadeCardTitle')}
          items={[
            { label: receiptText('selfMadeCardOccasion'), value: selfMade.occasion },
            { label: receiptText('selfMadeCardReason'), value: selfMade.reason },
          ]}
        />
        <p className="text-meta m-0 mt-3 text-muted">{receiptText('selfMadeCardHint')}</p>
      </Card.Section>
    </Card>
  );
}
