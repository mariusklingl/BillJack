// Where a mail connection may go (SSRF protection, docs/security.md §6): the host is
// resolved once (`kernel/net`), every address it resolves to must be public, and the connection
// is then made to exactly that address – a second lookup (DNS rebinding) never happens. The host
// name stays the name the certificate is checked against. On top of the shared check, mail allows
// only the configured ports and encryption towards public servers.
import type { MailSecurity } from '@billjack/contracts';
import {
  isInternalAddress,
  NetTargetError,
  resolveHost,
  systemLookup,
  type Lookup,
} from '../net/address.ts';
import { MailTransportError } from './failure.ts';
import type { MailPolicy } from './policy.ts';

export { isInternalAddress, systemLookup, type Lookup };

export interface ResolvedTarget {
  /** The address to connect to – never resolved again. */
  readonly address: string;
  readonly port: number;
  readonly security: MailSecurity;
  /** The host name for SNI and the certificate check; `undefined` for an IP literal. */
  readonly servername: string | undefined;
}

export interface ServerAddress {
  readonly host: string;
  readonly port: number;
  readonly security: MailSecurity;
}

/**
 * Resolves a server and checks it against the policy; throws `MailTransportError` with
 * `host_not_found`, `host_not_allowed`, `port_not_allowed` or `insecure_connection`.
 */
export async function resolveTarget(
  server: ServerAddress,
  policy: MailPolicy,
  lookup: Lookup = systemLookup,
): Promise<ResolvedTarget> {
  let resolved;
  try {
    resolved = await resolveHost(
      server.host,
      { allowPrivateHosts: policy.allowPrivateHosts },
      lookup,
    );
  } catch (error) {
    if (error instanceof NetTargetError) {
      throw new MailTransportError(error.kind, null, error.kind === 'host_not_allowed');
    }
    throw error;
  }
  // A mail catcher on a private address (development, tests) may use any port and plain text.
  if (!resolved.internal && !policy.allowedPorts.includes(server.port)) {
    throw new MailTransportError('port_not_allowed', null, true);
  }
  if (server.security === 'none' && !resolved.internal) {
    throw new MailTransportError('insecure_connection', null, true);
  }
  return {
    address: resolved.address,
    port: server.port,
    security: server.security,
    servername: resolved.servername,
  };
}
