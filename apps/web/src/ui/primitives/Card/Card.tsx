import { cva } from 'class-variance-authority';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

const cardVariants = cva('flex min-w-0 flex-col text-body text-default', {
  variants: {
    variant: {
      panel: 'rounded-panel border-hairline border-line bg-surface-raised',
      // No box: the heading stands over a total-line.
      section: '',
    },
  },
  defaultVariants: { variant: 'panel' },
});

export type CardProps = Omit<ComponentProps<'section'>, 'title'> & {
  /** `panel`: framed work area. `section`: a block of an overview, heading over a line, no box. */
  variant?: 'panel' | 'section';
  /** `sm` (16 padding) for narrow columns. */
  size?: 'md' | 'sm';
  /** A noun or a name: "Offene Arbeit", "Bäckerei Sonnenkorn". */
  title: string;
  /** Heading level: `2` (default) or `3` inside another section. */
  headingLevel?: 2 | 3;
  /** Right in the head: an amount, a counter, a meta text. */
  meta?: ReactNode;
  /** Actions at the bottom. */
  footer?: ReactNode;
  children?: ReactNode;
};

/** A framed area with a heading. One or more `Card.Section`. No card inside a card. */
export function Card({
  variant = 'panel',
  size = 'md',
  title,
  headingLevel = 2,
  meta,
  footer,
  className,
  children,
  ...rest
}: CardProps) {
  const id = useId();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  const panel = variant === 'panel';
  const sm = size === 'sm';
  return (
    <section {...rest} aria-labelledby={id} className={cn(cardVariants({ variant }), className)}>
      <div
        className={cn(
          'flex items-baseline justify-between gap-3',
          panel ? (sm ? 'p-4' : 'px-6 py-5') : 'border-b-hairline border-line-total pb-2.5',
          panel && children && 'pb-0',
        )}
      >
        <Heading id={id} className={cn('m-0', sm ? 'text-strong' : 'text-section')}>
          {title}
        </Heading>
        {meta ? <span className="text-meta flex-none text-muted">{meta}</span> : null}
      </div>
      {children}
      {footer ? (
        <div
          className={cn(
            'flex items-center justify-end gap-2',
            panel ? (sm ? 'px-4 pb-4' : 'px-6 pb-5') : 'pt-3',
          )}
        >
          {footer}
        </div>
      ) : null}
    </section>
  );
}

export type CardSectionProps = ComponentProps<'div'> & {
  /** Caps label: "Verwendungszweck". */
  label?: string;
};

/** A part of a card; parts are separated by hairlines, the last has none. */
function CardSection({ label, className, children, ...rest }: CardSectionProps) {
  return (
    <div
      {...rest}
      className={cn(
        'flex flex-col gap-3 px-6 py-5 not-last:border-b-hairline not-last:border-line',
        className,
      )}
    >
      {label ? <p className="text-caps m-0 text-hint">{label}</p> : null}
      {children}
    </div>
  );
}

Card.Section = CardSection;
