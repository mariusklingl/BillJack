// What repeats on every page: fold marks, draft stamp, running header, page number and footer.
import type { ReactElement } from 'react';
import type { DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import { text, view } from '../elements.ts';
import { formatIban, present } from '../format.ts';
import {
  COLORS,
  CONTENT_WIDTH_MM,
  FOLD_MARKS_MM,
  MARGIN,
  mm,
  PUNCH_MARK_MM,
  SIZES,
} from '../geometry.ts';
import { documentTitle, TEXT } from '../text.ts';

export function foldMarks(): ReactElement[] {
  const mark = (top: number, length: number) =>
    view({
      fixed: true,
      style: {
        position: 'absolute',
        top: mm(top),
        left: mm(5),
        width: mm(length),
        height: 0,
        borderTopWidth: 0.6,
        borderTopColor: COLORS.mark,
      },
    });
  return [...FOLD_MARKS_MM.map((top) => mark(top, 5)), mark(PUNCH_MARK_MM, 8)];
}

/** "Entwurf" as a pale diagonal stamp behind the content and as a label in the top corner. */
export function draftStamp(): ReactElement[] {
  return [
    view(
      {
        fixed: true,
        style: {
          position: 'absolute',
          top: mm(125),
          left: mm(MARGIN.leftMm),
          width: mm(CONTENT_WIDTH_MM),
          alignItems: 'center',
          transform: 'rotate(-35deg)',
        },
      },
      text({ style: { fontSize: 96, fontWeight: 600, color: COLORS.watermark } }, TEXT.draft),
    ),
    view(
      {
        fixed: true,
        style: {
          position: 'absolute',
          top: mm(12),
          right: mm(MARGIN.rightMm),
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderWidth: 1,
          borderColor: COLORS.muted,
        },
      },
      text({ style: { fontSize: SIZES.info, fontWeight: 600, color: COLORS.muted } }, TEXT.draft),
    ),
  ];
}

/** Small line above the text on pages two and following. */
export function runningHeader(
  document: DocumentSnapshot,
  title: string = documentTitle(document),
): ReactElement {
  return view({
    fixed: true,
    style: {
      position: 'absolute',
      top: mm(14),
      left: mm(MARGIN.leftMm),
      width: mm(CONTENT_WIDTH_MM),
    },
    render: ({ pageNumber }) =>
      pageNumber < 2
        ? null
        : view(
            {
              style: {
                flexDirection: 'row',
                justifyContent: 'space-between',
                paddingBottom: 2,
                borderBottomWidth: 0.5,
                borderBottomColor: COLORS.line,
                fontSize: SIZES.info,
                color: COLORS.muted,
              },
            },
            text({}, title),
            text({}, document.issuer.name),
          ),
  });
}

function footerColumns(document: DocumentSnapshot, layout: DocumentLayout): string[][] {
  const { issuer } = document;
  const columns: string[][] = [];
  if (layout.footerCompany) {
    columns.push(
      present([
        issuer.name,
        issuer.nameAddition,
        issuer.owner ? TEXT.owner(issuer.owner) : null,
        ...issuer.addressLines,
        issuer.taxNumber ? TEXT.taxNumber(issuer.taxNumber) : null,
        issuer.vatId ? TEXT.vatId(issuer.vatId) : null,
      ]),
    );
  }
  if (layout.footerContact) {
    columns.push(
      present([
        issuer.phone ? TEXT.phone(issuer.phone) : null,
        issuer.email ? TEXT.email(issuer.email) : null,
        issuer.website ? TEXT.website(issuer.website) : null,
      ]),
    );
  }
  if (layout.footerBank && issuer.bank) {
    columns.push(
      present([
        issuer.bank.bankName,
        TEXT.iban(formatIban(issuer.bank.iban)),
        issuer.bank.bic ? TEXT.bic(issuer.bank.bic) : null,
        TEXT.holder(issuer.bank.holder),
      ]),
    );
  }
  return columns.filter((column) => column.length > 0);
}

/** Page number and footer columns, glued to the bottom edge. */
export function pageFooter(document: DocumentSnapshot, layout: DocumentLayout): ReactElement {
  const columns = footerColumns(document, layout);
  return view(
    {
      fixed: true,
      style: {
        position: 'absolute',
        bottom: mm(9),
        left: mm(MARGIN.leftMm),
        width: mm(CONTENT_WIDTH_MM),
      },
    },
    text({
      style: { textAlign: 'right', fontSize: SIZES.small, color: COLORS.muted, marginBottom: 3 },
      render: ({ pageNumber, totalPages }) =>
        totalPages > 1 ? TEXT.page(pageNumber, totalPages) : '\u00a0',
    }),
    columns.length > 0
      ? view(
          {
            style: {
              flexDirection: 'row',
              gap: 10,
              paddingTop: 4,
              borderTopWidth: 0.5,
              borderTopColor: COLORS.line,
              fontSize: SIZES.small,
              color: COLORS.muted,
            },
          },
          ...columns.map((lines) =>
            view({ style: { flex: 1 } }, ...lines.map((line) => text({}, line))),
          ),
        )
      : null,
  );
}
