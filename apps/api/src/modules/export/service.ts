// The export service: request a job, build the archive (a job), hand out the
// one-time download address and deliver the archive once. Whoever may build the full export is
// the owner (`manage`); the export for the tax adviser needs `export_year`, which a member and the
// reading auditor have, too.
import { createHash, randomBytes } from 'node:crypto';
import {
  EXPORT_RETENTION_DAYS,
  EXPORT_TICKET_SECONDS,
  exportEvents,
  type ExportDownloadTicket,
  type ExportJob,
  type ExportKind,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  fileResponse,
  files,
  forbidden,
  notFound,
  type Ctx,
  type ExportSource,
} from '../../kernel/index.ts';
import { ArchiveTooLargeError, buildArchive } from './builder.ts';
import { alreadyDownloaded, alreadyRunning, expired, notReady, ticketInvalid } from './errors.ts';
import { kernelExportSource } from './kernel-source.ts';
import * as repo from './repo.ts';
import { ZipError } from './zip.ts';

/** The sources the builder reads: the kernel's tables first, then the modules'. */
export function sourcesWithKernel(sources: readonly ExportSource[]): ExportSource[] {
  return [kernelExportSource, ...sources];
}

export function jobOf(row: repo.JobRow): ExportJob {
  return {
    id: row.id,
    kind: row.kind,
    year: row.year,
    status: row.status,
    failure: row.failure,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    tableCount: row.tableCount,
    rowCount: row.rowCount,
    fileCount: row.fileCount,
    downloadedAt: row.downloadedAt?.toISOString() ?? null,
  };
}

const UNIQUE_VIOLATION = '23505';
const hasCode = (value: unknown, code: string): boolean =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === code;

/** The driver error may sit one level down in the ORM's error. */
function isUniqueViolation(error: unknown): boolean {
  return (
    hasCode(error, UNIQUE_VIOLATION) ||
    (error instanceof Error && hasCode(error.cause, UNIQUE_VIOLATION))
  );
}

const hashOf = (ticket: string): string => createHash('sha256').update(ticket).digest('hex');

/** The full export is the owner's; a job of another kind is open to anyone who may export a year. */
function assertMayHandle(ctx: Ctx, kind: ExportKind): void {
  if (kind === 'full' && !ctx.can('manage')) throw forbidden();
}

export async function listJobs(ctx: Ctx): Promise<ExportJob[]> {
  const kinds: ExportKind[] = ctx.can('manage') ? ['full', 'tax_year'] : ['tax_year'];
  return (await repo.listJobs(ctx, kinds, 50)).map(jobOf);
}

async function requireJob(ctx: Ctx, id: string, lock = false): Promise<repo.JobRow> {
  const row = await repo.findJob(ctx, id, lock);
  // A job the person may not see does not exist for them.
  if (!row || (row.kind === 'full' && !ctx.can('manage'))) throw notFound('Export');
  return row;
}

export async function getJob(ctx: Ctx, id: string): Promise<ExportJob> {
  return jobOf(await requireJob(ctx, id));
}

/** Queues the build. One job per kind (and year) at a time. */
export async function requestExport(
  ctx: Ctx,
  kind: ExportKind,
  year: number | null,
  enqueue: (ctx: Ctx, jobId: string) => Promise<void>,
): Promise<ExportJob> {
  assertMayHandle(ctx, kind);
  if (await repo.findActive(ctx, kind, year)) throw alreadyRunning();
  const userId = ctx.actor.kind === 'job' ? null : ctx.actor.userId;
  let row: repo.JobRow;
  try {
    row = await repo.insertJob(ctx, { kind, year, requestedBy: userId });
  } catch (error) {
    // Two requests at once: the index lets one of them in.
    if (isUniqueViolation(error)) throw alreadyRunning();
    throw error;
  }
  await ctx.emit(
    exportEvents.ExportRequested,
    { jobId: row.id, kind, year },
    {
      entity: { type: 'export', id: row.id },
      summary:
        kind === 'full' ? 'Gesamtexport angefordert' : `Jahresexport ${String(year)} angefordert`,
    },
  );
  await enqueue(ctx, row.id);
  return jobOf(row);
}

const SAVEPOINT = sql`savepoint export_build`;
const ROLLBACK_TO = sql`rollback to savepoint export_build`;

/**
 * The job: builds the archive, stores it, records the result. A failure is recorded as a code
 * (never the text of the error) and does not make the job try again – the person asks anew.
 */
export async function runExport(
  ctx: Ctx,
  jobId: string,
  sources: readonly ExportSource[],
): Promise<void> {
  const job = await repo.findJob(ctx, jobId, true);
  if (!job || job.status !== 'queued') return; // gone, or done by an earlier attempt
  const now = ctx.clock.now();
  await repo.updateJob(ctx, jobId, { status: 'running', startedAt: now });

  await ctx.db.execute(SAVEPOINT);
  try {
    const built = await buildArchive(ctx, sourcesWithKernel(sources), {
      kind: job.kind,
      year: job.year,
    });
    const stamp = now.toISOString().slice(0, 10);
    const name =
      job.kind === 'full'
        ? `billjack-gesamtexport-${stamp}.zip`
        : `billjack-steuerberater-${String(job.year)}-${stamp}.zip`;
    const stored = await files.store(ctx, {
      bytes: built.bytes,
      originalName: name,
      allowedMimeTypes: ['application/zip'],
      maxBytes: built.bytes.length,
    });
    const expiresAt = new Date(now.getTime() + EXPORT_RETENTION_DAYS * 24 * 3600 * 1000);
    await repo.updateJob(ctx, jobId, {
      status: 'done',
      finishedAt: ctx.clock.now(),
      expiresAt,
      fileId: stored.id,
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      tableCount: built.tableCount,
      rowCount: built.rowCount,
      fileCount: built.fileCount,
    });
    await ctx.emit(
      exportEvents.ExportFinished,
      {
        jobId,
        kind: job.kind,
        tableCount: built.tableCount,
        rowCount: built.rowCount,
        fileCount: built.fileCount,
        sizeBytes: stored.sizeBytes,
      },
      {
        entity: { type: 'export', id: jobId },
        summary:
          job.kind === 'full' ? 'Gesamtexport fertig' : `Jahresexport ${String(job.year)} fertig`,
      },
    );
  } catch (error) {
    await ctx.db.execute(ROLLBACK_TO);
    const tooLarge =
      error instanceof ArchiveTooLargeError ||
      (error instanceof ZipError && error.reason !== 'name');
    await repo.updateJob(ctx, jobId, {
      status: 'failed',
      failure: tooLarge ? 'too_large' : 'build_failed',
      finishedAt: ctx.clock.now(),
    });
    await ctx.emit(
      exportEvents.ExportFailed,
      { jobId, kind: job.kind },
      { entity: { type: 'export', id: jobId }, summary: 'Export fehlgeschlagen' },
    );
  }
}

/** A short-lived, single-use address for the archive, bound to the session that asked for it. */
export async function issueTicket(ctx: Ctx, id: string): Promise<ExportDownloadTicket> {
  const job = await requireJob(ctx, id, true);
  assertMayHandle(ctx, job.kind);
  if (ctx.actor.kind !== 'user') throw forbidden();
  if (job.status !== 'done') throw notReady(job.status);
  if (job.downloadedAt !== null) throw alreadyDownloaded();
  const now = ctx.clock.now();
  if (job.expiresAt === null || job.expiresAt <= now) throw expired();

  const ticket = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + EXPORT_TICKET_SECONDS * 1000);
  await repo.updateJob(ctx, id, {
    ticketHash: hashOf(ticket),
    ticketSessionId: ctx.actor.sessionId,
    ticketExpiresAt: expiresAt,
  });
  return { url: `/api/v1/export/download/${ticket}`, expiresAt: expiresAt.toISOString() };
}

/** Delivers the archive once. The address is used up by the first request that takes it. */
export async function download(ctx: Ctx, ticket: string): Promise<Response> {
  const hash = hashOf(ticket);
  const job = await repo.findByTicket(ctx, hash);
  const now = ctx.clock.now();
  if (
    !job ||
    ctx.actor.kind !== 'user' ||
    job.ticketSessionId !== ctx.actor.sessionId ||
    job.ticketExpiresAt === null ||
    job.ticketExpiresAt <= now ||
    job.fileId === null
  ) {
    throw ticketInvalid();
  }
  assertMayHandle(ctx, job.kind);
  if (job.expiresAt === null || job.expiresAt <= now) throw expired();
  if (!(await repo.consumeTicket(ctx, job.id, hash, now))) throw ticketInvalid();

  const file = await files.read(ctx, job.fileId);
  await ctx.emit(
    exportEvents.ExportDownloaded,
    { jobId: job.id, kind: job.kind },
    { entity: { type: 'export', id: job.id }, summary: 'Export heruntergeladen' },
  );
  return fileResponse(file, 'attachment');
}
