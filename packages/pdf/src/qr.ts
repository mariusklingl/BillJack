// The modules of a QR code (ISO/IEC 18004) for a GiroCode, from `qrcode-generator`. The EPC
// guidelines ask for error correction level M; the version follows from the length (a payload of
// at most 331 bytes needs version 13 at most).
import qrcode from 'qrcode-generator';

export interface QrMatrix {
  /** Modules per side, without the quiet zone. */
  size: number;
  isDark: (row: number, column: number) => boolean;
}

/** The QR code of `payload`, its text encoded as UTF-8 bytes in byte mode. */
export function qrMatrix(payload: string): QrMatrix {
  const code = qrcode(0, 'M');
  // The library turns each character of the string into one byte (its low 8 bits). Handing it
  // the UTF-8 bytes as one character each keeps umlauts intact (character set 1 of the payload).
  let bytes = '';
  for (const byte of new TextEncoder().encode(payload)) bytes += String.fromCharCode(byte);
  code.addData(bytes, 'Byte');
  code.make();
  return { size: code.getModuleCount(), isDark: (row, column) => code.isDark(row, column) };
}

/**
 * The dark modules as one SVG path in module units, shifted by `offset` (the quiet zone): one
 * rectangle per horizontal run of dark modules.
 */
export function qrPath(matrix: QrMatrix, offset: number): string {
  const parts: string[] = [];
  for (let row = 0; row < matrix.size; row += 1) {
    let column = 0;
    while (column < matrix.size) {
      if (!matrix.isDark(row, column)) {
        column += 1;
        continue;
      }
      const start = column;
      while (column < matrix.size && matrix.isDark(row, column)) column += 1;
      const x = String(start + offset);
      const y = String(row + offset);
      parts.push(`M${x} ${y}h${String(column - start)}v1h-${String(column - start)}z`);
    }
  }
  return parts.join('');
}
