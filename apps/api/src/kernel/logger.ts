// Structured logger (JSON lines) with masking (docs/security.md §5): no secrets, no IBANs,
// no e-mail addresses or mail contents, no request bodies. Masking happens here, centrally, so a
// careless call site cannot leak – fields with sensitive names are dropped, sensitive patterns in
// any string are replaced, and configured secret values never appear verbatim.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export type LogFields = Readonly<Record<string, unknown>>;

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /** A logger that adds `fields` to every record. */
  child(fields: LogFields): Logger;
}

export interface LoggerOptions {
  /** Receives one JSON line per record. Default: standard output. */
  readonly sink?: (line: string) => void;
  readonly level?: LogLevel;
  /** Exact values that must never be written, e.g. keys and passwords from the environment. */
  readonly secrets?: readonly string[];
  readonly now?: () => Date;
}

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export const REDACTED = '[REDACTED]';

// Field names whose values are never logged. Matched as substrings, case-insensitive.
const SENSITIVE_KEY =
  /pass|secret|token|auth|cookie|key|iban|bic|body|mail|content|text|cipher|plain|credential|session|signature/i;

// Patterns replaced in every logged string.
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const URL_CREDENTIALS = /\/\/[^/\s:@]+:[^/\s@]+@/g;

const MAX_DEPTH = 5;
const MAX_STRING = 2_000;
const MAX_ITEMS = 50;

export function createLogger(options: LoggerOptions = {}): Logger {
  const sink = options.sink ?? ((line: string) => process.stdout.write(`${line}\n`));
  const threshold = LEVELS[options.level ?? 'info'];
  const secrets = (options.secrets ?? []).filter((value) => value.length >= 6);
  const now = options.now ?? (() => new Date());

  const maskString = (value: string): string => {
    let masked = value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
    for (const secret of secrets) masked = masked.split(secret).join(REDACTED);
    return masked
      .replace(URL_CREDENTIALS, '//[REDACTED]@')
      .replace(BEARER, '$1 [REDACTED]')
      .replace(IBAN, '[IBAN]')
      .replace(EMAIL, '[EMAIL]');
  };

  const mask = (value: unknown, depth: number): unknown => {
    if (typeof value === 'string') return maskString(value);
    if (value === null || typeof value !== 'object') {
      return typeof value === 'bigint' ? value.toString() : value;
    }
    if (depth >= MAX_DEPTH) return '[…]';
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Error) return maskError(value, depth);
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return '[binary]';
    if (Array.isArray(value)) {
      return value.slice(0, MAX_ITEMS).map((item: unknown) => mask(item, depth + 1));
    }
    return maskObject(value, depth);
  };

  const maskObject = (value: object, depth: number): Record<string, unknown> => {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, MAX_ITEMS)) {
      result[key] = SENSITIVE_KEY.test(key) ? REDACTED : mask(item, depth + 1);
    }
    return result;
  };

  const maskError = (error: Error, depth: number): Record<string, unknown> => {
    return {
      name: error.name,
      message: maskString(error.message),
      ...('code' in error && typeof error.code === 'string' ? { code: error.code } : {}),
      ...(error.stack ? { stack: maskString(error.stack) } : {}),
      ...(error.cause !== undefined ? { cause: mask(error.cause, depth + 1) } : {}),
    };
  };

  const build = (base: LogFields): Logger => {
    const write = (level: LogLevel, message: string, fields: LogFields = {}): void => {
      if (LEVELS[level] < threshold) return;
      const record = {
        level,
        time: now().toISOString(),
        msg: maskString(message),
        ...maskObject({ ...base, ...fields }, 0),
      };
      sink(JSON.stringify(record));
    };
    return {
      debug: (message, fields) => write('debug', message, fields),
      info: (message, fields) => write('info', message, fields),
      warn: (message, fields) => write('warn', message, fields),
      error: (message, fields) => write('error', message, fields),
      child: (fields) => build({ ...base, ...fields }),
    };
  };

  return build({});
}

/** A logger that writes nothing – for tests that do not look at logs. */
export const silentLogger: Logger = createLogger({ sink: () => undefined });
