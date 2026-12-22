// Safe delivery of stored files (docs/security.md §6): the browser must never treat an
// uploaded file as part of the app – no sniffing, no scripts, no plugins, attachment by default.
// The download route itself comes with the first module that needs it.
import type { FileRef } from '@billjack/contracts';

/** A policy under which even a crafted PDF or SVG cannot run anything or reach the app. */
export const FILE_CONTENT_SECURITY_POLICY = "default-src 'none'; sandbox";

const asciiFallback = (name: string): string =>
  name.replace(/[^\x20-\x7e]|["\\%]/gu, '_').slice(0, 150) || 'datei';

/** `Content-Disposition` with an ASCII fallback and the UTF-8 name (RFC 6266 / RFC 5987). */
export function contentDisposition(
  name: string,
  disposition: 'attachment' | 'inline' = 'attachment',
): string {
  const encoded = encodeURIComponent(name).replace(
    /['()*]/gu,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${disposition}; filename="${asciiFallback(name)}"; filename*=UTF-8''${encoded}`;
}

export function fileResponseHeaders(
  ref: FileRef,
  disposition: 'attachment' | 'inline' = 'attachment',
): Record<string, string> {
  const textual = ref.mime === 'text/csv' || ref.mime === 'application/xml';
  const archive = ref.mime === 'application/zip';
  return {
    'Content-Type': textual ? `${ref.mime}; charset=utf-8` : ref.mime,
    'Content-Length': String(ref.sizeBytes),
    // Only PDFs and images may be shown inline (preview); everything else is a download.
    'Content-Disposition': contentDisposition(
      ref.name,
      textual || archive ? 'attachment' : disposition,
    ),
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': FILE_CONTENT_SECURITY_POLICY,
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cache-Control': 'private, no-store',
  };
}

/** A response that delivers a file read through `files.read`. */
export function fileResponse(
  file: { readonly ref: FileRef; readonly bytes: Uint8Array },
  disposition: 'attachment' | 'inline' = 'attachment',
): Response {
  // A copy with its own buffer: the body types of the browser (the web app type-checks this
  // file through the client's type import) accept no view on a shared buffer.
  return new Response(new Uint8Array(file.bytes), {
    status: 200,
    headers: fileResponseHeaders(file.ref, disposition),
  });
}
