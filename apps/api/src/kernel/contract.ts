// The contract between the kernel and everything built on it.
//
// Written before the kernel ("contract first"): the kernel implements these types, every
// module programs against them. Changing this file changes the contract for every module, so
// it needs a deliberate, reviewed change.
import type {
  EventDefinition,
  EventEnvelope,
  EventPayload,
  FileRef,
  Permission,
  TokenScope,
  WorkItem,
  WorkspaceRole,
} from '@billjack/contracts';
import type { Tx } from '@billjack/db';
import type { AnyPgTable } from 'drizzle-orm/pg-core';
import type { Hono } from 'hono';
import type { z } from 'zod';

// ── Who acts ──────────────────────────────────────────────────────────────────────────

/** A person in the interface, an API token (from extension stage 2) or a background job. */
export type Actor =
  | { readonly kind: 'user'; readonly userId: string; readonly sessionId: string }
  | {
      readonly kind: 'api_token';
      readonly userId: string;
      readonly tokenId: string;
      readonly scopes: readonly TokenScope[];
    }
  | { readonly kind: 'job'; readonly name: string };

export interface Clock {
  /** The current instant. Injected, so tests control time. */
  now(): Date;
  /** Today's business date (`YYYY-MM-DD`) in the time zone of the workspace. */
  today(): string;
}

/** What the audit log records about an event (R-GOBD-02). Never contains secrets. */
export interface AuditMeta {
  /** The record the event is about – the anchor for "history of this document". */
  readonly entity: { readonly type: string; readonly id: string };
  /** One German sentence, e.g. `Rechnung RE-2046 festgeschrieben`. */
  readonly summary: string;
  /** Changed fields; omit for creations and status changes that the summary explains. */
  readonly diff?: Readonly<Record<string, { readonly from: unknown; readonly to: unknown }>>;
}

// ── Ctx: the only way a service reaches the database ──────────────────────────────────

/**
 * Context of one unit of work inside ONE workspace: a request, an event handler run or a
 * job run. The kernel opens a transaction, binds it to the workspace
 * (`SET LOCAL app.workspace_id`, row-level security) and commits when the unit succeeds;
 * any thrown error rolls everything back, including emitted events and enqueued jobs.
 *
 * Rules for services:
 * - Every service function takes `ctx` as its first parameter and uses `ctx.db` only.
 * - Business logic lives in services, never in route handlers: the same service is called
 *   by HTTP routes, jobs and later by MCP tools.
 * - No slow or external work inside the unit (mail, PDF rendering, HTTP calls): enqueue a job.
 * - Repositories still filter by `ctx.workspaceId`; row-level security is the second line.
 */
export interface Ctx {
  readonly requestId: string;
  readonly workspaceId: string;
  readonly actor: Actor;
  /** Role of the acting user in this workspace; `owner` for jobs. */
  readonly role: WorkspaceRole;
  readonly db: Tx;
  readonly clock: Clock;

  /** True when the role (and, for tokens, the scopes) allows the permission. */
  can(permission: Permission): boolean;

  /**
   * Records that something happened. Written to the outbox in this transaction and
   * delivered to handlers after commit, at least once. Every state change of a module
   * emits exactly one event – this is also what fills the audit log.
   */
  emit<Definition extends EventDefinition>(
    event: Definition,
    payload: EventPayload<Definition>,
    audit: AuditMeta,
  ): Promise<void>;

  /** Schedules a job in this transaction: no commit, no job. */
  enqueue<Data>(job: JobDefinition<Data>, data: Data, options?: EnqueueOptions): Promise<void>;
}

/** Context of a signed-in user outside a workspace (session routes, instance administration). */
export interface SessionCtx {
  readonly requestId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly isInstanceAdmin: boolean;
  readonly clock: Pick<Clock, 'now'>;
}

/** Context of a job that is not bound to a workspace (cleanup, retention). No tenant data. */
export interface SystemCtx {
  readonly requestId: string;
  readonly clock: Pick<Clock, 'now'>;
}

// ── Session (port between the request pipeline and the auth implementation) ───────────

/** What the request pipeline needs to know about a session. Implemented by kernel/auth. */
export interface ResolvedSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly isInstanceAdmin: boolean;
  /** False until the second factor was verified: such a session may only finish sign-in. */
  readonly twoFactorVerified: boolean;
  /** The workspace stored in the session (docs/security.md §4). */
  readonly activeWorkspaceId: string | undefined;
  /** When password and second factor were last checked – for `reauth` routes. */
  readonly authenticatedAt: Date;
}

export interface SessionResolver {
  /** Null when there is no valid session. Must not throw for bad or expired cookies. */
  resolve(request: Request): Promise<ResolvedSession | null>;
}

// ── Routes ────────────────────────────────────────────────────────────────────────────

/**
 * Who may call a route. Default is "forbidden": a route without a declaration is not
 * mounted and fails the start-up check (docs/security.md §4).
 */
export type RouteAccess =
  /** No session. Only for the explicit allow list (health, sign-in, invitation preview). */
  | { readonly kind: 'public' }
  /** A valid session; no workspace needed. */
  | { readonly kind: 'session' }
  /** Instance administration (`users.is_instance_admin`). */
  | { readonly kind: 'instance'; readonly reauth?: boolean }
  | {
      readonly kind: 'workspace';
      readonly permission: Permission;
      /** Needs a fresh password/second-factor check (docs/security.md §3). */
      readonly reauth?: boolean;
      /**
       * Scope an API token needs to call this route. Omitted = not reachable by tokens,
       * which is the rule for everything sensitive. A token call needs this scope on
       * the token AND `permission` in the role of the token's user.
       */
      readonly token?: TokenScope;
      /**
       * The answer holds a secret that is shown exactly once (a new API token, a webhook secret,
       * an invitation link). With an `Idempotency-Key` such an answer is never stored: a
       * repetition is refused with 409 instead of handing the secret out a second time.
       */
      readonly secretResponse?: boolean;
    }
  /**
   * Only with an API token: no session, no unit of work – the handler gets
   * `c.get('token')` and calls token routes itself (`forwardAsToken`), each in its own unit of
   * work with the full checks. For the MCP endpoint.
   */
  | { readonly kind: 'token'; readonly scope: TokenScope };

/** Who an API token is, after the kernel checked it (hash, expiry, revocation, membership). */
export interface TokenPrincipal {
  readonly tokenId: string;
  readonly userId: string;
  readonly workspaceId: string;
  readonly scopes: readonly TokenScope[];
  /** Role of the token's user in the workspace, read on every request. */
  readonly role: WorkspaceRole;
  readonly timezone: string;
}

/** Variables the kernel middleware provides to handlers (`c.get('ctx')`). */
export interface AppEnv {
  Variables: {
    requestId: string;
    /** Present on routes with `kind: 'workspace'`. */
    ctx: Ctx;
    /** Present on routes with `kind: 'session'` or `'instance'`. */
    session: SessionCtx;
    /** Present on routes with `kind: 'token'`. */
    token: TokenPrincipal;
  };
}

// ── Events and jobs ───────────────────────────────────────────────────────────────────

/**
 * A handler runs in its own `Ctx` of the event's workspace (actor: job `event:<name>`).
 * The kernel records the delivery in the same transaction, so a handler that ran once
 * is never run again for the same event – handlers need no deduplication of their own.
 */
export interface EventHandler<Definition extends EventDefinition = EventDefinition> {
  /** Stable and unique: `<module>.<purpose>`, e.g. `allocation.suggest_on_import`. */
  readonly name: string;
  readonly event: Definition;
  handle(ctx: Ctx, event: EventEnvelope<Definition>): Promise<void>;
}

export interface EnqueueOptions {
  /** Do not start before this instant. */
  readonly startAfter?: Date;
  /** At most one pending job with this key. */
  readonly singletonKey?: string;
}

interface JobBase<Data> {
  /** Stable and unique: `<module>.<job>`. */
  readonly name: string;
  /** The data is validated when enqueued and again before the handler runs. */
  readonly schema: z.ZodType<Data>;
  /** Cron expression in the time zone Europe/Berlin. */
  readonly cron?: string;
  readonly retryLimit?: number;
}

/** Runs inside a workspace. With `cron`, it runs once for every active workspace. */
export interface WorkspaceJob<Data> extends JobBase<Data> {
  readonly scope: 'workspace';
  handle(ctx: Ctx, data: Data): Promise<void>;
}

/** Runs outside of workspaces (cleanup, retention). */
export interface SystemJob<Data> extends JobBase<Data> {
  readonly scope: 'system';
  handle(ctx: SystemCtx, data: Data): Promise<void>;
}

/**
 * What a `workspace_steps` job gets instead of one `Ctx`: no transaction is open while the handler
 * runs; it opens short units of work itself, one per step. Between two steps it may wait for the
 * network (IMAP, HTTP) without holding a database connection or a lock.
 */
export interface WorkspaceSteps {
  readonly workspaceId: string;
  readonly requestId: string;
  readonly clock: Clock;
  /**
   * Runs `fn` in its own unit of work of this workspace (actor: the job, role `owner`). Commits
   * when `fn` resolves; a thrown error rolls back this step only. Never nest steps, and never
   * keep the `Ctx` beyond `fn`.
   */
  step<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T>;
}

/**
 * Like a workspace job, but in steps: for work that talks to the network and
 * must not hold a transaction meanwhile ("no external work inside the unit", see `Ctx`). Each step
 * is atomic; the job as a whole is not – it must be written so that a retry after a failed step
 * repeats nothing twice. With `cron`, it runs once for every active workspace.
 */
export interface WorkspaceStepsJob<Data> extends JobBase<Data> {
  readonly scope: 'workspace_steps';
  handle(steps: WorkspaceSteps, data: Data): Promise<void>;
}

export type JobDefinition<Data = unknown> =
  WorkspaceJob<Data> | WorkspaceStepsJob<Data> | SystemJob<Data>;

// ── Worklist ("Zu erledigen") ─────────────────────────────────────────────────────────

/**
 * What a module contributes to the worklist (PLT-05). The dashboard module
 * collects the sources of all mounted modules, so a module needs no import from another one.
 */
export interface WorkItemSource {
  /** Stable and unique: `<module>.<purpose>`, e.g. `invoices.overdue`. */
  readonly key: string;
  /** German name of the source – shown when it could not be read ("… konnte nicht geladen werden"). */
  readonly label: string;
  /** Only people with this permission see the entries (default `read`). */
  readonly permission: Permission;
  /**
   * The entries right now. Reads only, queries one after the other on `ctx.db`. Entry keys are
   * stable and unique across all sources. A source that throws does not take the others down.
   */
  load(ctx: Ctx): Promise<readonly WorkItem[]>;
}

// ── Export ("Gesamtexport") ──────────────────────────────────────────

/** Which rows of a table belong to a tax year (the export for the tax adviser). */
export type ExportYearRule =
  /** The row's date column (`YYYY-MM-DD`) lies in the year. */
  | { readonly column: string }
  /** The row belongs to a row of another table of the same source that is in the year. */
  | { readonly parent: string; readonly column: string };

/** One table a module hands to the export: its rows become a CSV and a JSON file. */
export interface ExportTable {
  /** File name in the archive, unique over all sources: `contacts`, `invoice_items`. */
  readonly name: string;
  /** The module's own Drizzle table; it has a `workspace_id` and RLS. Columns are named as in the database. */
  readonly table: AnyPgTable;
  /** Names (in the database) of columns that never leave the system (sealed secrets, hashes). */
  readonly omit?: readonly string[];
  /** Names (in the database) to sort by; default `id`. Only the default pages through the table. */
  readonly orderBy?: readonly string[];
  /**
   * Which rows belong to a tax year. Absent: the table has no rows of its own in the export for
   * the tax adviser – rows of it still come along when an exported row points at them.
   */
  readonly year?: ExportYearRule;
  /** Names (in the database) of columns that hold the ID of a stored file; those files go into the archive. */
  readonly files?: readonly string[];
}

/** A document a module renders for the archive of a tax year (EÜR, register of assets). */
export interface ExportDocument {
  /** Name below `unterlagen/` in the archive. */
  readonly name: string;
  readonly mime: string;
  readonly bytes: Uint8Array;
}

/** What a module contributes to the export – one `defineExportSource(…)` per module. */
export interface ExportSource {
  /** The module's name; unique. */
  readonly key: string;
  readonly tables: readonly ExportTable[];
  /** Rendered documents for the export of one tax year; reads only. */
  yearDocuments?(ctx: Ctx, year: number): Promise<readonly ExportDocument[]>;
}

// ── Sealed secrets (key change, docs/security.md §5) ─────────────────────────────

/** What re-sealing did with one kind of secret. Counts only – never a value. */
export interface ResealCount {
  /** Secrets looked at (each one opened). */
  readonly checked: number;
  /** Sealed with an older key version and sealed anew – with `check`: would be. */
  readonly resealed: number;
  /** Could not be opened (key version missing, damaged): left as they are. */
  readonly unreadable: number;
}

/** One workspace of a re-seal run, handed to every `SecretHolder`. */
export interface ResealScope {
  readonly workspaceId: string;
  /** Count only (`reseal --check`): nothing is written. */
  readonly check: boolean;
  /** Runs `fn` in its own transaction bound to the workspace – one per secret. */
  step<T>(fn: (ctx: Ctx) => Promise<T>): Promise<T>;
}

/**
 * A kind of sealed secret a module stores, announced in `secrets` of its manifest so the command
 * `reseal` reaches it after a key change. Declare it with `defineSealedColumn(…)`.
 */
export interface SecretHolder {
  /** `<module>.<what>`, unique: `delivery.smtp_password`. */
  readonly name: string;
  /** Where it lives (names in the database) – the completeness test compares with the schema. */
  readonly columns: {
    readonly table: string;
    readonly ciphertext: string;
    readonly keyVersion: string;
  };
  reseal(scope: ResealScope): Promise<ResealCount>;
}

// ── Module manifest ───────────────────────────────────────────────────────────────────

/**
 * Everything a module contributes. A new module is a new folder plus one entry in the
 * registry (docs/architecture.md §4); `app.ts` knows no module internals.
 */
export interface ModuleManifest {
  /** Lower-case, also the URL segment: `contacts` → `/api/v1/contacts`. */
  readonly name: string;
  /** Hono sub-app; every route declares its `RouteAccess` with the kernel's `access()` helper. */
  readonly routes?: Hono<AppEnv>;
  readonly handlers?: readonly EventHandler[];
  // Jobs of any data type; the kernel validates the data with the job's schema.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly jobs?: readonly JobDefinition<any>[];
  /** Entries for the worklist "Zu erledigen" – one `defineWorkItems(…)` per kind of entry. */
  readonly workItems?: readonly WorkItemSource[];
  /** Tables (and documents) for the full export and the export for the tax adviser. */
  readonly exportSources?: readonly ExportSource[];
  /** Sealed secrets the module stores – re-sealed by `reseal` after a key change. */
  readonly secrets?: readonly SecretHolder[];
}

// ── Kernel services modules may use ───────────────────────────────────────────────────

export type NumberSequenceType = 'invoice' | 'correction' | 'contact' | 'product' | 'offer';

export interface NumberingService {
  /**
   * Takes the next number of a range with a row lock (R-NUM-01/02). Call it only inside the
   * transaction that finalizes the record: a rollback gives the number back.
   */
  next(
    ctx: Ctx,
    type: NumberSequenceType,
    options?: NextNumberOptions,
  ): Promise<{ value: number; formatted: string }>;
}

export interface NextNumberOptions {
  /**
   * Whether a record carries this number already – numbers taken over from another program do.
   * The range steps over such a number instead of handing it out twice (R-NUM-01): it is in use,
   * so nothing is left out.
   */
  readonly isTaken?: (formatted: string) => Promise<boolean>;
  /**
   * R-NUM-03: the day the date variables (`%Y`, `%M`, `%D`) of the format stand for – the date of
   * the document (an invoice of 30.12.2026 finalized on 02.01.2027 is a number of 2026). Default:
   * today in the workspace's time zone.
   */
  readonly date?: string;
}

export interface StoreFileInput {
  readonly bytes: Uint8Array;
  readonly originalName: string;
  /** Narrows the allowed media types for this upload (default: all of ALLOWED_UPLOAD_MIME_TYPES). */
  readonly allowedMimeTypes?: readonly string[];
  /**
   * Raises the size limit for a file BillJack generates itself (the full export). Never set it
   * from an upload: an upload is limited to `MAX_UPLOAD_BYTES`.
   */
  readonly maxBytes?: number;
}

export interface FilesService {
  /** Detects the type from the content, hashes, stores and records the file. Emits `file.stored`. */
  store(ctx: Ctx, input: StoreFileInput): Promise<FileRef>;
  /** Reads a file of the workspace and verifies its hash. Unknown or foreign ID → NOT_FOUND. */
  read(ctx: Ctx, fileId: string): Promise<{ ref: FileRef; bytes: Uint8Array }>;
}

/** A secret encrypted at rest (docs/security.md §5). Safe to store, useless without the key. */
export interface SealedSecret {
  readonly ciphertext: string;
  readonly keyVersion: number;
}

export interface SecretsService {
  /** `purpose` binds the ciphertext to its use (e.g. `mail_account.smtp`), together with the workspace. */
  seal(ctx: Ctx, purpose: string, plaintext: string): Promise<SealedSecret>;
  open(ctx: Ctx, purpose: string, sealed: SealedSecret): Promise<string>;
}

/** Where file bytes live. Drivers: filesystem volume (default), S3-compatible (later). */
export interface StorageAdapter {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  exists(key: string): Promise<boolean>;
}
