// Failures of a mail connection as the rest of BillJack sees them: a kind (the interface turns it
// into a German sentence), the server's answer cleaned of credentials, and whether trying again
// can help. Nothing here ever carries a password (docs/security.md §5).
import type { MailFailure, MailFailureKind } from '@billjack/contracts';

export class MailTransportError extends Error {
  readonly kind: MailFailureKind;
  /** Cleaned server answer (≤ 300 characters) or `null`. */
  readonly detail: string | null;
  /** True when another attempt cannot change the outcome (wrong password, refused recipient). */
  readonly permanent: boolean;

  constructor(kind: MailFailureKind, detail: string | null, permanent: boolean) {
    super(`Mail connection failed: ${kind}`);
    this.name = 'MailTransportError';
    this.kind = kind;
    this.detail = detail;
    this.permanent = permanent;
  }

  toFailure(): MailFailure {
    return { kind: this.kind, detail: this.detail };
  }
}

const MAX_DETAIL = 300;
const MASK = '***';

/** Everything that would reveal a credential: the value and how SMTP/IMAP encode it. */
function secretForms(secrets: readonly string[]): string[] {
  const forms = new Set<string>();
  const present = secrets.filter((secret) => secret.length >= 3);
  for (const secret of present) {
    forms.add(secret);
    forms.add(Buffer.from(secret, 'utf8').toString('base64'));
    forms.add(Buffer.from(secret, 'utf8').toString('base64').replace(/=+$/, ''));
  }
  // AUTH PLAIN sends "\0user\0password" in Base64.
  if (present.length >= 2) {
    const [user, pass] = present;
    forms.add(Buffer.from(`\0${user ?? ''}\0${pass ?? ''}`, 'utf8').toString('base64'));
  }
  return [...forms].toSorted((a, b) => b.length - a.length);
}

/**
 * A server answer as it may be stored and shown: every credential (also Base64-encoded) masked,
 * control characters and line breaks turned into spaces, at most 300 characters.
 */
export function cleanDetail(text: unknown, secrets: readonly string[]): string | null {
  if (typeof text !== 'string') return null;
  let clean = text;
  for (const form of secretForms(secrets)) clean = clean.split(form).join(MASK);
  clean = clean
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean === '') return null;
  return clean.length > MAX_DETAIL ? `${clean.slice(0, MAX_DETAIL - 1)}…` : clean;
}

const field = (error: unknown, name: string): unknown =>
  typeof error === 'object' && error !== null && name in error
    ? (error as Record<string, unknown>)[name]
    : undefined;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A nodemailer error as a `MailTransportError`. */
export function smtpFailure(error: unknown, secrets: readonly string[]): MailTransportError {
  if (error instanceof MailTransportError) return error;
  const code = text(field(error, 'code'));
  const responseCode = Number(field(error, 'responseCode'));
  const message = error instanceof Error ? error.message : '';
  const detail = cleanDetail(field(error, 'response'), secrets);
  const permanentReply = responseCode >= 500 && responseCode < 600;

  if (code === 'EAUTH' || [530, 534, 535].includes(responseCode)) {
    return new MailTransportError('auth_failed', detail, true);
  }
  if (/STARTTLS/i.test(message) || code === 'ENOTLS') {
    return new MailTransportError('insecure_connection', detail, true);
  }
  if (code === 'ETLS' || /certificate|SSL|TLS/i.test(message)) {
    return new MailTransportError('tls_failed', detail, true);
  }
  if (code === 'EENVELOPE') {
    return new MailTransportError('recipient_rejected', detail, permanentReply);
  }
  if (code === 'EMESSAGE' || (code === 'EPROTOCOL' && responseCode >= 400)) {
    return new MailTransportError('message_rejected', detail, permanentReply);
  }
  if (code === 'ETIMEDOUT' || /timeout/i.test(message)) {
    return new MailTransportError('timeout', detail, false);
  }
  if (code === 'EDNS') return new MailTransportError('host_not_found', detail, false);
  if (['ECONNECTION', 'ESOCKET', 'ECONNREFUSED', 'ECONNRESET'].includes(code)) {
    return new MailTransportError('connection_failed', detail, false);
  }
  if (responseCode >= 400) {
    return new MailTransportError('message_rejected', detail, permanentReply);
  }
  return new MailTransportError('unknown', detail, false);
}

/** An imapflow error as a `MailTransportError`. */
export function imapFailure(error: unknown, secrets: readonly string[]): MailTransportError {
  if (error instanceof MailTransportError) return error;
  const code = text(field(error, 'code'));
  const serverCode = text(field(error, 'serverResponseCode'));
  const message = error instanceof Error ? error.message : '';
  const detail = cleanDetail(field(error, 'responseText'), secrets);

  if (field(error, 'authenticationFailed') === true || serverCode === 'AUTHENTICATIONFAILED') {
    return new MailTransportError('auth_failed', detail, true);
  }
  if (field(error, 'tlsFailed') === true || /STARTTLS/i.test(message)) {
    return new MailTransportError('insecure_connection', detail, true);
  }
  if (
    /certificate|SSL|TLS/i.test(message) ||
    code.startsWith('ERR_TLS') ||
    code.startsWith('CERT_')
  ) {
    return new MailTransportError('tls_failed', detail, true);
  }
  if (['NONEXISTENT', 'TRYCREATE', 'NOPERM', 'CANNOT'].includes(serverCode)) {
    return new MailTransportError('folder_failed', detail, true);
  }
  if (/timeout/i.test(code) || /timeout|timed out/i.test(message)) {
    return new MailTransportError('timeout', detail, false);
  }
  if (
    ['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'NoConnection', 'ClosedAfterConnectTLS'].includes(code)
  ) {
    return new MailTransportError('connection_failed', detail, false);
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return new MailTransportError('host_not_found', detail, false);
  }
  if (field(error, 'responseStatus') === 'NO' || field(error, 'responseStatus') === 'BAD') {
    return new MailTransportError('folder_failed', detail, true);
  }
  return new MailTransportError('unknown', detail, false);
}
