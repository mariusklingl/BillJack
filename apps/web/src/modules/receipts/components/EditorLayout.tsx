// The layout of the receipt editor (SCR-31): the file left, the form right – and one below the
// other on a narrow screen, the file above the form and foldable.
// UI-CANDIDATE: `EditorPage` (side="start") hides itself below 768 px and shows a notice instead;
// a receipt is captured on the phone, so this layout stacks instead. Same arrangement otherwise.
import type { ReactNode } from 'react';
import { cn } from '../../../ui/index.ts';

type Props = {
  header: ReactNode;
  /** The form sections. */
  form: ReactNode;
  /** The key bar under the form. */
  footer?: ReactNode;
  /** The file; `null` while folded away. */
  file: ReactNode;
};

export function EditorLayout({ header, form, footer, file }: Props) {
  return (
    <div className="flex min-w-0 flex-col gap-6 max-narrow:gap-4">
      {header}
      <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
        {/* DOM order: form, then file (the tab order); the file is shown first, on the left. */}
        <div className="flex min-w-0 shrink grow basis-column-primary-min flex-col gap-2">
          {form}
          {footer ? <div className="pt-3 max-narrow:hidden">{footer}</div> : null}
        </div>
        {file ? (
          <div
            className={cn(
              'top-7 order-first min-w-0 shrink grow basis-column-secondary-min self-start narrow:sticky',
            )}
          >
            {file}
          </div>
        ) : null}
      </div>
    </div>
  );
}
