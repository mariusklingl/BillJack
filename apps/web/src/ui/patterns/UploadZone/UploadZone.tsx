import { CircleCheck, File as FileIcon, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps, type Ref } from 'react';
import { useDropzone, type Accept, type FileRejection } from 'react-dropzone';
import { cn } from '../../lib/cn.ts';
import { mergeRefs } from '../../lib/refs.ts';
import { Badge } from '../../primitives/Badge/index.ts';
import { IconButton } from '../../primitives/Button/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { Kbd } from '../../primitives/Kbd/index.ts';
import { formatBytes, rejectionReason } from './files.ts';
import { uploadText } from './UploadZone.messages.ts';

// Drop zone and file list. The client-side check (type, size) only saves a round trip – the
// server checks again (docs/security.md). Rejected files are not handed on; the others are.
// Measures: components/UploadZone/styles.css – zone padding space-8 × space-6, dashed hairline
// `line-field`, radius-panel, gap space-1, icon size-icon-lg; compact: min height size-control,
// padding space-3, radius-control, gap space-2; file row padding space-3, hairline, gap space-3;
// bar size-progress high, square. Page: inset space-2, dashed border-tab accent, z-popover.

export type UploadFile = {
  id: string;
  name: string;
  /** Bytes. */
  size: number;
  state: 'uploading' | 'done' | 'rejected';
  /** 0–100 while uploading. */
  progress?: number;
  /** done: what follows ("als Beleg angelegt"); rejected: why and the way out. */
  reason?: string;
};

export type RejectedFile = { file: File; reason: string };

export const RECEIPT_ACCEPT: Accept = {
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
};

export const DEFAULT_MAX_SIZE = 20_000_000;

export type UploadZoneProps = Omit<ComponentProps<'div'>, 'onDrop' | 'children'> & {
  /** `zone`: several files. `compact`: one file. `page`: over the main area, only while dragging. */
  variant?: 'zone' | 'compact' | 'page';
  accept?: Accept;
  /** Bytes. */
  maxSize?: number;
  files?: readonly UploadFile[];
  /** New, accepted files; `rejected` carries the refused ones with their reason. */
  onFiles?: (accepted: File[], rejected: RejectedFile[]) => void;
  /** Cancel an upload / remove a file from the list. */
  onRemove?: (id: string) => void;
  /**
   * The line about what is accepted. Default: the receipt wording ("PDF, JPG oder PNG, höchstens
   * …"); pass your own when `accept` differs.
   */
  hint?: string;
  /** The key that opens the file picker, shown as a mark. */
  shortcut?: string;
  disabled?: boolean;
  /** Shows the "file over it" state without a pointer (gallery, tests); page: the overlay. */
  dragover?: boolean;
  /** How many files are being dragged (for "Loslassen, um 2 Dateien …"). */
  dragCount?: number;
};

function Bar({ progress }: { progress: number }) {
  return (
    <div
      role="progressbar"
      aria-label={uploadText('uploading')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={progress}
      className="mt-1 h-progress w-full bg-line"
    >
      <div style={{ '--bar': `${String(progress)}%` }} className="h-full w-(--bar) bg-accent" />
    </div>
  );
}

function FileRow({ file, onRemove }: { file: UploadFile; onRemove?: (id: string) => void }) {
  const rejected = file.state === 'rejected';
  return (
    <li className="flex items-start gap-3 border-b-hairline border-line py-3 last:border-b-0">
      <Icon icon={FileIcon} className="mt-0.5 text-muted" />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body font-semibold">{file.name}</span>
        {file.state === 'uploading' ? (
          <>
            <span className="text-meta text-muted">
              {formatBytes(file.size)} · {uploadText('uploading')}
              {file.progress === undefined ? '' : ` · ${String(file.progress)} %`}
            </span>
            {file.progress === undefined ? null : <Bar progress={file.progress} />}
          </>
        ) : (
          <span className={cn('text-meta', rejected ? 'text-status-critical' : 'text-muted')}>
            {rejected
              ? (file.reason ?? '')
              : [formatBytes(file.size), file.reason].filter(Boolean).join(' · ')}
          </span>
        )}
        {rejected ? <span className="text-meta text-muted">{formatBytes(file.size)}</span> : null}
      </div>
      <div className="flex flex-none items-center gap-2">
        {file.state === 'done' ? (
          <Badge tone="positive" variant="plain" icon={CircleCheck}>
            {uploadText('done')}
          </Badge>
        ) : null}
        {rejected ? (
          <Badge tone="critical" variant="plain" icon={X}>
            {uploadText('rejected')}
          </Badge>
        ) : null}
        {onRemove ? (
          <IconButton
            variant="quiet"
            size="sm"
            icon={X}
            label={`${uploadText(file.state === 'uploading' ? 'cancel' : 'remove')}: ${file.name}`}
            onClick={() => {
              onRemove(file.id);
            }}
          />
        ) : null}
      </div>
    </li>
  );
}

export function UploadZone({
  variant = 'zone',
  accept = RECEIPT_ACCEPT,
  maxSize = DEFAULT_MAX_SIZE,
  files = [],
  onFiles,
  onRemove,
  hint,
  shortcut,
  disabled = false,
  dragover = false,
  dragCount = 2,
  className,
  title,
  ref,
  ...rest
}: UploadZoneProps) {
  const [windowDrag, setWindowDrag] = useState(0);
  const compact = variant === 'compact';
  const page = variant === 'page';
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept,
    maxSize,
    disabled,
    multiple: !compact,
    noClick: true,
    noKeyboard: true,
    onDrop: (accepted: File[], refused: FileRejection[]) => {
      setWindowDrag(0);
      onFiles?.(
        accepted,
        refused.map((item) => ({ file: item.file, reason: rejectionReason(item, maxSize) })),
      );
    },
  });
  const counter = useRef(0);
  useEffect(() => {
    if (!page || disabled) return;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      counter.current += 1;
      setWindowDrag(event.dataTransfer?.items.length ?? 1);
    };
    const leave = () => {
      counter.current = Math.max(0, counter.current - 1);
      if (counter.current === 0) setWindowDrag(0);
    };
    const reset = () => {
      counter.current = 0;
      setWindowDrag(0);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', reset);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', reset);
    };
  }, [page, disabled]);

  const over = dragover || isDragActive;
  const count = windowDrag || dragCount;
  const maxText = formatBytes(maxSize).replace(/^(\d+),0 /, '$1 ');
  const metaText = hint ?? uploadText('meta', { size: maxText });
  const list =
    files.length > 0 ? (
      <ul aria-label={uploadText('files')} className="m-0 mt-2 flex list-none flex-col p-0">
        {files.map((file) => (
          <FileRow key={file.id} file={file} {...(onRemove ? { onRemove } : {})} />
        ))}
      </ul>
    ) : null;

  if (page) {
    const active = dragover || windowDrag > 0;
    const root = getRootProps({
      ...rest,
      'aria-hidden': active ? undefined : true,
      role: active ? 'status' : undefined,
      'data-dragover': active ? 'true' : undefined,
      className: cn(
        'absolute inset-2 z-popover items-center justify-center rounded-panel border-tab border-dashed border-accent p-6',
        active ? 'flex' : 'hidden',
        className,
      ),
    });
    return (
      <div {...root} ref={mergeRefs(ref, (root as { ref?: Ref<HTMLDivElement> }).ref)}>
        <input {...getInputProps()} />
        <div className="flex w-dialog max-w-full flex-col items-center gap-1 rounded-panel border-hairline border-accent bg-surface-selected px-6 py-8 text-center shadow-overlay">
          <Icon icon={Upload} size="lg" className="text-accent-text" />
          <span className="text-body font-semibold">{uploadText('drop', { count })}</span>
          <span className="text-meta text-muted">{metaText}</span>
        </div>
      </div>
    );
  }

  const root = getRootProps({
    ...rest,
    title,
    'data-dragover': over ? 'true' : undefined,
    'aria-disabled': disabled || undefined,
    className: cn(
      'flex border-hairline border-dashed border-line-field text-center transition-colors duration-hover ease-move',
      compact
        ? 'min-h-control items-center gap-2 rounded-control p-3 text-start'
        : 'flex-col items-center gap-1 rounded-panel px-6 py-8',
      !disabled && 'hover:border-text-muted data-[force~=hover]:border-text-muted',
      'has-[:focus-visible]:focus-ring data-[force~=focus]:focus-ring',
      over && 'border-solid border-accent bg-surface-selected hover:border-accent',
      disabled && 'cursor-not-allowed border-line text-disabled',
      className,
    ),
  });
  return (
    <div>
      <div {...root} ref={mergeRefs(ref, (root as { ref?: Ref<HTMLDivElement> }).ref)}>
        <input {...getInputProps()} />
        <Icon
          icon={Upload}
          size={compact ? 'md' : 'lg'}
          className={disabled ? 'text-disabled' : 'text-muted'}
        />
        <span className={cn('text-body font-semibold', compact && 'flex-1')}>
          {over ? (
            uploadText('drop', { count: dragCount })
          ) : (
            <>
              {uploadText(compact ? 'pickOne' : 'prompt')}{' '}
              <button
                type="button"
                disabled={disabled}
                onClick={open}
                className="cursor-pointer rounded-badge border-0 bg-transparent p-0 text-body font-semibold text-accent-text underline underline-offset-2 hover:text-default disabled:cursor-not-allowed disabled:text-disabled"
              >
                {uploadText('pick')}
              </button>
            </>
          )}
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 text-meta',
            disabled ? 'text-disabled' : 'text-hint',
          )}
        >
          {metaText}
          {shortcut ? <Kbd disabled={disabled}>{shortcut}</Kbd> : null}
        </span>
      </div>
      {list}
    </div>
  );
}
