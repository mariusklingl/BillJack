import { formText } from '../i18n/forms.ts';

/** What zod hands to an `error` callback: only the parts we read. */
export type ZodIssueLike = {
  readonly code: string;
  readonly path?: readonly PropertyKey[];
  readonly origin?: string;
  readonly format?: string;
  readonly minimum?: unknown;
  readonly maximum?: unknown;
  readonly input?: unknown;
};

const PASSWORD_FIELDS = new Set(['newPassword', 'password']);
const CODE_FIELDS = new Set(['code']);

function fieldOf(issue: ZodIssueLike): string {
  const last = issue.path?.[issue.path.length - 1];
  return typeof last === 'string' ? last : '';
}

/**
 * German text for a validation problem of a contract schema (the default texts of zod are
 * English and say "Invalid input"). The message says what to do (10-formulare.md).
 * Passed to `useApiForm`; the value typed is never part of an issue (no `reportInput`).
 */
export function issueMessage(issue: ZodIssueLike): string {
  const field = fieldOf(issue);
  if (issue.code === 'invalid_type') return formText('required');
  if (issue.code === 'too_big') return formText('tooLong');
  if (issue.code === 'too_small') {
    if (issue.minimum === 1) return formText('required');
    if (field === 'newPassword') return formText('passwordTooShort');
    if (field === 'password') return formText('passwordTooShort');
    return formText('invalidField');
  }
  if (issue.code === 'invalid_format') {
    if (issue.format === 'email') return formText('invalidEmail');
    if (CODE_FIELDS.has(field)) return formText('invalidCode');
    return formText('invalidField');
  }
  if (issue.code === 'custom') {
    return field === 'repeat' ? formText('passwordMismatch') : formText('invalidField');
  }
  if (PASSWORD_FIELDS.has(field)) return formText('passwordTooShort');
  return formText('invalidField');
}
