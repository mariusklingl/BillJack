// Whether a capability may reach the provider now: switched on, a key stored, the agreement given
// for the current address. Checked before anything is read or sent; the monthly limit is checked
// again under the lock right before the call (`calls.ts`).
import type { AiCapability } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { usageOf } from './calls.ts';
import { capabilityDisabled, consentRequired, keyMissing, limitReached } from './errors.ts';
import * as repo from './repo.ts';
import { hasConsent } from './settings.ts';

export type GateBlocker = 'disabled' | 'key_missing' | 'consent_missing' | 'limit_reached';

export type Gate =
  | { readonly open: true; readonly row: repo.SettingsRow }
  | {
      readonly open: false;
      readonly blocker: GateBlocker;
      readonly limit: number;
      readonly used: number;
    };

/** Read-only: the state of a capability for this workspace. */
export async function gateOf(ctx: Ctx, capability: AiCapability): Promise<Gate> {
  const row = await repo.findSettings(ctx);
  const closed = (blocker: GateBlocker, used = 0): Gate => ({
    open: false,
    blocker,
    limit: row?.monthlyCallLimit ?? 0,
    used,
  });
  if (!row || !row.enabledCapabilities.includes(capability)) return closed('disabled');
  if (row.apiKeyEnc === null) return closed('key_missing');
  if (!hasConsent(row)) return closed('consent_missing');
  const { used, reached } = await usageOf(ctx, row);
  if (reached) return closed('limit_reached', used);
  return { open: true, row };
}

/** The settings, or the error that explains why the capability cannot be used now. */
export async function requireOpen(ctx: Ctx, capability: AiCapability): Promise<repo.SettingsRow> {
  const gate = await gateOf(ctx, capability);
  if (gate.open) return gate.row;
  switch (gate.blocker) {
    case 'disabled':
      throw capabilityDisabled(capability);
    case 'key_missing':
      throw keyMissing();
    case 'consent_missing':
      throw consentRequired();
    case 'limit_reached':
      throw limitReached(gate.limit, gate.used);
  }
}
