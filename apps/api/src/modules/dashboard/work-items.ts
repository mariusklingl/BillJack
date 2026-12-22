// The worklist "Zu erledigen" (PLT-05): collects what the modules announce in their manifests
// (`workItems`, one `defineWorkItems(…)` each), keeps what the person may see, sorts by urgency
// and survives a source that fails. The dashboard knows no module by name.
import {
  WORK_ITEM_SOURCE_FAILED,
  workItemSchema,
  type WorkItem,
  type WorkItemSeverity,
} from '@billjack/contracts';
import type { Ctx, WorkItemSource } from '../../kernel/index.ts';

const RANK: Record<WorkItemSeverity, number> = { urgent: 0, warning: 1, info: 2 };

/** Most urgent first, then the earliest due date (none last), then the key – stable and total. */
export function compareWorkItems(a: WorkItem, b: WorkItem): number {
  if (a.severity !== b.severity) return RANK[a.severity] - RANK[b.severity];
  const dueA = a.dueDate ?? '9999-12-31';
  const dueB = b.dueDate ?? '9999-12-31';
  if (dueA !== dueB) return dueA < dueB ? -1 : 1;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** The placeholder for a source that could not be read; the other entries stay. */
function failedItem(source: WorkItemSource): WorkItem {
  return {
    key: `dashboard.source_failed:${source.key}`,
    kind: WORK_ITEM_SOURCE_FAILED,
    severity: 'warning',
    title: `Einträge aus „${source.label}“ konnten nicht geladen werden`,
    detail: 'Lade die Seite neu. Besteht das Problem weiter, schau in das Protokoll des Servers.',
    href: '/work',
  };
}

export interface CollectOptions {
  /** Called for every source that failed – with the key only, never with the data of the error. */
  readonly onFailure?: (sourceKey: string, errorName: string) => void;
}

/**
 * Loads the sources one after the other (they share the connection of the request). Each runs
 * in its own savepoint, so a failed query does not poison the following ones; whatever a source
 * returns is checked against the contract (a malformed entry fails the source, not the page).
 */
export async function collectWorkItems(
  ctx: Ctx,
  sources: readonly WorkItemSource[],
  options: CollectOptions = {},
): Promise<WorkItem[]> {
  const items: WorkItem[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    if (!ctx.can(source.permission)) continue;
    let loaded: WorkItem[];
    try {
      const raw = await ctx.db.transaction(() => source.load(ctx));
      loaded = raw.map((item) => workItemSchema.parse(item));
    } catch (error) {
      options.onFailure?.(source.key, error instanceof Error ? error.name : 'Error');
      items.push(failedItem(source));
      continue;
    }
    for (const item of loaded) {
      // A key used twice would make the client mix up entries: the first one wins.
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      items.push(item);
    }
  }
  return items.toSorted(compareWorkItems);
}
