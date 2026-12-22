import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export type EditorPageProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `PageHeader`: path, state, save status, main action ("Festschreiben ⌘↵") top right. */
  header: ReactNode;
  /** The form sections. */
  form: ReactNode;
  /** A `KeyboardBar` footer under the form. */
  footer?: ReactNode;
  /** The live `DocumentViewer`. */
  preview: ReactNode;
  /**
   * Where the document stands. `end`: form left, preview right (invoice, correction, subscription).
   * `start`: document left, form right (capture a receipt). What you type stands on the left. The
   * DOM order stays form → document (tab order); only the display turns.
   */
  side?: 'start' | 'end';
  /**
   * Shown instead of everything else below 768 px: the editor is not offered on a phone
   * ("Am Telefon nicht vorgesehen" with a link back to the list).
   */
  narrowNotice: ReactNode;
};

/**
 * Page type "editor with live preview": fill in on one side, see on the other what the customer
 * gets. Below 768 px the editor is not offered and the page shows `narrowNotice`.
 */
export function EditorPage({
  header,
  form,
  footer,
  preview,
  side = 'end',
  narrowNotice,
  className,
  ...rest
}: EditorPageProps) {
  return (
    <div {...rest} className={cn('min-w-0', className)}>
      <div className="flex min-w-0 flex-col gap-6 max-narrow:hidden">
        {header}
        <div className="flex flex-wrap items-start gap-x-10 gap-y-2">
          <div className="flex min-w-0 shrink grow basis-column-primary-min flex-col gap-2">
            {form}
            {footer ? <div className="pt-3">{footer}</div> : null}
          </div>
          <div
            className={cn(
              'sticky top-7 min-w-0 shrink grow basis-column-secondary-min self-start',
              side === 'start' && 'order-first',
            )}
          >
            {preview}
          </div>
        </div>
      </div>
      <div className="narrow:hidden">{narrowNotice}</div>
    </div>
  );
}
