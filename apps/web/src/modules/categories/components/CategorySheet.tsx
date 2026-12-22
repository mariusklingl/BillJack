// Create and edit a category in a sheet (SCR-76). The form lives only while the sheet is open.
import {
  CATEGORY_DIRECTIONS,
  CATEGORY_GROUPS,
  type Category,
  type CategoryDirection,
} from '@billjack/contracts';
import { positionFitsDirection } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { isApiError, useApiClient } from '../../../api/index.ts';
import {
  apiErrorNotice,
  applyApiError,
  FormBanner,
  useApiForm,
  type ErrorNotice,
} from '../../../forms/index.ts';
import {
  Banner,
  Button,
  Combobox,
  FormField,
  Input,
  Select,
  Sheet,
  SheetClose,
  SheetContent,
  Switch,
  toast,
  type ComboboxOption,
} from '../../../ui/index.ts';
import { euerPositionsOptions, useSaveCategory } from '../api.ts';
import { categoryText, DIRECTION_MESSAGE, GROUP_MESSAGE } from '../categories.messages.ts';
import {
  categoryFormSchema,
  defaultValues,
  toRequest,
  type CategoryFormValues,
} from '../category-form.ts';
import { euerLineText } from '../category-text.ts';

const FORM_ID = 'category-form';
const KNOWN_FIELDS = [
  'name',
  'description',
  'euerPosition',
  'defaultPrivateSharePct',
] as const satisfies readonly (keyof CategoryFormValues)[];

export type CategorySheetProps = {
  /** The category to edit; without it a new one is created. */
  category?: Category | undefined;
  onClose: () => void;
};

export function CategorySheet({ category, onClose }: CategorySheetProps) {
  const form = useApiForm(categoryFormSchema, defaultValues(category));
  const save = useSaveCategory(category?.id ?? null);
  const client = useApiClient();
  const positions = useQuery(euerPositionsOptions(client));
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const direction: CategoryDirection = useWatch({ control: form.control, name: 'direction' });
  const system = category?.isSystem === true;
  const { errors } = form.formState;

  const options = useMemo<ComboboxOption[]>(() => {
    const listed = (positions.data?.items ?? [])
      .filter((item) => positionFitsDirection(item.key, direction))
      .map((item) => ({
        value: item.key,
        label: item.placement.label,
        meta: euerLineText(item.placement),
      }));
    // The position of a category stays selectable even if the list does not offer it.
    if (
      category?.euerPosition &&
      category.placement &&
      !listed.some((o) => o.value === category.euerPosition)
    ) {
      listed.push({
        value: category.euerPosition,
        label: category.placement.label,
        meta: euerLineText(category.placement),
      });
    }
    return listed;
  }, [positions.data, direction, category]);

  const onValid = async (values: CategoryFormValues) => {
    setNotice(null);
    try {
      await save.mutateAsync(toRequest(values));
      toast({ tone: 'positive', title: categoryText(category ? 'savedToast' : 'createdToast') });
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'CATEGORY_EUER_POSITION_UNKNOWN') {
        form.setError('euerPosition', { type: 'server', message: categoryText('positionUnknown') });
        return;
      }
      if (isApiError(error) && error.code === 'CATEGORY_IN_USE') {
        form.setError('euerPosition', { type: 'server', message: categoryText('positionInUse') });
        return;
      }
      setNotice(applyApiError(form, error, KNOWN_FIELDS) ?? apiErrorNotice(error));
    }
  };

  const submitting = form.formState.isSubmitting;
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={categoryText(category ? 'sheetEditTitle' : 'sheetCreateTitle')}
        footer={
          <>
            <SheetClose asChild>
              <Button variant="secondary" disabled={submitting}>
                {categoryText('cancel')}
              </Button>
            </SheetClose>
            <Button
              variant="primary"
              type="submit"
              form={FORM_ID}
              shortcut="⌘↵"
              loading={submitting}
              data-sheet-main
            >
              {categoryText('save')}
            </Button>
          </>
        }
      >
        <form
          id={FORM_ID}
          noValidate
          className="m-0 flex flex-col gap-4"
          onSubmit={(event) => {
            void form.handleSubmit(onValid)(event);
          }}
        >
          <FormBanner notice={notice} />
          {system ? (
            <Banner variant="inline" tone="info" title={categoryText('sheetEditSystemHint')} />
          ) : null}
          <FormField label={categoryText('fieldName')} error={errors.name?.message} required>
            <Input autoComplete="off" {...form.register('name')} />
          </FormField>
          <FormField
            label={categoryText('fieldDescription')}
            hint={categoryText('fieldDescriptionHint')}
            error={errors.description?.message}
          >
            <Input multiline autoComplete="off" {...form.register('description')} />
          </FormField>
          <FormField label={categoryText('fieldGroup')}>
            <Controller
              control={form.control}
              name="group"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  options={CATEGORY_GROUPS.map((group) => ({
                    value: group,
                    label: categoryText(GROUP_MESSAGE[group]),
                  }))}
                />
              )}
            />
          </FormField>
          <FormField label={categoryText('fieldDirection')}>
            <Controller
              control={form.control}
              name="direction"
              render={({ field }) => (
                <Select
                  value={field.value}
                  disabled={category !== undefined}
                  onValueChange={(next) => {
                    field.onChange(next);
                    // The position of the other direction does not fit any more.
                    form.setValue('euerPosition', '');
                  }}
                  options={CATEGORY_DIRECTIONS.map((value) => ({
                    value,
                    label: categoryText(DIRECTION_MESSAGE[value]),
                  }))}
                />
              )}
            />
          </FormField>
          {direction === 'neutral' ? (
            <p className="text-body m-0 text-muted">{categoryText('fieldPositionNoneHint')}</p>
          ) : (
            <FormField
              label={categoryText('fieldPosition')}
              hint={categoryText('fieldPositionHint')}
              error={errors.euerPosition?.message}
              required
            >
              <Controller
                control={form.control}
                name="euerPosition"
                render={({ field }) => (
                  <Combobox
                    options={options}
                    value={field.value === '' ? null : field.value}
                    disabled={system}
                    placeholder={categoryText('fieldPositionPlaceholder')}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                )}
              />
            </FormField>
          )}
          <FormField
            label={categoryText('fieldPrivateShare')}
            hint={categoryText('fieldPrivateShareHint')}
            error={errors.defaultPrivateSharePct?.message}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              {...form.register('defaultPrivateSharePct')}
            />
          </FormField>
          <Controller
            control={form.control}
            name="allowsDirect"
            render={({ field }) => (
              <Switch
                layout="between"
                label={categoryText('fieldAllowsDirect')}
                description={categoryText('fieldAllowsDirectText')}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
          <Controller
            control={form.control}
            name="isRecurringDefault"
            render={({ field }) => (
              <Switch
                layout="between"
                label={categoryText('fieldRecurring')}
                description={categoryText('fieldRecurringText')}
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </form>
      </SheetContent>
    </Sheet>
  );
}
