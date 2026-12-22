// Measures of DIN 5008, form B, on an A4 sheet. All numbers in millimetres unless named `Pt`.

const POINTS_PER_MM = 72 / 25.4;

/** Millimetres → PDF points (1/72 inch). */
export function mm(value: number): number {
  return value * POINTS_PER_MM;
}

export const PAGE = { widthMm: 210, heightMm: 297 } as const;

export const MARGIN = { leftMm: 25, rightMm: 20, topMm: 27, bottomMm: 46 } as const;

/** Width of the text area: 25 mm to 190 mm. */
export const CONTENT_WIDTH_MM = PAGE.widthMm - MARGIN.leftMm - MARGIN.rightMm;

export const ADDRESS_FIELD = {
  leftMm: 20,
  topMm: 45,
  widthMm: 85,
  heightMm: 45,
  insetMm: 5,
} as const;
/** Zone of the return address inside the field (DIN 5008: 17,7 mm above the recipient). */
export const RETURN_ZONE_HEIGHT_MM = 17.7;

export const INFO_BLOCK = { leftMm: 125, topMm: 45, widthMm: 65 } as const;

/** Where the text of the letter starts on the first page (DIN 5008 form B: 98,5 mm). */
export const BODY_START_MM = 98.5;

export const FOLD_MARKS_MM = [105, 210] as const;
export const PUNCH_MARK_MM = 148.5;

export const LOGO_BOX_MM = { widthMm: 55, heightMm: 18 } as const;

export const COLORS = {
  text: '#1f2328',
  muted: '#5c6370',
  line: '#c9ced6',
  strong: '#1f2328',
  watermark: '#e3e5e8',
  mark: '#7a808a',
} as const;

export const SIZES = {
  body: 9.5,
  small: 7.5,
  info: 9,
  table: 9,
  title: 14,
  total: 11,
  sender: 16,
} as const;
