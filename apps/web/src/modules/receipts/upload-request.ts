// "Beleg hochladen" from the command palette: the palette can only navigate, but the file dialog
// belongs to the list. The command leaves a request here; the list picks it up when it appears
// (or at once, when it is already open) and opens the dialog.
export const UPLOAD_REQUEST_EVENT = 'billjack:receipts-upload';

let pending = false;

export function requestUpload(): void {
  pending = true;
  window.dispatchEvent(new Event(UPLOAD_REQUEST_EVENT));
}

/** `true` once per request. */
export function takeUploadRequest(): boolean {
  const was = pending;
  pending = false;
  return was;
}
