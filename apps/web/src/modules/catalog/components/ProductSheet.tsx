// Create and edit a product in a sheet (SCR-63). The form lives only while the sheet is open.
import { DEFAULT_UNITS, type Product } from '@billjack/contracts';
import { Archive, ArchiveRestore } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Controller } from 'react-hook-form';
import { isApiError } from '../../../api/index.ts';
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
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  FormSection,
  Input,
  MoneyInput,
  SegmentedControl,
  Sheet,
  SheetClose,
  SheetContent,
  toast,
} from '../../../ui/index.ts';
import { useArchiveProduct, useSaveProduct } from '../api.ts';
import { catalogText } from '../catalog.messages.ts';
import { useUnitsQuery } from '../../settings/public.ts';
import {
  defaultValues,
  productFormSchema,
  toRequest,
  type ProductFormValues,
} from '../product-form.ts';

const FORM_ID = 'product-form';

const KNOWN_FIELDS = [
  'name',
  'number',
  'description',
  'unit',
  'priceCents',
  'internalNote',
] as const satisfies readonly (keyof ProductFormValues)[];

export type ProductSheetProps = {
  /** The product to edit; without it a new one is created. */
  product?: Product | undefined;
  /** Prefills the name of a new product (from a search without a hit). */
  initialName?: string | undefined;
  onClose: () => void;
  onSaved?: ((product: Product) => void) | undefined;
};

export function ProductSheet({ product, initialName, onClose, onSaved }: ProductSheetProps) {
  const form = useApiForm(productFormSchema, defaultValues(product, initialName));
  const save = useSaveProduct(product?.id ?? null);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  // Field problems found before sending: the first field takes the focus, so no focus jump here.
  const [summary, setSummary] = useState<string | null>(null);
  const { errors } = form.formState;

  const onValid = async (values: ProductFormValues) => {
    setNotice(null);
    setSummary(null);
    try {
      const saved = await save.mutateAsync(toRequest(values, product ? 'update' : 'create'));
      toast({ tone: 'positive', title: catalogText(product ? 'saved' : 'created') });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      if (isApiError(error) && error.code === 'PRODUCT_NUMBER_TAKEN') {
        form.setError('number', { type: 'server', message: catalogText('numberTaken') });
        form.setFocus('number');
        return;
      }
      setNotice(applyApiError(form, error, KNOWN_FIELDS) ?? apiErrorNotice(error));
    }
  };

  const onInvalid = (invalid: object) => {
    const count = Object.keys(invalid).length;
    setNotice(null);
    setSummary(catalogText('formErrors', { count: Math.max(count, 1) }));
  };

  const submitting = form.formState.isSubmitting;
  const title = product ? catalogText('sheetEditTitle') : catalogText('sheetCreateTitle');
  const meta = product
    ? product.number
      ? catalogText('sheetEditMeta', { number: product.number, name: product.name })
      : catalogText('sheetEditMetaNoNumber', { name: product.name })
    : undefined;

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        title={title}
        meta={meta}
        footerStart={product ? <ArchiveAction product={product} onDone={onClose} /> : undefined}
        footer={
          <>
            <SheetClose asChild>
              <Button variant="secondary" disabled={submitting}>
                {catalogText('cancel')}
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
              {product ? catalogText('save') : catalogText('createSubmit')}
            </Button>
          </>
        }
      >
        <form
          id={FORM_ID}
          noValidate
          className="m-0 flex flex-col"
          onSubmit={(event) => {
            void form.handleSubmit(onValid, onInvalid)(event);
          }}
        >
          {summary ? <Banner variant="inline" tone="critical" title={summary} /> : null}
          <FormBanner notice={notice} />
          <FormSection
            title={catalogText('sectionDetails')}
            aside={catalogText('requiredHint')}
            columns="2"
          >
            <FormField
              label={catalogText('nameLabel')}
              required
              error={errors.name?.message}
              className="col-span-full"
            >
              <Input {...form.register('name')} />
            </FormField>
            <FormField
              label={catalogText('numberLabel')}
              hint={product ? catalogText('numberHintEdit') : catalogText('numberHintCreate')}
              error={errors.number?.message}
              className="col-span-full"
            >
              <Input {...form.register('number')} />
            </FormField>
            <FormField
              label={catalogText('descriptionLabel')}
              hint={catalogText('descriptionHint')}
              error={errors.description?.message}
              className="col-span-full"
            >
              <Input multiline="auto" {...form.register('description')} />
            </FormField>
            <FormField label={catalogText('kindLabel')} className="col-span-full">
              <Controller
                control={form.control}
                name="kind"
                render={({ field }) => (
                  <SegmentedControl
                    aria-label={catalogText('kindLabel')}
                    value={field.value}
                    onValueChange={field.onChange}
                    items={[
                      { value: 'service', label: catalogText('kindService') },
                      { value: 'article', label: catalogText('kindArticle') },
                    ]}
                  />
                )}
              />
            </FormField>
          </FormSection>
          <FormSection title={catalogText('sectionPrice')} columns="2">
            <Controller
              control={form.control}
              name="unit"
              render={({ field }) => (
                <FormField
                  label={catalogText('unitLabel')}
                  hint={catalogText('unitHint')}
                  error={errors.unit?.message}
                >
                  <UnitField value={field.value} onChange={field.onChange} />
                </FormField>
              )}
            />
            <Controller
              control={form.control}
              name="priceCents"
              render={({ field }) => (
                <FormField
                  label={catalogText('priceLabel')}
                  hint={
                    product
                      ? `${catalogText('priceHint')} · ${catalogText('priceChangeHint')}`
                      : catalogText('priceHint')
                  }
                  required
                  error={errors.priceCents?.message}
                >
                  <MoneyInput
                    ref={field.ref}
                    value={field.value}
                    onValueChange={field.onChange}
                    onUnreadableChange={(unreadable) => {
                      if (unreadable) {
                        form.setError('priceCents', {
                          type: 'manual',
                          message: catalogText('badPrice'),
                        });
                      } else {
                        form.clearErrors('priceCents');
                      }
                    }}
                  />
                </FormField>
              )}
            />
          </FormSection>
          <FormSection title={catalogText('sectionNote')}>
            <FormField label={catalogText('noteLabel')} hint={catalogText('noteHint')}>
              <Input multiline="auto" {...form.register('internalNote')} />
            </FormField>
          </FormSection>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/**
 * The unit: the list from the settings (SET-07) with free input. While that list loads or
 * cannot be read, the default units are offered; a unit typed by hand is kept as it is.
 */
function UnitField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const units = useUnitsQuery().data?.items;
  const options = useMemo(() => {
    const labels: string[] = units ? units.map((unit) => unit.label) : [...DEFAULT_UNITS];
    if (value !== '' && !labels.includes(value)) labels.push(value);
    return labels.map((label) => ({ value: label, label }));
  }, [units, value]);
  return (
    <Combobox
      options={options}
      value={value === '' ? null : value}
      placeholder={catalogText('unitPlaceholder')}
      onValueChange={onChange}
      onCreate={onChange}
    />
  );
}

/** Archiving asks first (it hides the product from lists); restoring asks, too, for symmetry. */
function ArchiveAction({ product, onDone }: { product: Product; onDone: () => void }) {
  const archived = product.archivedAt !== null;
  const mutation = useArchiveProduct(product.id);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setFailed(false);
    try {
      await mutation.mutateAsync(!archived);
      toast({ tone: 'positive', title: catalogText(archived ? 'unarchived' : 'archived') });
      setOpen(false);
      onDone();
    } catch {
      setFailed(true);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="secondary"
        icon={archived ? ArchiveRestore : Archive}
        onClick={() => {
          setFailed(false);
          setOpen(true);
        }}
      >
        {catalogText(archived ? 'unarchive' : 'archive')}
      </Button>
      <DialogContent
        busy={mutation.isPending}
        title={catalogText(archived ? 'unarchiveTitle' : 'archiveTitle', { name: product.name })}
        description={catalogText(archived ? 'unarchiveText' : 'archiveText')}
        footer={
          <DialogFooter
            {...(failed ? { note: catalogText('archiveFailed') } : {})}
            confirm={{
              label: catalogText(archived ? 'unarchiveConfirm' : 'archiveConfirm'),
              loading: mutation.isPending,
              onClick: () => {
                void run();
              },
            }}
          />
        }
      />
    </Dialog>
  );
}
