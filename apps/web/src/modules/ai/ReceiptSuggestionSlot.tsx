// The AI's suggestion in the receipt editor (RCP-14). Shows what the AI read
// from the file as a SuggestionCard: nothing is taken over before the click, and taking it over
// only fills empty fields of the draft – it never finalizes. While the file is being read the slot
// asks again for a short while; when reading failed it says why (in German, never a text of the
// provider) and offers to read again. Without the capability switched on it shows nothing.
import type { AiLastCall, AiReceiptState, AiSuggestion } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  formatDate,
  SuggestionCard,
  toast,
  type Suggestion,
} from '../../ui/index.ts';
import { aiFailureText, aiText } from './ai.messages.ts';
import { receiptStateOptions, useDecideSuggestion, useReadReceipt } from './api.ts';

/** How long the slot waits for a reading to finish before it offers the button again. */
const MAX_WAIT_MS = 90_000;
const POLL_MS = 2_000;

export type ReceiptSuggestionSlotProps = {
  receiptId: string;
  /**
   * Saves what was typed and answers the revision of the saved draft – or `null` when the draft
   * cannot be saved now (then nothing is taken over).
   */
  prepare: () => Promise<number | null>;
  /** The draft was filled on the server: the editor loads it again. */
  onFilled: () => void;
  /** Tests: ask again sooner. */
  pollMs?: number;
};

/** Waiting for a recorded call newer than `after`. */
type Waiting = { readonly after: string | null };

function cardOf(suggestion: AiSuggestion): Suggestion | null {
  const proposal = suggestion.proposal;
  if (proposal.kind !== 'receipt') return null;
  const detail = [
    proposal.number,
    proposal.receiptDate === null ? null : formatDate(proposal.receiptDate),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const amount =
    proposal.grossCents !== null
      ? { amount: proposal.grossCents }
      : proposal.original !== null
        ? { amount: proposal.original.amountCents, currency: proposal.original.currency }
        : {};
  return {
    kind: 'receipt',
    confidence: suggestion.confidence,
    source: 'ai',
    subject: {
      title: proposal.counterpartyName ?? aiText('untitled'),
      ...(detail === '' ? {} : { detail }),
      ...amount,
    },
    reason: suggestion.reason ?? aiText('reasonFallback'),
    consequence: aiText('consequence'),
  };
}

function failureOf(call: AiLastCall): string {
  switch (call.status) {
    case 'refused':
      return aiFailureText('refused');
    case 'truncated':
      return aiFailureText('truncated');
    case 'invalid':
      return aiFailureText('invalid_response');
    default:
      return aiFailureText(call.failure ?? 'unknown');
  }
}

const BLOCKED = {
  key_missing: 'blockedKey',
  consent_missing: 'blockedConsent',
  limit_reached: 'blockedLimit',
  file_too_large: 'blockedTooLarge',
} as const;

export function ReceiptSuggestionSlot({
  receiptId,
  prepare,
  onFilled,
  pollMs = POLL_MS,
}: ReceiptSuggestionSlotProps) {
  const client = useApiClient();
  const canWrite = useCan('write');
  // Right after an upload the job may still be reading: ask again until a call is recorded.
  const [waiting, setWaiting] = useState<Waiting | null>({ after: null });
  // Waiting ends after a while; then the button comes back.
  useEffect(() => {
    if (waiting === null) return;
    const timer = window.setTimeout(() => {
      setWaiting(null);
    }, MAX_WAIT_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [waiting]);
  const isWaiting = (state: AiReceiptState | undefined): boolean =>
    state !== undefined &&
    waiting !== null &&
    state.enabled &&
    state.blocker === null &&
    state.suggestion?.status !== 'open' &&
    (state.lastCall?.occurredAt ?? null) === waiting.after;
  const query = useQuery({
    ...receiptStateOptions(client, receiptId),
    enabled: canWrite,
    refetchInterval: (current) => (isWaiting(current.state.data) ? pollMs : false),
  });
  const read = useReadReceipt(receiptId);
  const decide = useDecideSuggestion(receiptId);

  const state = query.data;
  if (!canWrite || state === undefined || !state.enabled) return null;

  const readNow = () => {
    read.mutate(undefined, {
      onSuccess: (next) => {
        setWaiting({ after: next.lastCall?.occurredAt ?? null });
      },
      onError: () => {
        toast({ tone: 'critical', title: aiText('failed'), description: aiText('failedText') });
      },
    });
  };

  const suggestion = state.suggestion?.status === 'open' ? state.suggestion : null;
  const card = suggestion ? cardOf(suggestion) : null;
  if (suggestion && card) {
    const accept = async () => {
      const revision = await prepare();
      if (revision === null) {
        toast({ tone: 'critical', title: aiText('saveFirst') });
        return;
      }
      decide.mutate(
        { suggestionId: suggestion.id, decision: 'accept', revision },
        {
          onSuccess: () => {
            toast({
              tone: 'positive',
              title: aiText('accepted'),
              description: aiText('acceptedText'),
            });
            onFilled();
          },
          onError: (error) => {
            const stale = isApiError(error) && error.code === 'RECEIPT_DRAFT_STALE';
            toast({
              tone: 'critical',
              title: stale ? aiText('stale') : aiText('failed'),
              description: stale ? aiText('staleText') : aiText('failedText'),
            });
          },
        },
      );
    };
    return (
      <SuggestionCard
        suggestion={card}
        state={decide.isPending ? 'accepting' : 'open'}
        onAccept={() => {
          void accept();
        }}
        onReject={() => {
          decide.mutate(
            { suggestionId: suggestion.id, decision: 'reject' },
            {
              onSuccess: () => {
                toast({ tone: 'info', title: aiText('rejected') });
              },
              onError: () => {
                toast({ tone: 'critical', title: aiText('failed') });
              },
            },
          );
        }}
      />
    );
  }

  if (state.blocker !== null) {
    if (!(state.blocker in BLOCKED)) return null;
    const title = BLOCKED[state.blocker as keyof typeof BLOCKED];
    return (
      <Banner variant="inline" tone="info" title={aiText(title)}>
        {aiText('blockedText')}
      </Banner>
    );
  }

  if (isWaiting(state) || read.isPending) {
    return (
      <Banner variant="inline" tone="info" title={aiText('reading')}>
        {aiText('readingText')}
      </Banner>
    );
  }

  const action = (label: 'readButton' | 'readAgain') => (
    <Button size="sm" variant="secondary" icon={Sparkles} onClick={readNow}>
      {aiText(label)}
    </Button>
  );
  if (state.lastCall !== null && state.lastCall.status !== 'ok') {
    return (
      <Banner
        variant="inline"
        tone="warning"
        title={aiText('readFailed')}
        action={action('readAgain')}
      >
        {failureOf(state.lastCall)}
      </Banner>
    );
  }
  if (state.lastCall === null) {
    return (
      <Banner
        variant="inline"
        tone="info"
        title={aiText('idleTitle')}
        action={action('readButton')}
      >
        {aiText('idleText')}
      </Banner>
    );
  }
  return null;
}
