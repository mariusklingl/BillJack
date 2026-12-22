// Writes example PDFs to `packages/pdf/samples-out/` (git-ignored) so the layout can be looked at.
//   pnpm --filter @billjack/pdf samples
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import { documentPaymentCode } from '@billjack/domain';
import { renderInvoicePdf } from '../src/index.ts';
import {
  cancellation,
  draft,
  foreignInvoice,
  invoice,
  invoiceWithItems,
  layout,
  makeItem,
  specialCharacters,
  withItems,
} from '../src/testing/fixtures.ts';
import { jpegLogo, pngLogo } from '../src/testing/logo.ts';

const outDir = fileURLToPath(new URL('../samples-out/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const longText = (words: number) =>
  Array.from({ length: words }, (_, index) => `Wort${index + 1}`).join(' ');

const withLogoLayout = (logoPosition: DocumentLayout['logoPosition']): DocumentLayout => ({
  ...layout,
  logoPosition,
});

const longTexts: DocumentSnapshot = withItems(
  { ...invoice, headerText: `${longText(120)}\n\n${longText(40)}`, footerText: longText(80) },
  [
    makeItem(1, {
      name: 'Beratung zur langfristigen Weiterentwicklung der betrieblichen Informationsarchitektur',
      description: Array.from({ length: 40 }, (_, line) => `Beschreibungszeile ${line + 1}`).join(
        '\n',
      ),
    }),
    makeItem(2, {
      name: 'Hosting',
      description: `https://www.nordlicht.example/${'sehr-lange-adresse-'.repeat(6)}ende`,
    }),
    makeItem(3, {
      name: 'Rabattierte Position',
      discount: { type: 'percent', basisPoints: 750 },
      discountCents: 1913,
      netCents: 23587,
      grossCents: 23587,
    }),
  ],
);

function girocode(document: DocumentSnapshot) {
  return documentPaymentCode(document, { enabled: true });
}

const samples: Array<
  [string, DocumentSnapshot, DocumentLayout, Parameters<typeof renderInvoicePdf>[2]]
> = [
  ['one-page', invoice, layout, undefined],
  ['two-pages', invoiceWithItems(24), layout, undefined],
  ['sixty-items', invoiceWithItems(60), layout, undefined],
  ['draft', draft, layout, undefined],
  ['logo-left', invoice, withLogoLayout('left'), { logo: pngLogo }],
  ['logo-center', invoice, withLogoLayout('center'), { logo: jpegLogo }],
  ['logo-right', invoice, withLogoLayout('right'), { logo: pngLogo }],
  ['foreign', foreignInvoice, layout, undefined],
  ['long-texts', longTexts, layout, undefined],
  ['cancellation', cancellation, layout, undefined],
  ['special-characters', specialCharacters, layout, undefined],
  // R-PAY-01: the GiroCode next to the total.
  ['girocode', invoice, layout, { logo: null, paymentCode: girocode(invoice) }],
  [
    'girocode-two-pages',
    invoiceWithItems(24),
    layout,
    { logo: pngLogo, paymentCode: girocode(invoiceWithItems(24)) },
  ],
];

for (const [name, document, documentLayout, assets] of samples) {
  const started = performance.now();
  const bytes = await renderInvoicePdf(document, documentLayout, assets);
  const millis = Math.round(performance.now() - started);
  writeFileSync(`${outDir}${name}.pdf`, bytes);
  console.log(`${name.padEnd(20)} ${String(bytes.length).padStart(7)} bytes  ${millis} ms`);
}
