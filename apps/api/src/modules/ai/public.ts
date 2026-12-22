// What other modules may use from the AI module. The allocation asks here whether a
// capability may be used before it offers AI help; running the categorizer and the match helper
// for bank lines follows with that integration.
import type { AiCapability } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { gateOf } from './gate.ts';

export { queueInboxReading, receiptReadingInUse, type InboxReadingOutcome } from './extraction.ts';

/**
 * True when the capability is switched on, a key is stored, the transfer was agreed to and the
 * monthly limit is not reached. Read-only.
 */
export async function isCapabilityAvailable(ctx: Ctx, capability: AiCapability): Promise<boolean> {
  return (await gateOf(ctx, capability)).open;
}
