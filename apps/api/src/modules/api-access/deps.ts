// What the api-access module gets from outside: how webhook targets are resolved and checked, and
// how a delivery is sent. Exchangeable, so tests reach a receiver on a private address and resolve
// invented host names without DNS. The default is built on first use from the environment.
import { systemLookup, type Lookup } from '../../kernel/index.ts';
import {
  DEFAULT_SEND_OPTIONS,
  sendDelivery,
  webhookPolicyFromEnv,
  type OutgoingDelivery,
  type ResolvedWebhookTarget,
  type SendOptions,
  type SendOutcome,
  type WebhookPolicy,
} from './outbound.ts';

export interface ApiAccessDeps {
  readonly policy: WebhookPolicy;
  readonly lookup: Lookup;
  readonly send: (
    target: ResolvedWebhookTarget,
    delivery: OutgoingDelivery,
  ) => Promise<SendOutcome>;
}

export function createDeps(
  policy: WebhookPolicy,
  lookup: Lookup = systemLookup,
  options: SendOptions = DEFAULT_SEND_OPTIONS,
): ApiAccessDeps {
  return { policy, lookup, send: (target, delivery) => sendDelivery(target, delivery, options) };
}

let fromEnv: ApiAccessDeps | undefined;

export const defaultDeps: ApiAccessDeps = {
  get policy() {
    fromEnv ??= createDeps(webhookPolicyFromEnv(process.env));
    return fromEnv.policy;
  },
  get lookup() {
    fromEnv ??= createDeps(webhookPolicyFromEnv(process.env));
    return fromEnv.lookup;
  },
  get send() {
    fromEnv ??= createDeps(webhookPolicyFromEnv(process.env));
    return fromEnv.send;
  },
};
