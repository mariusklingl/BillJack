// Uploading several files (RCP-01): every file is a call of its own, at most three run at the
// same time, and a file that fails never holds the others back. The queue keeps one entry per
// file with its own state; what the server answers decides in the end (the check in the browser
// only saves a round trip).
import type { ReceiptDuplicate, ReceiptUploadResponse } from '@billjack/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError } from '../../api/index.ts';
import type { EInvoiceReading } from './e-invoice.ts';
import { receiptText } from './receipts.messages.ts';

export const MAX_PARALLEL_UPLOADS = 3;

export type QueueState = 'waiting' | 'uploading' | 'done' | 'rejected';

export type QueueEntry = {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly state: QueueState;
  /** `rejected`: why. */
  readonly reason?: string;
  /** `done`: the draft that was made. */
  readonly receiptId?: string;
  /** `done`: another receipt carries the same file (R-BEL-02). */
  readonly duplicate?: ReceiptDuplicate;
  /** `done`: the draft was read from an e-invoice (RCP-13). */
  readonly eInvoice?: EInvoiceReading;
};

/** Why the server refused a file, in words. */
export function uploadFailureText(error: unknown, maxSizeText: string): string {
  if (isApiError(error)) {
    if (error.code === 'PAYLOAD_TOO_LARGE') {
      return receiptText('uploadTooLarge', { size: maxSizeText });
    }
    if (error.code === 'UNSUPPORTED_FILE_TYPE') return receiptText('uploadWrongType');
    if (error.code === 'RECEIPT_E_INVOICE_UNREADABLE') {
      return receiptText('uploadEInvoiceUnreadable');
    }
  }
  return receiptText('uploadFailed');
}

export type UploadQueueOptions = {
  send: (file: File) => Promise<ReceiptUploadResponse>;
  maxSizeText: string;
  /** Called after every file that became a draft. */
  onUploaded?: () => void;
  /**
   * Called when the queue runs dry: with the number of files this round held and the drafts that
   * were made (a single upload opens its editor, several stay in the list).
   */
  onSettled?: (round: { files: number; receiptIds: readonly string[] }) => void;
};

export type UploadQueue = {
  readonly entries: readonly QueueEntry[];
  /** Adds accepted files to the queue and refused ones to the list. */
  add: (accepted: readonly File[], rejected: readonly { file: File; reason: string }[]) => void;
  /** Takes an entry off the list (a waiting one is not sent any more). */
  remove: (id: string) => void;
  clear: () => void;
  readonly running: boolean;
};

let sequence = 0;
const nextId = (): string => {
  sequence += 1;
  return `upload-${String(sequence)}`;
};

export function useUploadQueue(options: UploadQueueOptions): UploadQueue {
  const [entries, setEntries] = useState<readonly QueueEntry[]>([]);
  const optionsRef = useRef(options);
  const files = useRef(new Map<string, File>());
  const waiting = useRef<string[]>([]);
  const active = useRef(0);
  const round = useRef({ files: 0, receiptIds: [] as string[] });
  const unmounted = useRef(false);
  const pumpRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    optionsRef.current = options;
  });
  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
    };
  }, []);

  const patch = useCallback((id: string, change: Partial<QueueEntry>) => {
    if (unmounted.current) return;
    setEntries((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
    );
  }, []);

  const pump = useCallback(() => {
    while (active.current < MAX_PARALLEL_UPLOADS && waiting.current.length > 0) {
      const id = waiting.current.shift();
      const file = id === undefined ? undefined : files.current.get(id);
      if (id === undefined || file === undefined) continue;
      active.current += 1;
      patch(id, { state: 'uploading' });
      const settle = () => {
        active.current -= 1;
        files.current.delete(id);
        if (active.current === 0 && waiting.current.length === 0) {
          const finished = round.current;
          round.current = { files: 0, receiptIds: [] };
          if (!unmounted.current) optionsRef.current.onSettled?.(finished);
        } else {
          pumpRef.current();
        }
      };
      optionsRef.current
        .send(file)
        .then((result) => {
          round.current.receiptIds.push(result.receipt.id);
          const duplicate = result.duplicates[0];
          patch(id, {
            state: 'done',
            receiptId: result.receipt.id,
            ...(duplicate ? { duplicate } : {}),
            ...(result.eInvoice ? { eInvoice: result.eInvoice } : {}),
          });
          optionsRef.current.onUploaded?.();
        })
        .catch((error: unknown) => {
          patch(id, {
            state: 'rejected',
            reason: uploadFailureText(error, optionsRef.current.maxSizeText),
          });
        })
        .finally(settle);
    }
  }, [patch]);
  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  const add = useCallback<UploadQueue['add']>(
    (accepted, rejected) => {
      const made: QueueEntry[] = [
        ...rejected.map(({ file, reason }) => ({
          id: nextId(),
          name: file.name,
          size: file.size,
          state: 'rejected' as const,
          reason,
        })),
        ...accepted.map((file) => {
          const id = nextId();
          files.current.set(id, file);
          return { id, name: file.name, size: file.size, state: 'waiting' as const };
        }),
      ];
      if (made.length === 0) return;
      setEntries((current) => [...current, ...made]);
      const accepting = made.filter((entry) => entry.state === 'waiting');
      round.current.files += accepting.length;
      waiting.current.push(...accepting.map((entry) => entry.id));
      pump();
    },
    [pump],
  );

  const remove = useCallback((id: string) => {
    if (waiting.current.includes(id)) {
      waiting.current = waiting.current.filter((candidate) => candidate !== id);
      files.current.delete(id);
      round.current.files = Math.max(0, round.current.files - 1);
    }
    setEntries((current) => current.filter((entry) => entry.id !== id));
  }, []);

  const clear = useCallback(() => {
    setEntries((current) =>
      current.filter((entry) => entry.state === 'waiting' || entry.state === 'uploading'),
    );
  }, []);

  return {
    entries,
    add,
    remove,
    clear,
    running: entries.some((entry) => entry.state === 'waiting' || entry.state === 'uploading'),
  };
}
