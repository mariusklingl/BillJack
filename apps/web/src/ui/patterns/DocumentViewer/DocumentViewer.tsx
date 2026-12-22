import {
  CircleAlert,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Image as ImageIcon,
  ReceiptText,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button, IconButton } from '../../primitives/Button/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { Skeleton, SkeletonStatus } from '../../primitives/Skeleton/index.ts';
import { documentViewerText } from './DocumentViewer.messages.ts';

export type DocumentViewerProps = Omit<ComponentProps<'section'>, 'children'> & {
  /** Name of the document (the accessible name when there is no `fileName`). */
  label: string;
  fileName?: string;
  /**
   * `live` draws its children as the sheet and has no zoom and no download. It is named
   * "Live-Vorschau" unless a `fileName` says what is shown (a finalized document).
   */
  kind?: 'pdf' | 'image' | 'live';
  page?: number;
  pageCount?: number;
  onPageChange?: (page: number) => void;
  /** Percent, or `fit` (page width). The caller scales the page; the viewer only holds the tools. */
  zoom?: number | 'fit';
  onZoomChange?: (zoom: number | 'fit') => void;
  onDownload?: () => void;
  state?: 'ready' | 'loading' | 'error' | 'empty';
  onRetry?: () => void;
  /** Content of the empty state (a compact upload zone). */
  emptySlot?: ReactNode;
  /** The page(s): an `InvoiceDocument`, an image, or a PDF renderer. */
  children?: ReactNode;
};

const ZOOM_STEP = 25;

/**
 * Paper on a tray: file name, page, zoom and download on top, the page below. It does not render
 * PDFs; the caller puts the rendered page (or an `InvoiceDocument`, or an image) in as `children`.
 */
export function DocumentViewer({
  label,
  fileName,
  kind = 'pdf',
  page = 1,
  pageCount = 1,
  onPageChange,
  zoom = 'fit',
  onZoomChange,
  onDownload,
  state = 'ready',
  onRetry,
  emptySlot,
  children,
  className,
  ...rest
}: DocumentViewerProps) {
  const live = kind === 'live';
  const current = zoom === 'fit' ? 100 : zoom;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.target instanceof HTMLInputElement) return;
    if (!live && event.key === '+') onZoomChange?.(Math.min(300, current + ZOOM_STEP));
    else if (!live && event.key === '-') onZoomChange?.(Math.max(50, current - ZOOM_STEP));
    else if (!live && event.key === '0') onZoomChange?.('fit');
    else if (event.key === 'PageDown' && page < pageCount) onPageChange?.(page + 1);
    else if (event.key === 'PageUp' && page > 1) onPageChange?.(page - 1);
    else return;
    event.preventDefault();
  }

  const name = (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-default">
      <Icon icon={kind === 'image' ? ImageIcon : FileText} size="sm" className="text-muted" />
      <span className="truncate">{fileName ?? (live ? documentViewerText('live') : label)}</span>
    </span>
  );

  return (
    <section
      {...rest}
      aria-label={label}
      aria-busy={state === 'loading' || undefined}
      className={cn(
        'flex min-w-0 flex-col gap-3.5 rounded-panel bg-surface-tray px-6 pt-4 pb-7',
        className,
      )}
    >
      <div
        role="toolbar"
        onKeyDown={onKeyDown}
        aria-label={documentViewerText('toolbar')}
        className="text-meta flex min-h-control-sm flex-wrap items-center justify-between gap-x-3 gap-y-2 text-muted"
      >
        {state === 'loading' ? (
          <span role="status" className="inline-flex items-center gap-1.5">
            {documentViewerText('loading')}
          </span>
        ) : (
          name
        )}
        {state === 'ready' || state === 'loading' ? (
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <IconButton
                icon={ChevronLeft}
                label={documentViewerText('previous')}
                variant="quiet"
                size="sm"
                disabled={page <= 1}
                onClick={() => {
                  onPageChange?.(page - 1);
                }}
              />
              <span aria-live="polite">
                {documentViewerText(live ? 'liveMeta' : 'pageOf', {
                  page: String(page),
                  count: String(pageCount),
                })}
              </span>
              <IconButton
                icon={ChevronRight}
                label={documentViewerText('next')}
                variant="quiet"
                size="sm"
                disabled={page >= pageCount}
                onClick={() => {
                  onPageChange?.(page + 1);
                }}
              />
            </span>
            {live ? null : (
              <span className="inline-flex items-center gap-1 border-s border-line ps-3">
                <IconButton
                  icon={ZoomOut}
                  label={documentViewerText('zoomOut')}
                  variant="quiet"
                  size="sm"
                  onClick={() => {
                    onZoomChange?.(Math.max(50, current - ZOOM_STEP));
                  }}
                />
                <span>
                  {zoom === 'fit'
                    ? documentViewerText('fit')
                    : documentViewerText('zoomLevel', { zoom: String(zoom) })}
                </span>
                <IconButton
                  icon={ZoomIn}
                  label={documentViewerText('zoomIn')}
                  variant="quiet"
                  size="sm"
                  onClick={() => {
                    onZoomChange?.(Math.min(300, current + ZOOM_STEP));
                  }}
                />
              </span>
            )}
            {!live && onDownload ? (
              <Button variant="quiet" size="sm" icon={Download} onClick={onDownload}>
                {documentViewerText('download')}
              </Button>
            ) : null}
          </span>
        ) : null}
      </div>

      {state === 'ready' ? (
        <div className="flex min-w-0 flex-col items-center gap-6 overflow-x-auto">
          <div className="w-full max-w-paper-preview shadow-paper">{children}</div>
        </div>
      ) : null}

      {state === 'loading' ? (
        <div className="flex min-w-0 flex-col items-center">
          <SkeletonStatus>{documentViewerText('loading')}</SkeletonStatus>
          <div className="w-full max-w-paper-preview shadow-paper">
            <div
              aria-hidden="true"
              className="flex aspect-a4 w-full flex-col gap-3 bg-doc-paper px-9 py-10"
            >
              <Skeleton surface="paper" shape="title" width="40%" />
              <Skeleton surface="paper" width="30%" />
              <Skeleton surface="paper" width="35%" />
              <Skeleton surface="paper" shape="block" />
            </div>
          </div>
        </div>
      ) : null}

      {state === 'error' ? (
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-panel border border-dashed border-line-strong px-6 py-16 text-center"
        >
          <Icon icon={CircleAlert} size="lg" className="text-status-critical" />
          <p className="text-title m-0">{documentViewerText('errorTitle')}</p>
          <p className="text-body m-0 text-muted">{documentViewerText('errorText')}</p>
          <span className="inline-flex gap-2">
            {onRetry ? (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                {documentViewerText('reload')}
              </Button>
            ) : null}
            {onDownload ? (
              <Button variant="secondary" size="sm" icon={Download} onClick={onDownload}>
                {documentViewerText('download')}
              </Button>
            ) : null}
          </span>
        </div>
      ) : null}

      {state === 'empty' ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-panel border border-dashed border-line-strong px-6 py-16 text-center">
          <Icon icon={ReceiptText} size="lg" className="text-hint" />
          <p className="text-title m-0">{documentViewerText('emptyTitle')}</p>
          <p className="text-body m-0 text-muted">{documentViewerText('emptyText')}</p>
          {emptySlot}
        </div>
      ) : null}
    </section>
  );
}
