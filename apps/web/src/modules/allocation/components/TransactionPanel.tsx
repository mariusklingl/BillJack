// The right side of the workbench: the current bank line, its best suggestion with the main
// action, the other suggestions, the search for documents and the actions around it. All
// decisions are made by the page; this panel shows and reports what was chosen.
import type { Category, MatchCandidate, Suggestion, Transaction } from '@billjack/contracts';
import { Link } from '@tanstack/react-router';
import { useCallback, useState, type RefObject } from 'react';
import {
  Amount,
  Banner,
  Button,
  Card,
  formatDate,
  formatMoney,
  KeyValueList,
  SuggestionCard,
  type Suggestion as CardSuggestion,
  type KeyValueItem,
  type SuggestionCardState,
} from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import type { AllocationNotice } from '../errors.ts';
import type { RowSuggestions } from '../use-row-suggestions.ts';
import { bySureness, cardOf } from '../view.ts';
import { AllocationList } from './AllocationList.tsx';
import { CandidateList } from './CandidateList.tsx';

export type PanelProps = {
  readonly line: Transaction;
  readonly accountName: string | null;
  readonly suggestions: RowSuggestions;
  readonly categories: readonly Category[];
  readonly canWrite: boolean;
  /** The tax year of the line is locked (R-ZUO-08). */
  readonly lockedYear: number | null;
  readonly notice: AllocationNotice | null;
  /** The suggestion that is being accepted right now. */
  readonly acceptingId: string | null;
  readonly searchRef: RefObject<HTMLInputElement | null>;
  readonly onAccept: (suggestion: Suggestion) => void;
  readonly onReject: (suggestion: Suggestion) => void;
  readonly onAllocate: (candidates: readonly MatchCandidate[]) => void;
  readonly onDirect: () => void;
  readonly onIgnore: (ignore: boolean) => void;
  readonly onRule: () => void;
};

/**
 * UI-CANDIDATE: a suggestion for reading only (locked year, no write permission). The
 * SuggestionCard always carries its two buttons; here nothing can be pressed, so only its text
 * is shown.
 */
function ReadOnlySuggestion({ suggestion }: { readonly suggestion: CardSuggestion }) {
  return (
    <div className="flex flex-col gap-1 rounded-panel border-hairline border-line p-4">
      <span className="font-semibold">{suggestion.subject.title}</span>
      {suggestion.subject.detail ? (
        <span className="text-muted">{suggestion.subject.detail}</span>
      ) : null}
      <span className="text-meta text-muted">{suggestion.reason}</span>
    </div>
  );
}

export function TransactionPanel({
  line,
  accountName,
  suggestions,
  canWrite,
  lockedYear,
  notice,
  acceptingId,
  searchRef,
  onAccept,
  onReject,
  onAllocate,
  onDirect,
  onIgnore,
  onRule,
}: PanelProps) {
  const [picked, setPicked] = useState<string[]>([]);
  // Every candidate the search has shown, so a ticked row survives a new search.
  const [known, setKnown] = useState<ReadonlyMap<string, MatchCandidate>>(new Map());
  const onSeen = useCallback((items: readonly MatchCandidate[]) => {
    setKnown((current) => {
      if (items.every((item) => current.get(item.id) === item)) return current;
      const next = new Map(current);
      for (const item of items) next.set(item.id, item);
      return next;
    });
  }, []);
  const open = line.state === 'open' || line.state === 'partial';
  const editable = canWrite && lockedYear === null;
  const ranked = suggestions.suggestions ? bySureness(suggestions.suggestions) : [];
  const [best, ...others] = ranked;
  const chosen = picked.flatMap((id) => {
    const found = known.get(id);
    return found ? [found] : [];
  });
  const pickedCents = chosen.reduce((sum, candidate) => sum + candidate.openCents, 0);

  const facts: KeyValueItem[] = [
    { label: allocationText('factBooking'), value: formatDate(line.bookingDate) },
    ...(line.valueDate
      ? [{ label: allocationText('factValue'), value: formatDate(line.valueDate) }]
      : []),
    ...(accountName ? [{ label: allocationText('factAccount'), value: accountName }] : []),
    ...(line.original
      ? [
          {
            label: allocationText('factOriginal'),
            value: allocationText('factOriginalValue', {
              amount: formatMoney(line.original.amountCents, line.original.currency),
              rate: line.original.exchangeRate ?? '–',
            }),
          },
        ]
      : []),
    ...(line.openCents !== Math.abs(line.amountCents) && line.state !== 'ignored'
      ? [
          {
            label: allocationText('factOpen'),
            value: <Amount value={line.openCents} sign="none" />,
          },
        ]
      : []),
    ...(line.note ? [{ label: allocationText('factNote'), value: line.note }] : []),
  ];

  const cardState = (id: string): SuggestionCardState =>
    acceptingId === id ? 'accepting' : 'open';

  return (
    <Card
      title={line.counterpartyName ?? allocationText('panelNoName')}
      meta={<Amount value={line.amountCents} sign="always" size="strong" />}
    >
      <Card.Section>
        <div className="flex flex-col gap-4">
          {line.reference ? <p className="m-0 break-words text-muted">{line.reference}</p> : null}
          <KeyValueList items={facts} density="compact" />

          {lockedYear !== null ? (
            <Banner
              variant="inline"
              tone="locked"
              title={allocationText('lockedTitle', { year: lockedYear })}
            >
              {allocationText('lockedText')}
            </Banner>
          ) : null}
          {!canWrite ? (
            <Banner variant="inline" tone="info" title={allocationText('readOnlyTitle')}>
              {allocationText('needsWrite')}
            </Banner>
          ) : null}
          {notice ? (
            <Banner variant="inline" tone="critical" title={notice.title}>
              {notice.text}
            </Banner>
          ) : null}

          {open ? (
            <>
              <section
                aria-label={allocationText('suggestionsTitle')}
                className="flex flex-col gap-3"
              >
                {suggestions.failed ? (
                  <Banner
                    variant="inline"
                    tone="warning"
                    title={allocationText('suggestionLoadError')}
                  />
                ) : suggestions.suggestions === undefined ? null : best ? (
                  editable ? (
                    <>
                      <SuggestionCard
                        suggestion={cardOf(best, line, suggestions.lookup)}
                        state={cardState(best.id)}
                        onAccept={() => {
                          onAccept(best);
                        }}
                        onReject={() => {
                          onReject(best);
                        }}
                      />
                      {others.map((other) => (
                        <SuggestionCard
                          key={other.id}
                          variant="compact"
                          active={false}
                          suggestion={cardOf(other, line, suggestions.lookup)}
                          state={cardState(other.id)}
                          onAccept={() => {
                            onAccept(other);
                          }}
                          onReject={() => {
                            onReject(other);
                          }}
                        />
                      ))}
                    </>
                  ) : (
                    ranked.map((one) => (
                      <ReadOnlySuggestion
                        key={one.id}
                        suggestion={cardOf(one, line, suggestions.lookup)}
                      />
                    ))
                  )
                ) : (
                  <div className="flex flex-col gap-1">
                    <h3 className="text-heading m-0">{allocationText('noSuggestionTitle')}</h3>
                    <p className="m-0 text-muted">{allocationText('noSuggestionText')}</p>
                  </div>
                )}
              </section>

              <CandidateList
                key={line.id}
                line={line}
                selected={picked}
                onSelectedChange={setPicked}
                searchRef={searchRef}
                selectable={editable}
                onSeen={onSeen}
              />

              {editable ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-meta text-muted" aria-live="polite">
                      {picked.length > 0
                        ? `${allocationText('candSelected', { amount: formatMoney(pickedCents) })} · ${
                            line.openCents - pickedCents >= 0
                              ? allocationText('candRest', {
                                  amount: formatMoney(line.openCents - pickedCents),
                                })
                              : allocationText('candRestOver')
                          }`
                        : ''}
                    </span>
                    <Button
                      variant={best ? 'secondary' : 'primary'}
                      disabled={chosen.length === 0}
                      onClick={() => {
                        onAllocate(chosen);
                      }}
                    >
                      {allocationText('actionAllocate')}
                    </Button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" shortcut="D" onClick={onDirect}>
                      {allocationText('actionDirect')}
                    </Button>
                    {/* CONTRACT-GAP: no route creates a receipt from a bank line; the link only opens the form. */}
                    {line.amountCents < 0 ? (
                      <Link to="/receipts/new" className="text-link self-center">
                        {allocationText('actionCreateReceipt')}
                      </Link>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      shortcut="I"
                      onClick={() => {
                        onIgnore(true);
                      }}
                    >
                      {allocationText('actionIgnore')}
                    </Button>
                    <Button variant="secondary" size="sm" shortcut="R" onClick={onRule}>
                      {allocationText('actionRule')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {line.state === 'ignored' ? (
            <>
              <p className="m-0 text-muted">{allocationText('hintIgnored')}</p>
              {editable ? (
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      onIgnore(false);
                    }}
                  >
                    {allocationText('actionUnignore')}
                  </Button>
                </div>
              ) : null}
            </>
          ) : null}

          {line.state === 'partial' || line.state === 'allocated' ? (
            <section
              aria-label={allocationText('allocationsTitle')}
              className="flex flex-col gap-2"
            >
              <h3 className="text-heading m-0">{allocationText('allocationsTitle')}</h3>
              <AllocationList owner={{ transactionId: line.id }} />
            </section>
          ) : null}
        </div>
      </Card.Section>
    </Card>
  );
}
