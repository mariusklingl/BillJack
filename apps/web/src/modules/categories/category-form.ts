// The form model of a category: strings the fields can hold, a schema that checks them, and the
// conversion to the request of the API.
import {
  CATEGORY_DIRECTIONS,
  CATEGORY_GROUPS,
  type Category,
  type CreateCategoryRequest,
} from '@billjack/contracts';
import { z } from 'zod';
import { categoryText } from './categories.messages.ts';

export const categoryFormSchema = z
  .object({
    name: z.string().max(120),
    description: z.string().max(1000),
    group: z.enum(CATEGORY_GROUPS),
    direction: z.enum(CATEGORY_DIRECTIONS),
    /** `''` for a neutral category. */
    euerPosition: z.string(),
    allowsDirect: z.boolean(),
    isRecurringDefault: z.boolean(),
    defaultPrivateSharePct: z.string(),
  })
  .superRefine((value, ctx) => {
    if (value.name.trim() === '') {
      ctx.addIssue({ code: 'custom', path: ['name'], message: categoryText('nameRequired') });
    }
    if (value.direction !== 'neutral' && value.euerPosition === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['euerPosition'],
        message: categoryText('positionRequired'),
      });
    }
    const share = Number(value.defaultPrivateSharePct);
    if (
      value.defaultPrivateSharePct.trim() === '' ||
      !Number.isInteger(share) ||
      share < 0 ||
      share > 100
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultPrivateSharePct'],
        message: categoryText('shareInvalid'),
      });
    }
  });

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export function defaultValues(category: Category | undefined): CategoryFormValues {
  return {
    name: category?.name ?? '',
    description: category?.description ?? '',
    group: category?.group ?? 'other',
    direction: category?.direction ?? 'expense',
    euerPosition: category?.euerPosition ?? '',
    allowsDirect: category?.allowsDirect ?? true,
    isRecurringDefault: category?.isRecurringDefault ?? false,
    defaultPrivateSharePct: String(category?.defaultPrivateSharePct ?? 0),
  };
}

export function toRequest(values: CategoryFormValues): CreateCategoryRequest {
  const description = values.description.trim();
  return {
    name: values.name.trim(),
    description: description === '' ? null : description,
    group: values.group,
    direction: values.direction,
    euerPosition: values.direction === 'neutral' ? null : values.euerPosition,
    allowsDirect: values.allowsDirect,
    isRecurringDefault: values.isRecurringDefault,
    defaultPrivateSharePct: Number(values.defaultPrivateSharePct),
  };
}
