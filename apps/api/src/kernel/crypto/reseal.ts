// Re-sealing after a key change (docs/security.md §5, docs/betrieb.md §8): every sealed
// secret of every workspace – locked ones too, they hold secrets as well – is opened with the
// version it was sealed with and sealed anew with the current one. Which secrets exist is told
// by the modules (`secrets` in the manifest); this function knows no table. Repeatable: a secret
// already on the current version is only opened, not written. A secret that cannot be opened is
// counted and left as it is; the run goes on.
//
// Record: one log line per workspace with counts (no values, no names). An audit entry would need
// a new kernel event in the contracts and a dispatcher run in the worker; the key change is an act
// of the operator on the instance, not of a member in a workspace, so the log is its place.
import { randomUUID } from 'node:crypto';
import { schema } from '@billjack/db';
import { asc } from 'drizzle-orm';
import { clockFor } from '../clock.ts';
import type { ResealCount, SecretHolder } from '../contract.ts';
import { runInWorkspace, type WorkspaceUnit } from '../ctx/unit-of-work.ts';
import type { KernelRuntime } from '../runtime.ts';

export interface ResealOptions {
  /** Count only: nothing is written. */
  readonly check: boolean;
}

export interface ResealSummary {
  readonly check: boolean;
  /** The version secrets are sealed with from now on. */
  readonly currentVersion: number;
  readonly workspaces: number;
  /** Per holder name, summed over all workspaces. */
  readonly holders: ReadonlyMap<string, ResealCount>;
  readonly total: ResealCount;
}

const add = (a: ResealCount, b: ResealCount): ResealCount => ({
  checked: a.checked + b.checked,
  resealed: a.resealed + b.resealed,
  unreadable: a.unreadable + b.unreadable,
});

const ZERO: ResealCount = { checked: 0, resealed: 0, unreadable: 0 };

export async function resealAll(
  runtime: KernelRuntime,
  holders: readonly SecretHolder[],
  options: ResealOptions,
): Promise<ResealSummary> {
  const workspaces = await runtime.db
    .select({ id: schema.workspaces.id, timezone: schema.workspaces.timezone })
    .from(schema.workspaces)
    .orderBy(asc(schema.workspaces.id));
  const requestId = `reseal:${randomUUID()}`;
  const byHolder = new Map<string, ResealCount>(holders.map((holder) => [holder.name, ZERO]));
  let total = ZERO;

  for (const workspace of workspaces) {
    const unit: WorkspaceUnit = {
      workspaceId: workspace.id,
      actor: { kind: 'job', name: 'kernel.reseal' },
      role: 'owner',
      requestId,
      clock: clockFor(workspace.timezone, runtime.now),
    };
    let inWorkspace = ZERO;
    for (const holder of holders) {
      const count = await holder.reseal({
        workspaceId: workspace.id,
        check: options.check,
        step: (fn) => runInWorkspace(runtime, unit, fn),
      });
      byHolder.set(holder.name, add(byHolder.get(holder.name) ?? ZERO, count));
      inWorkspace = add(inWorkspace, count);
    }
    total = add(total, inWorkspace);
    if (inWorkspace.checked > 0) {
      runtime.logger.info(options.check ? 'secrets checked' : 'secrets resealed', {
        workspaceId: workspace.id,
        keyVersion: runtime.keyring.currentVersion,
        checked: inWorkspace.checked,
        resealed: inWorkspace.resealed,
        unreadable: inWorkspace.unreadable,
      });
    }
  }

  return {
    check: options.check,
    currentVersion: runtime.keyring.currentVersion,
    workspaces: workspaces.length,
    holders: byHolder,
    total,
  };
}

/** The summary as lines for the terminal – counts and names of the kinds, never a value. */
export function formatResealSummary(summary: ResealSummary): string[] {
  const verb = summary.check ? 'veraltet' : 'neu versiegelt';
  const lines = [
    `${summary.check ? 'Prüfung' : 'Neu versiegeln'}: aktuelle Schlüsselversion ${String(summary.currentVersion)}, ${String(summary.workspaces)} Arbeitsbereich(e)`,
  ];
  for (const [name, count] of summary.holders) {
    lines.push(
      `  ${name}: ${String(count.checked)} geprüft, ${String(count.resealed)} ${verb}, ${String(count.unreadable)} nicht lesbar`,
    );
  }
  lines.push(
    `Gesamt: ${String(summary.total.checked)} geprüft, ${String(summary.total.resealed)} ${verb}, ${String(summary.total.unreadable)} nicht lesbar`,
  );
  return lines;
}
