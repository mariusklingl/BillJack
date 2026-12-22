// The file of a receipt next to its form (SCR-31): shown exactly as it was stored, never run.
// A PDF goes into a frame, a picture into an `img`; both from an object URL of the bytes this
// client loaded, with the type fixed to one of the allowed types (`use-file-url.ts`) – so the
// browser can only ever treat the bytes as a PDF or a picture, never as a page. The frame has no
// `sandbox`: browsers refuse to run their PDF viewer inside a sandboxed frame and show nothing.
// The name of the file is text. Without a file there is the place to put one – or the card of an own receipt.
import type { Receipt } from '@billjack/contracts';
import { Download, Replace, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApiClient } from '../../../api/index.ts';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DocumentViewer,
  EmptyState,
  UploadZone,
  formatBytes,
} from '../../../ui/index.ts';
import { MAX_UPLOAD_BYTES } from '@billjack/contracts';
import { filePath } from '../api.ts';
import { RECEIPT_UPLOAD_ACCEPT } from '../e-invoice.ts';
import { receiptText } from '../receipts.messages.ts';
import { startDownload, useFilePreview } from '../use-file-url.ts';
import { SelfMadeCard } from './SelfMadeCard.tsx';
import { uploadHint } from './UploadPanel.tsx';

type Props = {
  receipt: Pick<Receipt, 'id' | 'file' | 'selfMade'>;
  /** A draft the person may change: replace and remove the file, attach one. */
  editable: boolean;
  /** Is a file being sent right now? */
  busy?: boolean;
  /** Why the last attempt failed, if it did. */
  problem?: string | null;
  onAttach?: (file: File) => void;
  onRemove?: () => void;
  onProblem?: (text: string) => void;
};

export function FilePanel({
  receipt,
  editable,
  busy,
  problem,
  onAttach,
  onRemove,
  onProblem,
}: Props) {
  const client = useApiClient();
  const { file } = receipt;
  const preview = useFilePreview(receipt.id, file);
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const zone = (
    <UploadZone
      variant="compact"
      accept={RECEIPT_UPLOAD_ACCEPT}
      hint={uploadHint()}
      maxSize={MAX_UPLOAD_BYTES}
      disabled={busy === true}
      aria-label={receiptText('fileAttach')}
      onFiles={(accepted, rejected) => {
        const [first] = accepted;
        if (first && onAttach) {
          onAttach(first);
          setReplacing(false);
        } else if (rejected[0]) {
          onProblem?.(rejected[0].reason);
        }
      }}
    />
  );

  if (file === null) {
    return (
      <div className="flex flex-col gap-4">
        {receipt.selfMade ? (
          <SelfMadeCard selfMade={receipt.selfMade} />
        ) : (
          <>
            <EmptyState
              kind="first-run"
              size="inline"
              title={receiptText('fileEmptyTitle')}
              description={receiptText('fileEmptyText')}
            />
            {editable ? zone : null}
            <p className="text-meta m-0 text-muted">{receiptText('fileEmptyHint')}</p>
          </>
        )}
        {problem ? (
          <p role="alert" className="text-meta m-0 text-status-critical">
            {problem}
          </p>
        ) : null}
      </div>
    );
  }

  const download = () => {
    startDownload(filePath(client, receipt.id, true));
  };

  return (
    <div className="flex flex-col gap-3">
      <DocumentViewer
        kind="live"
        label={receiptText('fileViewerLabel')}
        fileName={file.name}
        state={
          preview.state === 'loading' ? 'loading' : preview.state === 'error' ? 'error' : 'ready'
        }
        {...(preview.state === 'error' ? { onRetry: preview.retry, onDownload: download } : {})}
      >
        {/* UI-CANDIDATE: a viewer for browser-rendered files without the page and zoom tools of the sheet. */}
        {preview.state === 'ready' && preview.type === 'application/pdf' ? (
          <iframe
            title={receiptText('filePreviewPdf', { name: file.name })}
            src={preview.url}
            referrerPolicy="no-referrer"
            className="block aspect-a4 w-full border-0 bg-doc-paper"
          />
        ) : null}
        {preview.state === 'ready' && preview.type !== 'application/pdf' ? (
          <img
            src={preview.url}
            alt={receiptText('filePreviewImage', { name: file.name })}
            className="block h-auto w-full bg-doc-paper"
          />
        ) : null}
        {preview.state === 'unsupported' ? (
          <p className="text-body m-0 bg-doc-paper p-6 text-muted">
            {receiptText('fileNoPreview')}
          </p>
        ) : null}
      </DocumentViewer>

      <p className="text-meta m-0 text-muted">
        {receiptText('fileMetaChecksum', {
          size: formatBytes(file.sizeBytes),
          sum: file.sha256.slice(0, 12),
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" icon={Download} onClick={download}>
          {receiptText('fileDownload')}
        </Button>
        {editable ? (
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={Replace}
              disabled={busy === true}
              onClick={() => {
                setReplacing((open) => !open);
              }}
            >
              {receiptText('fileReplace')}
            </Button>
            <Button
              variant="quiet"
              size="sm"
              icon={Trash2}
              disabled={busy === true}
              onClick={() => {
                setRemoving(true);
              }}
            >
              {receiptText('fileRemove')}
            </Button>
          </>
        ) : null}
      </div>
      {editable && replacing ? zone : null}
      {problem ? (
        <p role="alert" className="text-meta m-0 text-status-critical">
          {problem}
        </p>
      ) : null}

      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent
          tone="critical"
          title={receiptText('fileRemoveTitle')}
          description={receiptText('fileRemoveText')}
          footer={
            <DialogFooter
              tone="critical"
              confirm={{
                label: receiptText('fileRemoveConfirm'),
                onClick: () => {
                  setRemoving(false);
                  onRemove?.();
                },
              }}
            />
          }
        />
      </Dialog>
    </div>
  );
}
