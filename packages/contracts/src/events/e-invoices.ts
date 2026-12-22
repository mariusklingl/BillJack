import { z } from 'zod';
import { idSchema } from '../common.ts';
import { E_INVOICE_FORMATS } from '../e-invoices.ts';
import { defineEvent } from './define.ts';

// Events of the e-invoice (INV-20). No names, numbers or texts.

/** The XML of a finalized invoice was written once and stored. */
export const EInvoiceCreated = defineEvent(
  'invoice.e_invoice_created',
  1,
  z.object({
    eInvoiceId: idSchema,
    invoiceId: idSchema,
    format: z.enum(E_INVOICE_FORMATS),
    fileId: idSchema,
  }),
);
