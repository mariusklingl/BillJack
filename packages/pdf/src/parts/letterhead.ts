// Letterhead on the first page: the logo (or the company name in the accent colour).
import type { ReactElement } from 'react';
import type { DocumentLayout, DocumentSnapshot } from '@billjack/contracts';
import { image, text, view } from '../elements.ts';
import { COLORS, CONTENT_WIDTH_MM, MARGIN, mm, SIZES } from '../geometry.ts';
import type { PreparedLogo } from '../logo.ts';

const JUSTIFY = { left: 'flex-start', center: 'center', right: 'flex-end' } as const;

export function letterhead(
  document: DocumentSnapshot,
  layout: DocumentLayout,
  logo: PreparedLogo | null,
): ReactElement {
  const content = logo
    ? image(logo, { width: logo.widthPt, height: logo.heightPt })
    : view(
        { style: { alignItems: JUSTIFY[layout.logoPosition] } },
        text(
          { style: { fontSize: SIZES.sender, fontWeight: 600, color: layout.accentColor } },
          document.issuer.name,
        ),
        document.issuer.nameAddition
          ? text(
              { style: { fontSize: SIZES.info, color: COLORS.muted } },
              document.issuer.nameAddition,
            )
          : null,
      );
  return view(
    {
      style: {
        position: 'absolute',
        top: mm(12),
        left: mm(MARGIN.leftMm),
        width: mm(CONTENT_WIDTH_MM),
        flexDirection: 'row',
        justifyContent: JUSTIFY[layout.logoPosition],
      },
    },
    content,
  );
}
