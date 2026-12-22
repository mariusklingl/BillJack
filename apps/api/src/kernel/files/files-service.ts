// FilesService: the one way to store and read uploaded or generated files (docs/architecture.md
// §11). Size and type are checked before anything is written; the SHA-256 is stored with the
// record and verified on every read (docs/security.md §7).
import { createHash } from 'node:crypto';
import { idSchema, kernelEvents, MAX_UPLOAD_BYTES, type FileRef } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, eq } from 'drizzle-orm';
import type { Ctx, FilesService } from '../contract.ts';
import { runtimeOf } from '../ctx/unit-of-work.ts';
import { AppError, notFound } from '../errors.ts';
import { allowedTypes, detectContentType } from './content-type.ts';
import { newStorageKey } from './filesystem-storage.ts';

const MAX_NAME_LENGTH = 200;

export function payloadTooLarge(): AppError {
  return new AppError(413, 'PAYLOAD_TOO_LARGE', 'File too large', { maxBytes: MAX_UPLOAD_BYTES });
}

export function unsupportedFileType(): AppError {
  return new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'File type not allowed');
}

export function fileIntegrityFailed(): AppError {
  return new AppError(500, 'FILE_INTEGRITY_FAILED', 'Stored file does not match its checksum');
}

/**
 * The name as shown to people: the last path segment, without control characters, at most
 * 200 characters. It is only ever displayed – never used as a path.
 */
export function displayName(originalName: string): string {
  const lastSegment = originalName.split(/[/\\]/u).at(-1) ?? '';
  // eslint-disable-next-line no-control-regex -- the point is to remove control characters
  const cleaned = lastSegment.replace(/[\u0000-\u001f\u007f-\u009f]/gu, '').trim();
  const name = cleaned.length > 0 ? cleaned : 'datei';
  return [...name].slice(0, MAX_NAME_LENGTH).join('');
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

type FileRow = typeof schema.files.$inferSelect;

function toRef(row: FileRow): FileRef {
  return {
    id: row.id,
    name: row.originalName,
    mime: row.mime,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    createdAt: row.createdAt.toISOString(),
  };
}

export const files: FilesService = {
  async store(ctx: Ctx, input) {
    const limit = input.maxBytes ?? MAX_UPLOAD_BYTES;
    if (input.bytes.length > limit) throw payloadTooLarge();
    const mime = await detectContentType(input.bytes, allowedTypes(input.allowedMimeTypes));
    if (mime === null) throw unsupportedFileType();

    const { storage } = runtimeOf(ctx);
    const now = ctx.clock.now();
    const row: FileRow = {
      id: uuidv7(now.getTime()),
      workspaceId: ctx.workspaceId,
      sha256: sha256(input.bytes),
      sizeBytes: input.bytes.length,
      mime,
      storageKey: newStorageKey(),
      originalName: displayName(input.originalName),
      createdBy: ctx.actor.kind === 'job' ? null : ctx.actor.userId,
      createdAt: now,
    };
    // Bytes first: if the transaction rolls back, an unreferenced object remains (harmless,
    // collectable); the other order could leave a record without its bytes.
    await storage.put(row.storageKey, input.bytes);
    await ctx.db.insert(schema.files).values(row);
    await ctx.emit(
      kernelEvents.FileStored,
      { fileId: row.id, mime, sizeBytes: row.sizeBytes },
      { entity: { type: 'file', id: row.id }, summary: `Datei „${row.originalName}“ gespeichert` },
    );
    return toRef(row);
  },

  async read(ctx: Ctx, fileId: string) {
    if (!idSchema.safeParse(fileId).success) throw notFound('File');
    const [row] = await ctx.db
      .select()
      .from(schema.files)
      .where(and(eq(schema.files.id, fileId), eq(schema.files.workspaceId, ctx.workspaceId)))
      .limit(1);
    if (!row) throw notFound('File');
    const bytes = await runtimeOf(ctx).storage.get(row.storageKey);
    if (bytes.length !== row.sizeBytes || sha256(bytes) !== row.sha256) {
      runtimeOf(ctx).logger.error('file integrity check failed', {
        fileId: row.id,
        requestId: ctx.requestId,
      });
      throw fileIntegrityFailed();
    }
    return { ref: toRef(row), bytes };
  },
};
