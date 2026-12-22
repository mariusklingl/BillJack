import { createContext, useContext } from 'react';

/** What a FormField tells the control inside it. */
export type FormFieldContextValue = {
  /** `id` of the control (the label's `for`). */
  readonly id: string;
  /** Ids of the hint, error and warning texts, for `aria-describedby`. */
  readonly describedBy: string | undefined;
  /** An error is shown: the control gets `aria-invalid`. A warning never does. */
  readonly invalid: boolean;
  readonly warning: boolean;
  readonly required: boolean;
  readonly disabled: boolean;
  readonly size: 'md' | 'sm';
};

export const FormFieldContext = createContext<FormFieldContextValue | null>(null);

type ControlProps = {
  id?: string | undefined;
  'aria-describedby'?: string | undefined;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling' | undefined;
  required?: boolean | undefined;
  disabled?: boolean | undefined;
  invalid?: boolean | undefined;
  warning?: boolean | undefined;
  size?: 'md' | 'sm' | undefined;
};

/**
 * Merges what the FormField around a control knows with the control's own props. Own props win;
 * `aria-describedby` is joined. Controls call this once and spread the result on the native element.
 */
export function useFormFieldControl(own: ControlProps) {
  const field = useContext(FormFieldContext);
  const describedBy = [own['aria-describedby'], field?.describedBy].filter(Boolean).join(' ');
  return {
    id: own.id ?? field?.id,
    describedBy: describedBy || undefined,
    invalid:
      own.invalid ??
      (own['aria-invalid'] === true || own['aria-invalid'] === 'true' ? true : undefined) ??
      field?.invalid ??
      false,
    warning: own.warning ?? field?.warning ?? false,
    required: own.required ?? field?.required,
    disabled: own.disabled ?? field?.disabled,
    size: own.size ?? field?.size ?? 'md',
  };
}
