// Where an outgoing connection may go (SSRF protection, docs/security.md §6), shared by every
// kernel part that connects to a server a workspace names (mail, AI provider): the host is
// resolved once, every address it resolves to must be public, and the caller then connects to
// exactly that address – a second lookup (DNS rebinding) never happens. The host name stays the
// name the certificate is checked against.
import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// Addresses no workspace may reach: private, loopback, link-local (cloud metadata), reserved.
// Two lists: Node matches IPv4 addresses against IPv4-mapped IPv6 rules, so one list holding
// `::ffff:0:0/96` would block every IPv4 address.
const INTERNAL_V4 = new BlockList();
const INTERNAL_V6 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  INTERNAL_V4.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  // Unspecified, loopback and the deprecated IPv4-compatible form (`::127.0.0.1`), which can
  // carry an internal IPv4 address like the mapped form below.
  ['::', 96],
  // IPv4-mapped, NAT64, 6to4 and Teredo can carry an internal IPv4 address.
  ['::ffff:0:0', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  INTERNAL_V6.addSubnet(network, prefix, 'ipv6');
}

/** True for every address that is not a public unicast address. */
export function isInternalAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  return family === 4 ? INTERNAL_V4.check(address, 'ipv4') : INTERNAL_V6.check(address, 'ipv6');
}

/**
 * Ports a workspace may name on a public host for HTTPS (webhooks, AI provider): 443 and the
 * unprivileged range. The well-known ports of other services (SSH, mail, databases below 1024)
 * are not a web endpoint; refusing them keeps BillJack from being used to knock on them.
 */
export function isAllowedPublicPort(port: number): boolean {
  return port === 443 || (port >= 1024 && port <= 65535);
}

/** The port an `https:`/`http:` URL connects to. */
export function portOfUrl(url: URL): number {
  if (url.port !== '') return Number(url.port);
  return url.protocol === 'http:' ? 80 : 443;
}

/** Why a host cannot be reached. Carries no host name and no address. */
export type NetTargetFailure = 'host_not_found' | 'host_not_allowed' | 'timeout';

export class NetTargetError extends Error {
  readonly kind: NetTargetFailure;

  constructor(kind: NetTargetFailure) {
    super(`Target refused: ${kind}`);
    this.name = 'NetTargetError';
    this.kind = kind;
  }
}

export type Lookup = (host: string) => Promise<readonly string[]>;

const LOOKUP_TIMEOUT_MS = 5_000;

/** The system resolver (also `/etc/hosts`), every address, with a time limit. */
export const systemLookup: Lookup = async (host) => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new NetTargetError('timeout'));
    }, LOOKUP_TIMEOUT_MS);
  });
  try {
    const answers = await Promise.race([dnsLookup(host, { all: true, verbatim: true }), timeout]);
    return answers.map((answer) => answer.address);
  } finally {
    clearTimeout(timer);
  }
};

export interface ResolvedHost {
  /** The address to connect to – never resolved again. */
  readonly address: string;
  readonly family: 4 | 6;
  /** The host resolves to an internal address (allowed only with `allowPrivateHosts`). */
  readonly internal: boolean;
  /** The host name for SNI and the certificate check; `undefined` for an IP literal. */
  readonly servername: string | undefined;
}

/**
 * Resolves a host once and checks every answer. Throws `NetTargetError` with `host_not_found`,
 * `host_not_allowed` (one internal answer is enough: the resolver could hand out any of them)
 * or `timeout`. `host` may be an IP literal, IPv6 in brackets, too.
 */
export async function resolveHost(
  rawHost: string,
  options: { readonly allowPrivateHosts: boolean },
  lookup: Lookup = systemLookup,
): Promise<ResolvedHost> {
  const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
  let addresses: readonly string[];
  if (isIP(host) !== 0) {
    addresses = [host];
  } else {
    try {
      addresses = await lookup(host);
    } catch (error) {
      if (error instanceof NetTargetError) throw error;
      throw new NetTargetError('host_not_found');
    }
  }
  const [address] = addresses;
  if (address === undefined) throw new NetTargetError('host_not_found');
  const family = isIP(address);
  if (family === 0) throw new NetTargetError('host_not_found');

  const internal = addresses.some(isInternalAddress);
  if (internal && !options.allowPrivateHosts) throw new NetTargetError('host_not_allowed');
  return {
    address,
    family: family === 4 ? 4 : 6,
    internal,
    servername: isIP(host) === 0 ? host : undefined,
  };
}
