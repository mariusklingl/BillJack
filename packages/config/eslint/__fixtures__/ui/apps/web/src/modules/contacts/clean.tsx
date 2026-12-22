import { cn } from '../../ui/index.ts';

export function Clean({ active }: { active: boolean }) {
  return (
    <div
      className={cn('p-4 gap-2.5 bg-surface-raised text-muted', active && 'hover:bg-surface-hover')}
      style={{ '--share': '40%' }}
    >
      <span className="text-title text-default data-[state=open]:bg-accent [&>svg]:size-icon h-control w-sidebar" />
    </div>
  );
}
