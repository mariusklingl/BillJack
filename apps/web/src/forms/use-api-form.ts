import { zodResolver } from '@hookform/resolvers/zod';
import {
  useForm,
  type DefaultValues,
  type FieldPath,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';
import type { z } from 'zod';
import { isApiError } from '../api/index.ts';
import { apiErrorNotice, type ErrorNotice } from './api-error-text.ts';
import { issueMessage } from './messages.ts';

/**
 * A form with react-hook-form and the zod schema of packages/contracts (or one derived from it).
 * When is checked what (10-formulare.md): nothing while typing, the field on `blur`, after an
 * error at every change, everything on submit – the first invalid field gets the focus.
 */
export function useApiForm<Input extends FieldValues, Output>(
  schema: z.ZodType<Output, Input>,
  defaultValues: DefaultValues<Input>,
): UseFormReturn<Input, undefined, Output> {
  return useForm<Input, undefined, Output>({
    resolver: zodResolver(schema, { error: (issue) => issueMessage(issue) }),
    defaultValues,
    // `onTouched`: first check when the field is left, after that at every change.
    mode: 'onTouched',
    reValidateMode: 'onChange',
    shouldFocusError: true,
  });
}

/**
 * Puts a server answer into the form. Field problems (`VALIDATION_FAILED` with `issues`) go to the
 * fields they name; everything else becomes a notice for the Banner on top of the form.
 * Returns the notice, or `null` when the fields took it all.
 */
export function applyApiError<Input extends FieldValues>(
  form: Pick<UseFormReturn<Input>, 'setError' | 'getFieldState' | 'formState'>,
  error: unknown,
  knownFields: readonly FieldPath<Input>[],
): ErrorNotice | null {
  if (isApiError(error) && error.code === 'VALIDATION_FAILED' && error.issues.length > 0) {
    let placed = 0;
    for (const issue of error.issues) {
      const field = knownFields.find((name) => name === issue.path);
      if (field === undefined) continue;
      // The server's text is English; the field gets the neutral German one.
      form.setError(field, {
        type: 'server',
        message: issueMessage({ code: 'custom', path: [field] }),
      });
      placed += 1;
    }
    if (placed === error.issues.length) return null;
  }
  return apiErrorNotice(error);
}
