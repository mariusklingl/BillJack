import { z } from 'zod';
import { idSchema, instantSchema, textSchema } from '../common.ts';

// Text templates (SET-05, R-KU-02; screen SCR-72). Reading needs `read`, changing `manage`.
// Texts are plain text. Placeholders are written `{{key}}` with a key of `PLACEHOLDER_KEYS`;
// they are replaced as text, never executed (docs/security.md §6).

export const TEXT_TEMPLATE_KINDS = [
  'invoice_header',
  'invoice_footer',
  'correction_header',
  'correction_footer',
  'mail_invoice',
  'mail_correction',
  'mail_reminder',
  /** The notice of R-KU-02. Exactly one per workspace; it can be reworded, not removed. */
  'small_business_notice',
  /**
   * R-MAHN-01 (§ 286 Abs. 3 BGB): added to the footer of a new invoice to a customer who is no
   * business – without it a consumer is not in default 30 days after the due date.
   */
  'consumer_default_notice',
] as const;
export const textTemplateKindSchema = z.enum(TEXT_TEMPLATE_KINDS);
export type TextTemplateKind = z.infer<typeof textTemplateKindSchema>;

export const MAIL_TEMPLATE_KINDS = ['mail_invoice', 'mail_correction', 'mail_reminder'] as const;

/** The default wording of R-KU-02. */
export const DEFAULT_SMALL_BUSINESS_NOTICE =
  'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).';

/**
 * R-MAHN-01: the default wording of the notice for customers who are no
 * business (neutral, like the other default texts). Used while a workspace has no own text.
 */
export const DEFAULT_CONSUMER_DEFAULT_NOTICE =
  'Wird der Rechnungsbetrag nicht innerhalb von 30 Tagen nach Fälligkeit und Zugang dieser Rechnung bezahlt, tritt ohne weitere Mahnung Verzug ein (§ 286 Abs. 3 BGB).';

/** R-KU-02: the notice must name the paragraph or the regime. */
export function isValidSmallBusinessNotice(text: string): boolean {
  return /§\s*19/.test(text) || /Kleinunternehmer/i.test(text);
}

export const PLACEHOLDER_KEYS = [
  'company.name',
  'company.owner',
  /** The whole greeting from the contact: "Guten Tag Herr Lenz" or "Hallo Mira". */
  'contact.greeting',
  'contact.name',
  'contact.person',
  'contact.number',
  'document.number',
  'document.date',
  'document.subject',
  'document.total',
  'document.service_period',
  'invoice.due_date',
  'invoice.payment_term_days',
  /** On a correction: number and date of the invoice it corrects. */
  'correction.invoice_number',
  'correction.invoice_date',
] as const;
export const placeholderKeySchema = z.enum(PLACEHOLDER_KEYS);
export type PlaceholderKey = z.infer<typeof placeholderKeySchema>;

/** Finds `{{key}}` (spaces inside the braces allowed). Group 1 is the key. Use with `matchAll`. */
export const PLACEHOLDER_PATTERN = /\{\{\s*([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)\s*\}\}/g;

export const textTemplateSchema = z.object({
  id: idSchema,
  kind: textTemplateKindSchema,
  name: z.string(),
  /** Mail templates only. */
  subject: z.string().nullable(),
  body: z.string(),
  /** One default per kind; a new document starts with it. */
  isDefault: z.boolean(),
  updatedAt: instantSchema,
});
export type TextTemplate = z.infer<typeof textTemplateSchema>;

/** `GET /settings/text-templates?kind=` */
export const textTemplatesQuerySchema = z.object({ kind: textTemplateKindSchema.optional() });
export const textTemplatesResponseSchema = z.object({ items: z.array(textTemplateSchema) });

const templateFields = z.object({
  kind: textTemplateKindSchema,
  name: textSchema(120),
  subject: textSchema(200).nullable(),
  body: z.string().trim().min(1).max(5000),
});

const templateRules = (
  value: { kind: TextTemplateKind; subject: string | null; body: string },
  ctx: z.RefinementCtx,
) => {
  const isMail = (MAIL_TEMPLATE_KINDS as readonly string[]).includes(value.kind);
  if (isMail && value.subject === null) {
    ctx.addIssue({ code: 'custom', path: ['subject'], message: 'A mail template needs a subject' });
  }
  if (!isMail && value.subject !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['subject'],
      message: 'Only mail templates have a subject',
    });
  }
  if (value.kind === 'small_business_notice' && !isValidSmallBusinessNotice(value.body)) {
    ctx.addIssue({ code: 'custom', path: ['body'], message: 'R-KU-02: name § 19 or the regime' });
  }
};

/** `POST /settings/text-templates` */
export const createTextTemplateRequestSchema = templateFields.superRefine(templateRules);

/** `PATCH /settings/text-templates/:id` – the whole record; the kind cannot change. */
export const updateTextTemplateRequestSchema = templateFields.superRefine(templateRules);

// `POST /settings/text-templates/:id/make-default` and `DELETE /settings/text-templates/:id`
// take no body. The default of a kind and the small-business notice cannot be deleted
// (`TEXT_TEMPLATE_REQUIRED`).
