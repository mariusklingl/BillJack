// Automatic saving of a draft (INV-09): the whole content goes to the server a moment after the
// last change, **one request at a time** – the answer carries the next revision, and a second
// save can only start with it. What changed meanwhile goes in the next round, never in parallel.
import type { InvoiceDraftContent } from '@billjack/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isApiError, useApiClient } from '../../api/index.ts';
import { saveDraft } from './api.ts';

export type SyncDisplay = 'saved' | 'saving' | 'error' | 'stale' | 'invalid';
export type SyncProblem = 'network' | 'rejected';

export type DraftSync = {
  /** What the header shows. */
  readonly display: SyncDisplay;
  readonly problem: SyncProblem | null;
  /** When the last save arrived (ms); `null`: nothing saved in this session yet. */
  readonly savedAt: number | null;
  /** Something is typed that the server does not have. */
  readonly dirty: boolean;
  /** Saves now and waits until the server has everything; `false`: it could not. */
  readonly flush: () => Promise<boolean>;
  /** The revision of the last answer (for the next request, e.g. finalize). */
  readonly revision: () => number;
  /** The save of this draft stopped for good (another window won, or it is finalized). */
  readonly stopped: boolean;
};

type Options = {
  invoiceId: string;
  /** The draft as read from the server. */
  initial: { revision: number; content: InvoiceDraftContent };
  /** What the form holds now. */
  content: InvoiceDraftContent;
  /** Fields that cannot be read yet: nothing is sent. */
  unreadable: boolean;
  /** `false` for a role that may only read. */
  enabled: boolean;
  delayMs: number;
  /** The draft was finalized in the meantime (409 `IMMUTABLE`). */
  onImmutable: () => void;
};

export function useDraftSync(options: Options): DraftSync {
  const { invoiceId, initial, content, unreadable, enabled, delayMs } = options;
  const client = useApiClient();
  const json = JSON.stringify(content);
  const initialJson = useRef(JSON.stringify(initial.content));

  const revisionRef = useRef(initial.revision);
  const savedJsonRef = useRef(initialJson.current);
  const latestRef = useRef<{ json: string; content: InvoiceDraftContent } | null>(null);
  const chainRef = useRef<Promise<boolean> | null>(null);
  const stoppedRef = useRef(false);
  const onImmutableRef = useRef(options.onImmutable);

  const [savedJson, setSavedJson] = useState(initialJson.current);
  const [status, setStatus] = useState<'idle' | 'saving' | 'error' | 'stale'>('idle');
  const [problem, setProblem] = useState<SyncProblem | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    onImmutableRef.current = options.onImmutable;
    latestRef.current = unreadable ? null : { json, content };
  });

  const run = useCallback(async (): Promise<boolean> => {
    for (;;) {
      if (stoppedRef.current) return false;
      const latest = latestRef.current;
      if (latest === null) return false;
      if (latest.json === savedJsonRef.current) {
        setStatus('idle');
        return true;
      }
      setStatus('saving');
      try {
        const saved = await saveDraft(client, invoiceId, revisionRef.current, latest.content);
        revisionRef.current = saved.revision;
        savedJsonRef.current = latest.json;
        setSavedJson(latest.json);
        setSavedAt(Date.now());
        setProblem(null);
      } catch (error) {
        if (isApiError(error) && error.code === 'INVOICE_DRAFT_STALE') {
          stoppedRef.current = true;
          setStatus('stale');
        } else if (isApiError(error) && error.code === 'IMMUTABLE') {
          stoppedRef.current = true;
          setStatus('idle');
          onImmutableRef.current();
        } else {
          setProblem(
            isApiError(error) && !error.isNetworkError && error.status < 500
              ? 'rejected'
              : 'network',
          );
          setStatus('error');
        }
        return false;
      }
    }
  }, [client, invoiceId]);

  const flush = useCallback((): Promise<boolean> => {
    if (stoppedRef.current) return Promise.resolve(false);
    chainRef.current ??= run().finally(() => {
      chainRef.current = null;
    });
    return chainRef.current;
  }, [run]);

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });

  const dirty = json !== savedJson;
  useEffect(() => {
    if (!enabled || unreadable || !dirty) return;
    const timer = window.setTimeout(() => {
      void flushRef.current();
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [enabled, unreadable, dirty, json, delayMs]);

  const display: SyncDisplay =
    status === 'stale'
      ? 'stale'
      : unreadable && dirty
        ? 'invalid'
        : status === 'error'
          ? 'error'
          : status === 'saving' || dirty
            ? 'saving'
            : 'saved';

  return {
    display,
    problem,
    savedAt,
    dirty,
    flush,
    revision: () => revisionRef.current,
    stopped: status === 'stale',
  };
}
