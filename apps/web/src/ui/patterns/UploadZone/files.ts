// Small helpers of UploadZone: sizes as text, rejection reasons in German.
import type { FileRejection } from 'react-dropzone';
import { uploadText } from './UploadZone.messages.ts';

/** `184 KB`, `1,2 MB` (decimal comma, 1000-based like the file manager). */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  const value = bytes / (bytes < 1_000_000 ? 1000 : 1_000_000);
  const unit = bytes < 1_000_000 ? 'KB' : 'MB';
  const text =
    value >= 100 || bytes < 1_000_000
      ? String(Math.round(value))
      : value.toFixed(1).replace('.', ',');
  return `${text} ${unit}`;
}

/** What went wrong, and the way out – one sentence. */
export function rejectionReason(rejection: FileRejection, maxSize: number): string {
  const code = rejection.errors[0]?.code;
  if (code === 'file-too-large')
    return uploadText('tooLarge', { size: formatBytes(maxSize).replace(/^(\d+),0 /, '$1 ') });
  if (code === 'file-invalid-type') return uploadText('wrongType');
  if (code === 'too-many-files') return uploadText('tooMany');
  return uploadText('broken');
}
