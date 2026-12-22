import type { LucideProps } from 'lucide-react';
import type { ComponentType } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn.ts';

/** A Lucide icon component (`import { Lock } from 'lucide-react'`). */
export type IconComponent = ComponentType<LucideProps>;

// Sizes and stroke of the design system (32-symbole.md):
//   sm 14 px, stroke 2 – badge, meta line, table cell, error message
//   md 16 px, stroke 1.75 – button, field, navigation, toolbar
//   lg 20 px, stroke 1.75 – empty state, banner, collapsed sidebar
const iconVariants = cva('inline-block shrink-0 align-middle', {
  variants: {
    size: { sm: 'size-icon-sm', md: 'size-icon', lg: 'size-icon-lg' },
  },
  defaultVariants: { size: 'md' },
});

const STROKE = { sm: 2, md: 1.75, lg: 1.75 } as const;

export type IconProps = Omit<LucideProps, 'size' | 'strokeWidth' | 'absoluteStrokeWidth'> &
  VariantProps<typeof iconVariants> & {
    /** The Lucide icon to draw. */
    icon: IconComponent;
    /**
     * Accessible name. Without it the icon is decorative (`aria-hidden`). Give one only when the
     * icon alone carries a meaning, e.g. the lock in a table cell.
     */
    label?: string;
  };

export function Icon({ icon: Glyph, size = 'md', label, className, ...rest }: IconProps) {
  const resolved = size ?? 'md';
  const accessibility =
    label === undefined
      ? ({ 'aria-hidden': true } as const)
      : ({ role: 'img', 'aria-label': label } as const);
  return (
    <Glyph
      {...rest}
      {...accessibility}
      strokeWidth={STROKE[resolved]}
      className={cn(iconVariants({ size: resolved }), className)}
    />
  );
}
