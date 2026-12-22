import { render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { InvoiceDocument } from './index.ts';
import { SAMPLE_DOCUMENT, SAMPLE_LAYOUT, sampleItem } from './sample-document.ts';

const SENTENCE = 'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).';

describe('InvoiceDocument', () => {
  it('is an article named after the document and has the table with scoped headers', () => {
    render(<InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />);
    expect(screen.getByRole('article', { name: 'Rechnung RE-2044, A4' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      'Pos.',
      'Bezeichnung',
      'Menge',
      'Einheit',
      'Einzelpreis',
      'Betrag',
    ]);
    expect(screen.getByRole('rowheader', { name: 'Gesamtbetrag' })).toBeInTheDocument();
  });

  it('shows the info block in the order of the PDF', () => {
    render(<InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />);
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    expect(terms).toEqual([
      'Rechnungsnr.',
      'Rechnungsdatum',
      'Leistungszeitraum',
      'Kundennr.',
      'Ihre Referenz',
      'Fällig am',
    ]);
    expect(screen.getByText('01.05.2027 – 31.05.2027')).toBeInTheDocument();
    expect(screen.getByText('21.06.2027')).toBeInTheDocument();
  });

  it('as an offer: title, number and date of the offer and the last valid day', () => {
    render(
      <InvoiceDocument
        document={{ ...SAMPLE_DOCUMENT, number: 'AN-1001', service: null, dueDate: null }}
        layout={SAMPLE_LAYOUT}
        variant="offer"
        validUntil="2027-07-01"
      />,
    );
    expect(screen.getByRole('article', { name: 'Angebot AN-1001, A4' })).toBeInTheDocument();
    const terms = screen.getAllByRole('term').map((term) => term.textContent);
    expect(terms).toEqual([
      'Angebotsnr.',
      'Angebotsdatum',
      'Gültig bis',
      'Kundennr.',
      'Ihre Referenz',
    ]);
    expect(screen.getByText('01.07.2027')).toBeInTheDocument();
  });

  it('R-KU-02: states the notice once, from the snapshot, and never talks about tax', () => {
    const { container } = render(
      <InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />,
    );
    expect(container.textContent.split(SENTENCE)).toHaveLength(2);
    expect(container.textContent).not.toMatch(/netto|brutto|USt\.-Betrag|MwSt|Steuerbetrag/i);
  });

  it('R-KU-10: a service in the EU shows the notice and the VAT ID of the customer', () => {
    render(
      <InvoiceDocument
        document={{
          ...SAMPLE_DOCUMENT,
          placeOfSupply: 'EU_B2B',
          recipient: {
            ...SAMPLE_DOCUMENT.recipient,
            country: 'AT',
            vatId: 'ATU12345678',
            addressLines: ['Beispielgasse 2', '1010 Wien'],
          },
          notices: [
            SENTENCE,
            'Nicht im Inland steuerbare Leistung. Steuerschuldnerschaft des Leistungsempfängers.',
          ],
        }}
        layout={SAMPLE_LAYOUT}
      />,
    );
    expect(screen.getByText('Ihre USt-IdNr.')).toBeInTheDocument();
    expect(screen.getByText('ATU12345678')).toBeInTheDocument();
    expect(screen.getByText('ÖSTERREICH')).toBeInTheDocument();
    expect(screen.getByText(/Steuerschuldnerschaft des Leistungsempfängers/)).toBeInTheDocument();
  });

  it('draft: stamp is hidden from assistive tech, title says Entwurf, number is pending', () => {
    render(
      <InvoiceDocument document={{ ...SAMPLE_DOCUMENT, number: null }} layout={SAMPLE_LAYOUT} />,
    );
    expect(screen.getByText('Entwurf', { selector: 'span' })).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(screen.getByRole('heading', { name: 'Rechnung (Entwurf)' })).toBeInTheDocument();
    expect(screen.getByText('noch nicht vergeben')).toBeInTheDocument();
  });

  it('the discount column and the sub total appear only when there is a discount', () => {
    const { rerender } = render(
      <InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />,
    );
    expect(screen.queryByRole('columnheader', { name: 'Rabatt' })).toBeNull();
    expect(screen.queryByText('Zwischensumme')).toBeNull();
    rerender(
      <InvoiceDocument
        document={{
          ...SAMPLE_DOCUMENT,
          items: [
            sampleItem(
              1,
              {
                name: 'Konzeption',
                quantityMilli: 3000,
                unitPriceCents: 8500,
                discount: { type: 'percent', basisPoints: 750 },
                discountCents: 1913,
              },
              23_587,
            ),
          ],
          totalDiscount: { type: 'percent', basisPoints: 1000 },
          totalDiscountCents: 2359,
          grossCents: 21_228,
        }}
        layout={SAMPLE_LAYOUT}
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Rabatt' })).toBeInTheDocument();
    expect(screen.getByText('7,5 %')).toBeInTheDocument();
    expect(screen.getByText('Zwischensumme')).toBeInTheDocument();
    expect(screen.getByText('Gesamtrabatt (10 %)')).toBeInTheDocument();
    expect(screen.getByText('212,28 €')).toBeInTheDocument();
  });

  it('follows the layout: logo position, return line, fold marks and footer columns', () => {
    const { container, rerender } = render(
      <InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />,
    );
    expect(container.querySelector('header')).toHaveClass('justify-start');
    expect(container.querySelector('[data-mark="fold"]')).toBeNull();
    expect(
      screen.getByText('Nordlicht Webstudio · Beispielweg 1 · 24103 Kiel'),
    ).toBeInTheDocument();
    const footer = container.querySelector('footer');
    expect(footer?.querySelectorAll('address')).toHaveLength(3);
    expect(footer && within(footer).getByText('IBAN DE89 3704 0044 0532 0130 00')).toBeVisible();

    rerender(
      <InvoiceDocument
        document={SAMPLE_DOCUMENT}
        layout={{
          ...SAMPLE_LAYOUT,
          logoPosition: 'right',
          foldMarks: true,
          returnAddressLine: false,
          footerBank: false,
          footerContact: false,
        }}
      />,
    );
    expect(container.querySelector('header')).toHaveClass('justify-end');
    expect(container.querySelectorAll('[data-mark="fold"]')).toHaveLength(3);
    expect(screen.queryByText('Nordlicht Webstudio · Beispielweg 1 · 24103 Kiel')).toBeNull();
    expect(container.querySelector('footer')?.querySelectorAll('address')).toHaveLength(1);
  });

  it('puts the accent colour of the layout on the sheet and the logo in place of the name', () => {
    render(
      <InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} logoUrl="/logo.png" />,
    );
    expect(screen.getByRole('article').style.getPropertyValue('--color-doc-accent')).toBe(
      SAMPLE_LAYOUT.accentColor,
    );
    expect(screen.getByRole('img', { name: 'Nordlicht Webstudio' })).toHaveAttribute(
      'src',
      '/logo.png',
    );
  });

  it('correction: title by kind, reference and reason, never "Gutschrift"', () => {
    const { container } = render(
      <InvoiceDocument
        document={{
          ...SAMPLE_DOCUMENT,
          kind: 'correction',
          number: 'RE-2045',
          correction: {
            kind: 'cancellation',
            invoiceNumber: 'RE-2044',
            invoiceDate: '2027-06-07',
            reason: 'Falscher Empfänger',
          },
        }}
        layout={SAMPLE_LAYOUT}
      />,
    );
    expect(screen.getByRole('article', { name: 'Stornorechnung RE-2045, A4' })).toBeInTheDocument();
    expect(screen.getByText('zur Rechnung RE-2044 vom 07.06.2027')).toBeInTheDocument();
    expect(screen.getByText('Grund: Falscher Empfänger')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Gutschrift/);
  });

  it('passes ref and className', () => {
    const ref = createRef<HTMLElement>();
    render(
      <InvoiceDocument
        ref={ref}
        className="extra"
        document={SAMPLE_DOCUMENT}
        layout={SAMPLE_LAYOUT}
      />,
    );
    expect(ref.current).toHaveClass('extra');
  });
});
