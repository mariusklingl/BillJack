import { Link, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useCan } from '../../../api/index.ts';
import { cn, PageHeader, SettingsPage } from '../../../ui/index.ts';
import { settingsSections } from '../sections.ts';
import { settingsText } from '../settings.messages.ts';

/**
 * The page type "settings" with the sub-navigation of `sections.ts`. Entries the role may not
 * open are left out (hiding is convenience; the API decides).
 */
export function SettingsFrame({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const can = { read: useCan('read'), write: useCan('write'), manage: useCan('manage') };
  const visible = settingsSections
    .filter((section) => section.permission === undefined || can[section.permission])
    .toSorted((a, b) => a.order - b.order);
  return (
    <SettingsPage
      header={
        <PageHeader title={title} subtitle={<span className="text-body text-muted">{lead}</span>} />
      }
      nav={
        <nav aria-label={settingsText('navLabel')}>
          <ul className="text-body m-0 flex list-none flex-col gap-1 p-0">
            {visible.map((section) => {
              const current = path === section.href;
              return (
                <li key={section.id}>
                  <Link
                    to={section.href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'block rounded-control px-3 py-1.5',
                      current ? 'bg-surface-selected font-semibold text-default' : 'text-muted',
                    )}
                  >
                    {settingsText(section.label)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      }
      sections={<div className="flex flex-col gap-6">{children}</div>}
    />
  );
}
