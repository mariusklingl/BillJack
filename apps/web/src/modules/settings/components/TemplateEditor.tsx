import {
  PLACEHOLDER_KEYS,
  type PlaceholderKey,
  type TextTemplate,
  type TextTemplateKind,
} from '@billjack/contracts';
import { findPlaceholders, resolvePlaceholders } from '@billjack/domain';
import { useEffect, useRef, useState } from 'react';
import { applyApiError, FormBanner, useApiForm, type ErrorNotice } from '../../../forms/index.ts';
import {
  Banner,
  Button,
  FormField,
  Input,
  PlaceholderChip,
  SheetContent,
  SheetSection,
  toast,
} from '../../../ui/index.ts';
import { useSettingsMutation } from '../api.ts';
import {
  isMailKind,
  TEMPLATE_FIELDS,
  templateFormSchema,
  type TemplateFormInput,
} from '../template-form.ts';
import {
  kindText,
  PLACEHOLDER_LABELS,
  PLACEHOLDER_SAMPLES,
  templatesText,
} from '../templates.messages.ts';

const FORM_ID = 'text-template-form';
type Field = 'subject' | 'body';

/** Editor of one text template in a sheet: fields, placeholder chips, preview. */
export function TemplateEditor({
  kind,
  template,
  onDone,
}: {
  kind: TextTemplateKind;
  /** `null`: a new template. */
  template: TextTemplate | null;
  onDone: () => void;
}) {
  const mail = isMailKind(kind);
  const form = useApiForm<TemplateFormInput, TemplateFormInput>(templateFormSchema(kind), {
    name: template?.name ?? '',
    subject: template?.subject ?? '',
    body: template?.body ?? '',
  });
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSettingsMutation(
    (api, values: { id: string | null; body: TemplateFormInput }) => {
      const json = {
        kind,
        name: values.body.name,
        subject: mail ? values.body.subject : null,
        body: values.body.body,
      };
      return values.id ? api.textTemplates.update(values.id, json) : api.textTemplates.create(json);
    },
  );
  const { errors } = form.formState;
  const { setFocus } = form;
  useEffect(() => {
    setFocus('name');
  }, [setFocus]);

  const subjectRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const [lastField, setLastField] = useState<Field>('body');
  const subjectField = form.register('subject');
  const bodyField = form.register('body');

  const body = form.watch('body');
  const subject = form.watch('subject');

  const insert = (key: PlaceholderKey) => {
    const field: Field = mail && lastField === 'subject' ? 'subject' : 'body';
    const element = field === 'subject' ? subjectRef.current : bodyRef.current;
    const current = form.getValues(field);
    const start = element?.selectionStart ?? current.length;
    const end = element?.selectionEnd ?? start;
    const token = `{{${key}}}`;
    form.setValue(field, `${current.slice(0, start)}${token}${current.slice(end)}`, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    });
    const caret = start + token.length;
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(caret, caret);
    });
  };

  const found = findPlaceholders(`${mail ? subject : ''}\n${body}`);
  const unknown = found.filter((item) => !item.known).map((item) => item.key);
  const samples = resolvePlaceholders(body, PLACEHOLDER_SAMPLES);
  const subjectSample = resolvePlaceholders(mail ? subject : '', PLACEHOLDER_SAMPLES);

  const onSubmit = form.handleSubmit(async (values) => {
    setNotice(null);
    try {
      await save.mutateAsync({ id: template?.id ?? null, body: values });
      toast({ tone: 'positive', title: templatesText('saved') });
      onDone();
    } catch (error) {
      setNotice(applyApiError(form, error, TEMPLATE_FIELDS));
    }
  });

  return (
    <SheetContent
      title={templatesText(template ? 'editorEditTitle' : 'editorCreateTitle', {
        kind: kindText(kind),
      })}
      footer={
        <>
          <Button variant="secondary" onClick={onDone}>
            {templatesText('cancel')}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            shortcut="⌘↵"
            data-sheet-main=""
            loading={save.isPending}
          >
            {templatesText('save')}
          </Button>
        </>
      }
    >
      <form
        id={FORM_ID}
        noValidate
        className="m-0 flex flex-col gap-4"
        onSubmit={(event) => {
          void onSubmit(event);
        }}
      >
        <FormBanner notice={notice} />
        {kind === 'small_business_notice' ? (
          <p className="m-0 text-muted">{templatesText('kindNoticeLead')}</p>
        ) : null}
        <FormField
          label={templatesText('fieldName')}
          hint={templatesText('fieldNameHint')}
          error={errors.name?.message}
          required
        >
          <Input autoComplete="off" {...form.register('name')} />
        </FormField>
        {mail ? (
          <FormField label={templatesText('fieldSubject')} error={errors.subject?.message} required>
            <Input
              autoComplete="off"
              {...subjectField}
              ref={(element) => {
                subjectField.ref(element);
                subjectRef.current = element;
              }}
              onFocus={() => {
                setLastField('subject');
              }}
            />
          </FormField>
        ) : null}
        <FormField label={templatesText('fieldBody')} error={errors.body?.message} required>
          <Input
            multiline
            rows={8}
            {...bodyField}
            ref={(element) => {
              bodyField.ref(element);
              bodyRef.current = element;
            }}
            onFocus={() => {
              setLastField('body');
            }}
          />
        </FormField>
        {unknown.length > 0 ? (
          <Banner variant="inline" tone="warning" title={templatesText('unknownTitle')}>
            {templatesText('unknownText', { keys: unknown.map((key) => `{{${key}}}`).join(', ') })}
          </Banner>
        ) : null}
      </form>

      <SheetSection label={templatesText('placeholders')}>
        <p className="text-meta m-0 mb-3 text-muted">{templatesText('placeholdersHint')}</p>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {PLACEHOLDER_KEYS.map((key) => (
            <li key={key}>
              <Button
                variant="quiet"
                size="sm"
                aria-label={templatesText('insertLabel', { name: PLACEHOLDER_LABELS[key] })}
                onClick={() => {
                  insert(key);
                }}
              >
                <PlaceholderChip token={key} label={PLACEHOLDER_LABELS[key]} />
              </Button>
            </li>
          ))}
        </ul>
      </SheetSection>

      <SheetSection label={templatesText('preview')}>
        {mail ? (
          <p className="text-body m-0 mb-2 font-semibold">
            <span className="sr-only">{templatesText('previewSubject')}: </span>
            {subjectSample.text}
          </p>
        ) : null}
        <p className="m-0 whitespace-pre-line">
          {samples.text === '' ? templatesText('previewEmpty') : samples.text}
        </p>
      </SheetSection>
    </SheetContent>
  );
}
