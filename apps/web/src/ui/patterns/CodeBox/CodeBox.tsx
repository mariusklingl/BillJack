import { Check, Copy, Download } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';

// Codes to type, scan or copy: recovery codes as a grid, the set-up key in groups of four, the
// QR code on a light frame. Spec: components/CodeBox. The design's CodeBox has seven props; here
// it is a frame plus four parts that are put inside it:
//   <CodeBox title meta> <CodeGrid/> | <CodeQr><CodeKey/></CodeQr> · <CodeHint/> · <CodeActions/>
// The codes are shown here and nowhere else; nothing is logged or stored.

const codeClass =
  'text-code font-sans tabular-nums slashed-zero tracking-code whitespace-nowrap select-all';

export type CodeBoxProps = Omit<ComponentProps<'section'>, 'title'> & {
  /** Heading in capitals ("Wiederherstellungscodes"). */
  title: string;
  /** Addition at the right ("10 Codes · je einmal nutzbar"). */
  meta?: ReactNode;
  /** Level of the heading: `2` (default) or `3`. */
  headingLevel?: 2 | 3;
};

export function CodeBox({
  title,
  meta,
  headingLevel = 2,
  className,
  children,
  ...rest
}: CodeBoxProps) {
  const id = useId();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section
      {...rest}
      aria-labelledby={id}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-panel border-hairline border-line bg-surface-raised p-4 text-default',
        className,
      )}
    >
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <Heading id={id} className="text-caps m-0 text-hint">
          {title}
        </Heading>
        {meta ? <span className="text-meta tabular-nums text-muted">{meta}</span> : null}
      </div>
      {children}
    </section>
  );
}

export type CodeItem = {
  value: string;
  /** Already used: struck through, not selectable. */ used?: boolean;
};

export type CodeGridProps = Omit<ComponentProps<'ol'>, 'children'> & {
  codes: readonly CodeItem[];
  /** Name of the list for screen readers. */
  label: string;
  /** Spoken after a used code. */
  usedLabel?: string;
};

/** Recovery codes: two columns, numbered, each selectable with one click. */
export function CodeGrid({
  codes,
  label,
  usedLabel = 'benutzt',
  className,
  ...rest
}: CodeGridProps) {
  return (
    <ol
      {...rest}
      aria-label={label}
      className={cn('m-0 grid list-none grid-cols-2 gap-x-8 gap-y-2 p-0', className)}
    >
      {codes.map((code, index) => (
        <li key={`${code.value}-${String(index)}`} className="flex items-baseline gap-2">
          <span
            aria-hidden="true"
            className="text-meta min-w-5 text-end tabular-nums text-hint"
          >{`${String(index + 1)}.`}</span>
          <span className={cn(codeClass, code.used && 'select-none text-hint line-through')}>
            {code.value}
            {code.used ? <span className="sr-only"> ({usedLabel})</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export type CodeKeyProps = Omit<ComponentProps<'p'>, 'children'> & {
  /** The key as one string; shown in groups of four. */
  value: string;
  /** Name for screen readers ("Einrichtungs-Schlüssel"). */
  label: string;
};

/** The set-up key in groups of four characters; breaks only between groups. */
export function CodeKey({ value, label, className, ...rest }: CodeKeyProps) {
  const groups = value.replace(/\s+/g, '').match(/.{1,4}/g) ?? [];
  return (
    <p {...rest} aria-label={label} className={cn('m-0 flex flex-wrap gap-x-3 gap-y-1', className)}>
      {groups.map((group, index) => (
        <span key={`${group}-${String(index)}`} className={codeClass}>
          {group}
        </span>
      ))}
    </p>
  );
}

export type CodeQrProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** What the code contains (`otpauth://…`). It only becomes the picture; it is not printed. */
  value: string;
  /** Accessible name of the picture. */
  label: string;
  /** Next to the picture: hint, key, actions. */
  children?: ReactNode;
};

/** QR code (always dark on paper white, so every camera reads it) with a body next to it. */
export function CodeQr({ value, label, className, children, ...rest }: CodeQrProps) {
  return (
    <div {...rest} className={cn('flex flex-wrap items-start gap-x-6 gap-y-4', className)}>
      <div className="inline-flex flex-none self-start rounded-control border-hairline border-line bg-doc-paper p-3 text-doc-text">
        <QRCodeSVG
          value={value}
          level="M"
          bgColor="transparent"
          fgColor="currentColor"
          marginSize={0}
          role="img"
          aria-label={label}
          shapeRendering="crispEdges"
          className="block size-qr"
        />
      </div>
      <div className="flex min-w-field-min flex-1 flex-col gap-2">{children}</div>
    </div>
  );
}

/** A sentence under the codes: what they are for and where they belong. */
export function CodeHint({ className, ...rest }: ComponentProps<'p'>) {
  return <p {...rest} className={cn('text-meta m-0 text-muted', className)} />;
}

export type CodeActionsProps = {
  /** The text that goes to the clipboard. */
  copyText?: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** Called with the failure when the browser refuses the clipboard. */
  onCopyFailed?: () => void;
  /** Text of the file for "Als Textdatei herunterladen" (made in the browser, never sent). */
  downloadText?: string;
  downloadName?: string;
  downloadLabel?: string;
};

const COPIED_MS = 2000;

/** "Kopieren" (then 2 s "Kopiert") and "Als Textdatei herunterladen". */
export function CodeActions({
  copyText,
  copyLabel = 'Kopieren',
  copiedLabel = 'Kopiert',
  onCopyFailed,
  downloadText,
  downloadName = 'codes.txt',
  downloadLabel = 'Als Textdatei herunterladen',
}: CodeActionsProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    if (copyText === undefined) return;
    try {
      await navigator.clipboard.writeText(copyText);
    } catch {
      onCopyFailed?.();
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setCopied(false);
    }, COPIED_MS);
  }

  function download() {
    if (downloadText === undefined) return;
    const url = URL.createObjectURL(new Blob([downloadText], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadName;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {copyText !== undefined ? (
        <Button variant="secondary" size="sm" icon={Copy} onClick={() => void copy()}>
          {copyLabel}
        </Button>
      ) : null}
      {downloadText !== undefined ? (
        <Button variant="quiet" size="sm" icon={Download} onClick={download}>
          {downloadLabel}
        </Button>
      ) : null}
      <span
        role="status"
        className="text-meta inline-flex items-center gap-1.5 text-status-positive"
      >
        {copied ? (
          <>
            <Icon icon={Check} size="sm" />
            {copiedLabel}
          </>
        ) : null}
      </span>
    </div>
  );
}
