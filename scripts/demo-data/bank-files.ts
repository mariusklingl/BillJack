// Invented bank statements for the end-to-end journeys and the demo data: the N26 CSV, a
// CAMT.053 statement (version .02) and a semicolon CSV of "another bank" with its own columns.
// Amounts are integers in cents; they are written as text without any floating point.

export type BankRow = {
  /** `YYYY-MM-DD` */
  date: string;
  /** The other party. */
  name: string;
  iban?: string;
  reference: string;
  /** Positive = money in, negative = money out. */
  cents: number;
  /** A stable bank reference (CAMT only); defaults to a counter. */
  ref?: string;
};

/** `-1234` → `-12.34` */
function decimal(cents: number, separator: '.' | ',' = '.'): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  return `${sign}${String(Math.floor(absolute / 100))}${separator}${String(absolute % 100).padStart(2, '0')}`;
}

const quote = (value: string, delimiter: string): string =>
  value.includes(delimiter) || value.includes('"') || value.includes('\n')
    ? `"${value.replaceAll('"', '""')}"`
    : value;

/** The N26 export: eleven columns, ISO dates, a dot as decimal separator. */
export function n26Csv(rows: readonly BankRow[], accountName = 'Geschäftskonto'): string {
  const header = [
    'Booking Date',
    'Value Date',
    'Partner Name',
    'Partner Iban',
    'Type',
    'Payment Reference',
    'Account Name',
    'Amount (EUR)',
    'Original Amount',
    'Original Currency',
    'Exchange Rate',
  ];
  const lines = rows.map((row) =>
    [
      row.date,
      row.date,
      row.name,
      row.iban ?? '',
      row.cents >= 0 ? 'Credit Transfer' : 'Debit Transfer',
      row.reference,
      accountName,
      decimal(row.cents),
      '',
      '',
      '',
    ]
      .map((cell) => quote(cell, ','))
      .join(','),
  );
  return `${[header.join(','), ...lines].join('\n')}\n`;
}

/** The export of "another bank": semicolon, German dates and decimal comma, three lines on top. */
export function foreignBankCsv(rows: readonly BankRow[], ownIban: string): string {
  const german = (date: string): string =>
    `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;
  const lines = [
    'Umsatzanzeige;Nordlicht Webstudio',
    `Konto:;${ownIban}`,
    '',
    'Buchungstag;Zahlungspartner;Partner-IBAN;Verwendungszweck;Betrag in EUR',
    ...rows.map((row) =>
      [german(row.date), row.name, row.iban ?? '', row.reference, decimal(row.cents, ',')]
        .map((cell) => quote(cell, ';'))
        .join(';'),
    ),
  ];
  return `${lines.join('\n')}\n`;
}

const escapeXml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

export type CamtStatement = {
  messageId: string;
  ownIban: string;
  ownName: string;
  /** `YYYY-MM-DD` first and last day of the statement. */
  from: string;
  to: string;
  openingCents: number;
  rows: readonly BankRow[];
};

/** A CAMT.053.001.02 statement with opening and closing balance. */
export function camt053(statement: CamtStatement): string {
  const closing = statement.rows.reduce((sum, row) => sum + row.cents, statement.openingCents);
  const balance = (code: string, cents: number, date: string): string =>
    `      <Bal>
        <Tp><CdOrPrtry><Cd>${code}</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">${decimal(Math.abs(cents))}</Amt>
        <CdtDbtInd>${cents < 0 ? 'DBIT' : 'CRDT'}</CdtDbtInd>
        <Dt><Dt>${date}</Dt></Dt>
      </Bal>`;
  const entries = statement.rows
    .map((row, index) => {
      const incoming = row.cents >= 0;
      const ref = row.ref ?? `${statement.messageId}-${String(index + 1).padStart(3, '0')}`;
      const party = incoming
        ? `<Dbtr><Nm>${escapeXml(row.name)}</Nm></Dbtr>${row.iban ? `<DbtrAcct><Id><IBAN>${row.iban}</IBAN></Id></DbtrAcct>` : ''}<Cdtr><Nm>${escapeXml(statement.ownName)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${statement.ownIban}</IBAN></Id></CdtrAcct>`
        : `<Dbtr><Nm>${escapeXml(statement.ownName)}</Nm></Dbtr><Cdtr><Nm>${escapeXml(row.name)}</Nm></Cdtr>${row.iban ? `<CdtrAcct><Id><IBAN>${row.iban}</IBAN></Id></CdtrAcct>` : ''}`;
      return `      <Ntry>
        <Amt Ccy="EUR">${decimal(Math.abs(row.cents))}</Amt>
        <CdtDbtInd>${incoming ? 'CRDT' : 'DBIT'}</CdtDbtInd>
        <Sts>BOOK</Sts>
        <BookgDt><Dt>${row.date}</Dt></BookgDt>
        <ValDt><Dt>${row.date}</Dt></ValDt>
        <AcctSvcrRef>${escapeXml(ref)}</AcctSvcrRef>
        <BkTxCd><Domn><Cd>PMNT</Cd><Fmly><Cd>${incoming ? 'RCDT' : 'ICDT'}</Cd><SubFmlyCd>ESCT</SubFmlyCd></Fmly></Domn></BkTxCd>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
            <RltdPties>${party}</RltdPties>
            <RmtInf><Ustrd>${escapeXml(row.reference)}</Ustrd></RmtInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <BkToCstmrStmt>
    <GrpHdr>
      <MsgId>${escapeXml(statement.messageId)}</MsgId>
      <CreDtTm>${statement.to}T06:00:00+01:00</CreDtTm>
    </GrpHdr>
    <Stmt>
      <Id>${escapeXml(statement.messageId)}-1</Id>
      <ElctrncSeqNb>1</ElctrncSeqNb>
      <CreDtTm>${statement.to}T06:00:00+01:00</CreDtTm>
      <FrToDt>
        <FrDtTm>${statement.from}T00:00:00+01:00</FrDtTm>
        <ToDtTm>${statement.to}T23:59:59+01:00</ToDtTm>
      </FrToDt>
      <Acct>
        <Id><IBAN>${statement.ownIban}</IBAN></Id>
        <Ccy>EUR</Ccy>
        <Ownr><Nm>${escapeXml(statement.ownName)}</Nm></Ownr>
      </Acct>
${balance('PRCD', statement.openingCents, statement.from)}
${balance('CLBD', closing, statement.to)}
${entries}
    </Stmt>
  </BkToCstmrStmt>
</Document>
`;
}
