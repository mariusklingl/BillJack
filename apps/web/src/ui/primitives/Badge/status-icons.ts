// Status symbols exactly as the design system draws them (components/Badge/preview.html): the
// circle has radius 8.5, "dashed" is a dash pattern, not Lucide's eight arcs. Where Lucide has the
// same drawing it is used directly (Lock, Repeat, TriangleAlert, FileX, Pencil, Eye, Mail).
import { createLucideIcon } from 'lucide-react';
import type { SVGProps } from 'react';

type Attributes = Partial<SVGProps<SVGSVGElement>>;
type Node = [string, Attributes & { key: string }];

function node(tag: string, attributes: Attributes): [string, Attributes] {
  return [tag, attributes];
}

/** Lucide renders the parts as a list, so every part needs a key: its place in the drawing. */
function icon(name: string, parts: readonly [string, Attributes][]) {
  return createLucideIcon(
    name,
    parts.map(([tag, attributes], index): Node => [tag, { ...attributes, key: String(index) }]),
  );
}

const circle = () => node('circle', { cx: 12, cy: 12, r: 8.5 });
const dashed = () => node('circle', { cx: 12, cy: 12, r: 8.5, strokeDasharray: '3 3' });

/** Entwurf */
export const StatusDashed = icon('status-dashed', [dashed()]);
/** Offen */
export const StatusCircle = icon('status-circle', [circle()]);
/** Überfällig */
export const StatusAlert = icon('status-alert', [
  circle(),
  node('path', { d: 'M12 7.5v5' }),
  node('path', { d: 'M12 16.2v.1' }),
]);
/** Teilbezahlt, Teilweise zugeordnet */
export const StatusPartial = icon('status-partial', [
  circle(),
  node('path', { d: 'M12 3.5V12h8.5' }),
]);
/** Bezahlt, Zugeordnet, sicher */
export const StatusCheck = icon('status-check', [
  circle(),
  node('path', { d: 'm8.5 12 2.5 2.5 4.5-5' }),
]);
/** Storniert */
export const StatusCancelled = icon('status-cancelled', [
  circle(),
  node('path', { d: 'm9 9 6 6M15 9l-6 6' }),
]);
/** Ignoriert */
export const StatusIgnored = icon('status-ignored', [circle(), node('path', { d: 'M8 12h8' })]);
/** Pausiert */
export const StatusPaused = icon('status-paused', [
  circle(),
  node('path', { d: 'M10 9v6M14 9v6' }),
]);
/** Beendet */
export const StatusEnded = icon('status-ended', [
  circle(),
  node('rect', { x: 9, y: 9, width: 6, height: 6, rx: 0.5 }),
]);
/** wahrscheinlich */
export const StatusLikely = icon('status-likely', [
  dashed(),
  node('path', { d: 'm8.5 12 2.5 2.5 4.5-5' }),
]);
/** Rolle Inhaber */
export const StatusKey = icon('status-key', [
  node('circle', { cx: 8, cy: 15, r: 4 }),
  node('path', { d: 'm10.8 12.2 8.7-8.7M16 7l3 3M14 9l2 2' }),
]);
