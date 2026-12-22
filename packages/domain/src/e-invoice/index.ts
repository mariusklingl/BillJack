// E-invoices – writing XRechnung (INV-20) and reading CII, UBL and the XML of a
// hybrid PDF (RCP-13). Only the API imports this, through its own subpath, so
// the XML parser never reaches the web bundle:
//   import { buildXRechnung, readEInvoice } from '@billjack/domain/e-invoice';
export * from './write/index.ts';
export * from './read/index.ts';
