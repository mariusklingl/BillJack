// Create an asset from an item of a finalized expense receipt (RCP-16, R-AFA-01). The form starts
// from the prefill of the server: name, day, method and category; next to it the item's amounts
// and the hint on the limits (250 € / 800 € net, R-BEL-08) – a hint, never a block.
import type { AssetPrefill } from '@billjack/contracts';
import { lowValueCheck } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  Card,
  DetailPage,
  EmptyState,
  KeyValueList,
  PageHeader,
  PageHeaderCrumbs,
  formatMoney,
  toast,
} from '../../ui/index.ts';
import { errorText, prefillOptions, useCreateAsset } from './api.ts';
import { assetText } from './assets.messages.ts';
import { AssetTermsForm, requestOf, termsOf, type TermsState } from './AssetTermsForm.tsx';

const ID = /^[0-9a-f-]{36}$/u;

export function ThresholdHint({ prefill }: { readonly prefill: AssetPrefill }) {
  const { classification } = prefill;
  const amount = formatMoney(classification.netCents);
  return (
    <Banner
      variant="inline"
      tone={classification.class === 'work_equipment' ? 'warning' : 'info'}
      title={assetText(`class_${classification.class}`, { amount })}
    >
      {classification.netBasis === 'gross' ? assetText('netFromGross') : null}
    </Banner>
  );
}

function NewAssetForm({ prefill }: { readonly prefill: AssetPrefill }) {
  const navigate = useNavigate();
  const create = useCreateAsset();
  const canWrite = useCan('write');
  const [state, setState] = useState<TermsState>(() =>
    termsOf({
      name: prefill.name,
      acquiredOn: prefill.acquiredOn,
      method: prefill.suggestedMethod,
      usefulLifeMonths: null,
      categoryId: prefill.suggestedCategoryId,
      note: null,
    }),
  );
  const [submitted, setSubmitted] = useState(false);

  const submit = async () => {
    setSubmitted(true);
    const body = requestOf(state);
    if (!body || create.isPending) return;
    try {
      const asset = await create.mutateAsync({
        ...body,
        receiptId: prefill.receiptId,
        receiptItemId: prefill.receiptItemId,
      });
      toast({ tone: 'positive', title: assetText('createdToast') });
      void navigate({ to: '/assets/$assetId', params: { assetId: asset.id } });
    } catch (error) {
      toast({ tone: 'critical', title: errorText(error) });
    }
  };

  const basis = prefill.costCents - prefill.privateCents;
  return (
    <DetailPage
      header={
        <PageHeader
          context={
            <PageHeaderCrumbs
              items={[
                {
                  label: assetText('detailBack'),
                  asChild: true as const,
                  children: <Link to="/assets" />,
                },
                { label: assetText('newTitle') },
              ]}
            />
          }
          title={assetText('newTitle')}
        />
      }
      primary={
        <Card title={assetText('factsTitle')}>
          <Card.Section>
            <form
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
              className="flex flex-col gap-4"
            >
              <AssetTermsForm
                state={state}
                onChange={setState}
                submitted={submitted}
                lowValue={lowValueCheck({
                  grossCents: prefill.costCents,
                  statedTaxCents: prefill.inputTaxCents,
                })}
              />
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  loading={create.isPending}
                  disabled={!canWrite}
                >
                  {assetText('create')}
                </Button>
                <Button variant="secondary" asChild>
                  <Link to="/receipts/$receiptId" params={{ receiptId: prefill.receiptId }}>
                    {assetText('cancel')}
                  </Link>
                </Button>
              </div>
            </form>
          </Card.Section>
        </Card>
      }
      secondary={
        <>
          <ThresholdHint prefill={prefill} />
          {prefill.privateSharePct > 0 ? (
            <Banner
              variant="inline"
              tone="info"
              title={assetText('privateHint', {
                pct: prefill.privateSharePct,
                amount: formatMoney(basis),
              })}
            />
          ) : null}
          <Card title={assetText('factReceipt')}>
            <Card.Section>
              <KeyValueList
                items={[
                  { label: assetText('factCost'), value: formatMoney(prefill.costCents) },
                  ...(prefill.inputTaxCents === null
                    ? []
                    : [
                        {
                          label: assetText('factInputTax'),
                          value: formatMoney(prefill.inputTaxCents),
                        },
                      ]),
                  { label: assetText('factBasis'), value: formatMoney(basis) },
                  {
                    label: assetText('factReceipt'),
                    value: (
                      <Link
                        to="/receipts/$receiptId"
                        params={{ receiptId: prefill.receiptId }}
                        className="text-link"
                      >
                        {assetText('factReceiptLink')}
                      </Link>
                    ),
                  },
                ]}
              />
            </Card.Section>
          </Card>
        </>
      }
    />
  );
}

export function NewAssetPage() {
  const client = useApiClient();
  const search: Record<string, unknown> = useSearch({ strict: false });
  const receiptId = typeof search['receiptId'] === 'string' ? search['receiptId'] : '';
  const receiptItemId = typeof search['receiptItemId'] === 'string' ? search['receiptItemId'] : '';
  const valid = ID.test(receiptId) && ID.test(receiptItemId);
  const prefill = useQuery({ ...prefillOptions(client, receiptId, receiptItemId), enabled: valid });

  if (!valid || prefill.isError) {
    return (
      <EmptyState
        kind="error"
        title={assetText('prefillFailed')}
        description={prefill.isError ? errorText(prefill.error) : undefined}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/receipts">{assetText('cancel')}</Link>
          </Button>
        }
      />
    );
  }
  if (!prefill.data) return <Card title={assetText('newTitle')} />;
  if (prefill.data.assetId) {
    return (
      <EmptyState
        kind="done"
        title={assetText('alreadyAsset')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/assets/$assetId" params={{ assetId: prefill.data.assetId }}>
              {assetText('openAsset')}
            </Link>
          </Button>
        }
      />
    );
  }
  return <NewAssetForm prefill={prefill.data} />;
}
