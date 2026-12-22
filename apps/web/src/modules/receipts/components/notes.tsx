// What the person is told at a field: a problem that stops saving or finalizing (an error) or a
// note that does not (a warning, e.g. "this receipt may exist already"). Both come from the
// findings of the check and from the local field errors; the sentences live in the messages.
import type { ReceiptCheckFinding } from '@billjack/contracts';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { duplicateIdOf, findingText } from '../check-messages.ts';
import type { FieldErrors } from '../editor-state.ts';
import { receiptText } from '../receipts.messages.ts';

export type FieldNotes = { error?: string; warning?: ReactNode };

type Key = Parameters<typeof receiptText>[0];

/**
 * The notes of one field. `findings` holds what is to be shown (blockers only once the person
 * asked to finalize – see the editor – and the notes always).
 */
export function notesFor(
  path: string,
  errors: FieldErrors,
  findings: readonly ReceiptCheckFinding[],
): FieldNotes {
  const local = errors[path];
  const here = findings.filter((finding) => finding.path === path);
  const blocker = here.find((finding) => finding.severity === 'blocker');
  const infos = here.filter((finding) => finding.severity === 'info');
  const notes: FieldNotes = {};
  if (local !== undefined) notes.error = receiptText(local as Key);
  else if (blocker) notes.error = findingText(blocker);
  if (infos.length > 0) {
    notes.warning = (
      <>
        {infos.map((finding, index) => {
          const duplicate = duplicateIdOf(finding);
          return (
            <span key={`${finding.code}-${String(index)}`} className="block">
              {findingText(finding)}
              {duplicate ? (
                <>
                  {' '}
                  <Link
                    to="/receipts/$receiptId"
                    params={{ receiptId: duplicate }}
                    className="text-link"
                  >
                    {receiptText('checkDuplicateOpen')}
                  </Link>
                </>
              ) : null}
            </span>
          );
        })}
      </>
    );
  }
  return notes;
}

/** `exactOptionalPropertyTypes`-safe spread for `FormField`. */
export function noteProps(notes: FieldNotes): { error?: string; warning?: ReactNode } {
  return {
    ...(notes.error === undefined ? {} : { error: notes.error }),
    ...(notes.warning === undefined ? {} : { warning: notes.warning }),
  };
}
