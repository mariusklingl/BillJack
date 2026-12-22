// The preview of a file: the bytes come over the API client (never a link to the API as the
// target of a frame), become a Blob of the type the server stored, and live behind an object URL
// for as long as the preview is on screen. The URL is released when the preview goes away or
// another file takes its place.
import {
  RECEIPT_FILE_MIME_TYPES,
  type FileRef,
  type ReceiptFileMimeType,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useSyncExternalStore } from 'react';
import { useApiClient } from '../../api/index.ts';
import { fetchReceiptFile, RECEIPTS_KEY } from './api.ts';

export function previewTypeOf(mime: string): ReceiptFileMimeType | null {
  return RECEIPT_FILE_MIME_TYPES.find((type) => type === mime) ?? null;
}

export type FilePreview =
  | { readonly state: 'none' }
  | { readonly state: 'loading' }
  | { readonly state: 'error'; readonly retry: () => void }
  | { readonly state: 'unsupported' }
  | { readonly state: 'ready'; readonly url: string; readonly type: ReceiptFileMimeType };

type UrlStore = {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => string | null;
};

const NO_URL: UrlStore = { subscribe: () => () => undefined, getSnapshot: () => null };

/**
 * An object URL that lives exactly as long as someone watches it: made when the first watcher
 * subscribes, released with the last one (the preview left the screen, another file came).
 */
function objectUrlStore(blob: Blob): UrlStore {
  let url: string | null = null;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      if (listeners.size === 0) url = URL.createObjectURL(blob);
      listeners.add(listener);
      listener();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && url !== null) {
          URL.revokeObjectURL(url);
          url = null;
        }
      };
    },
    getSnapshot: () => url,
  };
}

export function useFilePreview(receiptId: string, file: FileRef | null): FilePreview {
  const client = useApiClient();
  const type = file ? previewTypeOf(file.mime) : null;
  const query = useQuery({
    queryKey: [...RECEIPTS_KEY, 'file', receiptId, file?.id ?? ''] as const,
    queryFn: () => fetchReceiptFile(client, receiptId),
    enabled: file !== null && type !== null,
    staleTime: Infinity,
    retry: false,
  });
  const blob = query.data;
  // The type is the one the contract allows, not whatever the response header says.
  const store = useMemo(
    () =>
      blob === undefined || type === null ? NO_URL : objectUrlStore(blob.slice(0, blob.size, type)),
    [blob, type],
  );
  const url = useSyncExternalStore(store.subscribe, store.getSnapshot, () => null);

  if (file === null) return { state: 'none' };
  if (type === null) return { state: 'unsupported' };
  if (query.isError) {
    return {
      state: 'error',
      retry: () => {
        void query.refetch();
      },
    };
  }
  if (url === null || query.isPending) return { state: 'loading' };
  return { state: 'ready', url, type };
}

/** Starts the download of the stored file (`?download=1`, an attachment: the page stays). */
export function startDownload(path: string): void {
  const link = document.createElement('a');
  link.href = path;
  link.download = '';
  link.rel = 'noopener';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
}
