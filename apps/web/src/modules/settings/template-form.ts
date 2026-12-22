// The form of a text template: the contract's limits with German messages.
import {
  isValidSmallBusinessNotice,
  MAIL_TEMPLATE_KINDS,
  type TextTemplateKind,
} from '@billjack/contracts';
import { z } from 'zod';
import { formText } from '../../i18n/forms.ts';
import { templatesText } from './templates.messages.ts';

export const isMailKind = (kind: TextTemplateKind): boolean =>
  (MAIL_TEMPLATE_KINDS as readonly string[]).includes(kind);

const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1, { error: () => formText('required') })
    .max(max, { error: () => formText('tooLong') });

/** `kind` decides whether the subject is needed and whether R-KU-02 applies. */
export const templateFormSchema = (kind: TextTemplateKind) =>
  z.object({
    name: text(120),
    subject: isMailKind(kind) ? text(200) : z.string().trim().max(0),
    body: text(5000).refine(
      (body) => kind !== 'small_business_notice' || isValidSmallBusinessNotice(body),
      {
        error: () => templatesText('noticeInvalid'),
      },
    ),
  });

export type TemplateFormInput = { name: string; subject: string; body: string };
export const TEMPLATE_FIELDS = ['name', 'subject', 'body'] as const;
