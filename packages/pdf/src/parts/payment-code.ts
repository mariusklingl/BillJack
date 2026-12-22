// R-PAY-01: the GiroCode as a building block of a page – a QR code drawn as vector paths (no
// image, no file, nothing loaded) with its quiet zone, and the line below it. Invoices place it
// next to the total; a payment reminder can place it the same way.
import { createElement, type ReactElement } from 'react';
import { Path, Rect, Svg } from '@react-pdf/renderer';
import type { PaymentCode as PaymentCodeInput } from '../contract.ts';
import { text, view } from '../elements.ts';
import { COLORS, mm, SIZES } from '../geometry.ts';
import { qrMatrix, qrPath } from '../qr.ts';
import { TEXT } from '../text.ts';

/** Side of the code itself, without the quiet zone. */
export const PAYMENT_CODE_SIZE_MM = 28;
/** The white margin the standard asks for around the code, in modules. */
export const QUIET_ZONE_MODULES = 4;

/**
 * The QR code of a GiroCode with the line "Mit der Banking-App scannen" below. Throws when the
 * payload does not fit a QR code – the caller passes only payloads `buildEpcPayload` produced.
 */
export function PaymentCode({ payload }: PaymentCodeInput): ReactElement {
  const matrix = qrMatrix(payload);
  const modules = matrix.size + 2 * QUIET_ZONE_MODULES;
  const moduleMm = PAYMENT_CODE_SIZE_MM / matrix.size;
  const sideMm = modules * moduleMm;
  return view(
    { wrap: false, style: { width: mm(sideMm), alignItems: 'center' } },
    createElement(
      Svg,
      {
        width: mm(sideMm),
        height: mm(sideMm),
        viewBox: `0 0 ${String(modules)} ${String(modules)}`,
      },
      createElement(Rect, { x: 0, y: 0, width: modules, height: modules, fill: '#ffffff' }),
      createElement(Path, { d: qrPath(matrix, QUIET_ZONE_MODULES), fill: '#000000' }),
    ),
    text(
      { style: { fontSize: SIZES.small, color: COLORS.muted, textAlign: 'center' } },
      TEXT.scanWithBankingApp,
    ),
  );
}

/** `PaymentCode` as an element. */
export function paymentCode(code: PaymentCodeInput): ReactElement {
  return createElement(PaymentCode, code);
}
