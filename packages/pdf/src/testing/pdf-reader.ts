// Reads a PDF back with pdf.js (legacy build for Node) so tests can check page count, text and
// positions in millimetres. Test helper only – nothing outside `testing/` and the tests uses it.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

const POINTS_PER_MM = 72 / 25.4;
const require = createRequire(import.meta.url);
const standardFontDataUrl = `${
  pathToFileURL(
    require.resolve('pdfjs-dist/package.json').replace(/package\.json$/u, 'standard_fonts'),
  ).href
}/`;

export interface TextRun {
  /** Without zero-width spaces; no-break spaces are normal spaces. */
  text: string;
  /** Left edge of the run, from the left sheet edge. */
  leftMm: number;
  /** Right edge of the run. */
  rightMm: number;
  /** Baseline, from the top sheet edge. */
  baselineMm: number;
}

export interface ReadPage {
  runs: TextRun[];
  /** All runs joined by single spaces. */
  text: string;
  /** Number of path-drawing operators (rules, borders, marks). */
  pathOperators: number;
  /** Number of images painted on the page. */
  images: number;
}

export interface ReadPdf {
  pages: ReadPage[];
  /** All pages joined by a line break. */
  text: string;
  info: Record<string, unknown>;
}

function normalize(value: string): string {
  return value.replace(/\u200b/gu, '').replace(/\u00a0/gu, ' ');
}

/** `count` of `needle` in `haystack`, not overlapping. */
export function countOf(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

export async function readPdf(bytes: Uint8Array): Promise<ReadPdf> {
  const task = getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl,
    useSystemFonts: false,
    verbosity: 0,
  });
  const pdf = await task.promise;
  const pages: ReadPage[] = [];
  for (let number = 1; number <= pdf.numPages; number += 1) {
    const page = await pdf.getPage(number);
    const height = page.view[3] ?? 0;
    const content = await page.getTextContent();
    const runs: TextRun[] = [];
    for (const item of content.items) {
      if (!('str' in item) || item.str.trim() === '') continue;
      const [, , , , x = 0, y = 0] = item.transform as number[];
      runs.push({
        text: normalize(item.str),
        leftMm: x / POINTS_PER_MM,
        rightMm: (x + item.width) / POINTS_PER_MM,
        baselineMm: (height - y) / POINTS_PER_MM,
      });
    }
    const operators = await page.getOperatorList();
    pages.push({
      runs,
      text: runs.map((run) => run.text).join(' '),
      pathOperators: operators.fnArray.filter((op) => op === OPS.constructPath).length,
      images: operators.fnArray.filter((op) => op === OPS.paintImageXObject).length,
    });
  }
  const metadata = await pdf.getMetadata();
  const info = metadata.info as Record<string, unknown>;
  await task.destroy();
  return { pages, text: pages.map((page) => page.text).join('\n'), info };
}
