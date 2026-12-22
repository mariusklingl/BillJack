// KI-Belegerkennung: the provider key of the workspace, the model, an
// optional address, the switches and the monthly limit. The key goes in once and is never shown
// again (only its last four characters); switching on asks for the agreement to the transfer of
// data – once per address – and says exactly what is sent. Owners only.
import {
  aiBaseUrlRejectedErrorDetailsSchema,
  aiBaseUrlSchema,
  aiApiKeySchema,
  MAX_AI_MONTHLY_CALL_LIMIT,
  type AiCapability,
  type AiModel,
  type AiSettings,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { CircleCheck, KeyRound, PlugZap, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { isApiError, useApiClient } from '../../../api/index.ts';
import {
  Banner,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  FormSection,
  Input,
  Select,
  Switch,
  toast,
} from '../../../ui/index.ts';
import { aiFailureText } from '../../ai/public.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { aiSettingsText } from './ai-settings.messages.ts';
import {
  aiSettingsOptions,
  useRemoveAiKey,
  useSaveAiSettings,
  useSetAiKey,
  useTestAiConnection,
} from './api.ts';

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });

const MODEL_OPTIONS: { value: AiModel; label: string }[] = [
  { value: 'claude-opus-5-5', label: aiSettingsText('modelOpus') },
  { value: 'claude-sonnet-5-5', label: aiSettingsText('modelSonnet') },
  { value: 'claude-haiku-5-5', label: aiSettingsText('modelHaiku') },
];

/**
 * The capabilities this page switches. The others (categorizing bank lines, ranking candidates,
 * mail texts) are kept as stored until their screens use them.
 */
const SHOWN: readonly AiCapability[] = ['receipt_extraction'];

export function AiSettingsPage() {
  const client = useApiClient();
  const query = useQuery(aiSettingsOptions(client));
  return (
    <SettingsFrame title={aiSettingsText('title')} lead={aiSettingsText('lead')}>
      <QueryBoundary query={query} what={aiSettingsText('loading')}>
        {(settings) => (
          <div className="flex flex-col gap-6">
            <StatusBanner settings={settings} />
            <KeySection settings={settings} />
            {/* Saved settings start the form anew. */}
            <OptionsForm key={settings.updatedAt ?? 'new'} settings={settings} />
          </div>
        )}
      </QueryBoundary>
    </SettingsFrame>
  );
}

function StatusBanner({ settings }: { settings: AiSettings }) {
  if (!settings.hasKey) {
    return (
      <Banner variant="inline" tone="info" title={aiSettingsText('statusNoKey')}>
        {aiSettingsText('statusNoKeyText')}
      </Banner>
    );
  }
  if (settings.verifiedAt === null) {
    return (
      <Banner variant="inline" tone="warning" title={aiSettingsText('statusUntested')}>
        {aiSettingsText('statusUntestedText')}
      </Banner>
    );
  }
  return (
    <Banner
      variant="inline"
      tone="info"
      title={aiSettingsText('statusVerified', {
        date: when.format(new Date(settings.verifiedAt)),
      })}
    >
      {aiSettingsText('statusVerifiedText')}
    </Banner>
  );
}

const failed = () => {
  toast({
    tone: 'critical',
    title: aiSettingsText('failed'),
    description: aiSettingsText('failedText'),
  });
};

function KeySection({ settings }: { settings: AiSettings }) {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const store = useSetAiKey();
  const remove = useRemoveAiKey();
  const test = useTestAiConnection();

  const save = () => {
    const parsed = aiApiKeySchema.safeParse(key);
    if (!parsed.success) {
      setError(key.trim() === '' ? aiSettingsText('keyRequired') : aiSettingsText('keyInvalid'));
      return;
    }
    setError(null);
    store.mutate(parsed.data, {
      onSuccess: () => {
        setKey('');
        toast({
          tone: 'positive',
          title: aiSettingsText('keySaved'),
          description: aiSettingsText('keySavedText'),
        });
      },
      onError: failed,
    });
  };

  const runTest = () => {
    test.mutate(undefined, {
      onSuccess: (result) => {
        if (result.ok) {
          toast({
            tone: 'positive',
            title: aiSettingsText('testOk'),
            description: aiSettingsText('testOkText'),
          });
        } else {
          toast({
            tone: 'critical',
            title: aiSettingsText('testFailed'),
            description: aiFailureText(result.failure ?? 'unknown'),
          });
        }
      },
      onError: failed,
    });
  };

  return (
    <FormSection
      variant="settings"
      title={aiSettingsText('keyTitle')}
      description={aiSettingsText('keyDescription')}
      footer={
        <>
          {settings.hasKey ? (
            <>
              <Button
                variant="quiet"
                icon={Trash2}
                loading={remove.isPending}
                onClick={() => {
                  remove.mutate(undefined, {
                    onSuccess: () => {
                      toast({
                        tone: 'info',
                        title: aiSettingsText('keyRemoved'),
                        description: aiSettingsText('keyRemovedText'),
                      });
                    },
                    onError: failed,
                  });
                }}
              >
                {aiSettingsText('keyRemove')}
              </Button>
              <Button variant="secondary" icon={PlugZap} loading={test.isPending} onClick={runTest}>
                {aiSettingsText('test')}
              </Button>
            </>
          ) : null}
          <Button variant="primary" icon={KeyRound} loading={store.isPending} onClick={save}>
            {aiSettingsText('keySave')}
          </Button>
        </>
      }
    >
      <FormField
        label={aiSettingsText('keyLabel')}
        hint={
          settings.keyLast4 !== null
            ? aiSettingsText('keyStored', { last4: settings.keyLast4 })
            : aiSettingsText('keyNew')
        }
        {...(error === null ? {} : { error })}
        required={!settings.hasKey}
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
          }}
        />
      </FormField>
    </FormSection>
  );
}

type Draft = {
  model: AiModel;
  baseUrl: string;
  receiptExtraction: boolean;
  limit: string;
};

const draftOf = (settings: AiSettings): Draft => ({
  model: settings.model,
  baseUrl: settings.baseUrl ?? '',
  receiptExtraction: settings.enabledCapabilities.includes('receipt_extraction'),
  limit: String(settings.monthlyCallLimit),
});

function OptionsForm({ settings }: { settings: AiSettings }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(settings));
  const [errors, setErrors] = useState<{ baseUrl?: string; limit?: string }>({});
  const [asking, setAsking] = useState(false);
  const save = useSaveAiSettings();

  const baseUrl = draft.baseUrl.trim() === '' ? null : draft.baseUrl.trim();
  const enabled: AiCapability[] = [
    ...settings.enabledCapabilities.filter((capability) => !SHOWN.includes(capability)),
    ...(draft.receiptExtraction ? (['receipt_extraction'] as const) : []),
  ];
  const needsConsent =
    enabled.length > 0 && (settings.consentGivenAt === null || baseUrl !== settings.baseUrl);

  const submit = (acceptDataTransfer: boolean) => {
    const problems: { baseUrl?: string; limit?: string } = {};
    if (baseUrl !== null && !aiBaseUrlSchema.safeParse(baseUrl).success) {
      problems.baseUrl = aiSettingsText('baseUrlInvalid');
    }
    const limit = Number(draft.limit);
    if (!/^\d+$/.test(draft.limit.trim()) || limit > MAX_AI_MONTHLY_CALL_LIMIT) {
      problems.limit = aiSettingsText('limitInvalid');
    }
    setErrors(problems);
    if (Object.keys(problems).length > 0) return;
    if (needsConsent && !acceptDataTransfer) {
      setAsking(true);
      return;
    }
    save.mutate(
      {
        model: draft.model,
        baseUrl,
        enabledCapabilities: enabled,
        monthlyCallLimit: limit,
        acceptDataTransfer,
      },
      {
        onSuccess: () => {
          setAsking(false);
          toast({ tone: 'positive', title: aiSettingsText('saved') });
        },
        onError: (error) => {
          setAsking(false);
          if (isApiError(error) && error.code === 'AI_BASE_URL_REJECTED') {
            const details = aiBaseUrlRejectedErrorDetailsSchema.safeParse(error.details);
            setErrors({
              baseUrl: aiSettingsText('baseUrlRejected', {
                text: aiFailureText(details.success ? details.data.failure : 'unknown'),
              }),
            });
            return;
          }
          if (isApiError(error) && error.code === 'AI_CONSENT_REQUIRED') {
            setAsking(true);
            return;
          }
          failed();
        },
      },
    );
  };

  return (
    <form
      noValidate
      aria-label={aiSettingsText('modelTitle')}
      className="m-0 flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <FormSection
        variant="settings"
        title={aiSettingsText('modelTitle')}
        description={aiSettingsText('modelDescription')}
      >
        <FormField label={aiSettingsText('model')}>
          <Select
            options={MODEL_OPTIONS}
            value={draft.model}
            onValueChange={(value) => {
              setDraft((current) => ({ ...current, model: value as AiModel }));
            }}
          />
        </FormField>
        <FormField
          label={aiSettingsText('baseUrl')}
          hint={aiSettingsText('baseUrlHint')}
          {...(errors.baseUrl === undefined ? {} : { error: errors.baseUrl })}
        >
          <Input
            type="url"
            spellCheck={false}
            autoComplete="off"
            value={draft.baseUrl}
            onChange={(event) => {
              setDraft((current) => ({ ...current, baseUrl: event.target.value }));
            }}
          />
        </FormField>
      </FormSection>

      <FormSection
        variant="settings"
        title={aiSettingsText('featuresTitle')}
        description={aiSettingsText('featuresDescription')}
        footer={
          <Button type="submit" variant="primary" icon={CircleCheck} loading={save.isPending}>
            {aiSettingsText('save')}
          </Button>
        }
      >
        <Switch
          layout="between"
          label={aiSettingsText('receiptExtraction')}
          description={aiSettingsText('receiptExtractionHint')}
          checked={draft.receiptExtraction}
          onCheckedChange={(checked) => {
            setDraft((current) => ({ ...current, receiptExtraction: checked }));
          }}
        />
        <FormField
          label={aiSettingsText('limit')}
          hint={`${aiSettingsText('limitHint')} ${aiSettingsText('usage', {
            calls: String(settings.usage.calls),
            limit: String(settings.monthlyCallLimit),
          })}`}
          {...(errors.limit === undefined ? {} : { error: errors.limit })}
        >
          <Input
            type="text"
            inputMode="numeric"
            value={draft.limit}
            onChange={(event) => {
              setDraft((current) => ({ ...current, limit: event.target.value }));
            }}
          />
        </FormField>
      </FormSection>

      {asking ? (
        <Dialog open onOpenChange={(open) => !open && !save.isPending && setAsking(false)}>
          <DialogContent
            busy={save.isPending}
            title={aiSettingsText('consentTitle')}
            description={aiSettingsText('consentText', {
              target: baseUrl ?? aiSettingsText('consentProvider'),
            })}
            footer={
              <DialogFooter
                confirm={{
                  label: aiSettingsText('consentConfirm'),
                  loading: save.isPending,
                  onClick: () => {
                    submit(true);
                  },
                }}
              />
            }
          >
            <div className="flex flex-col gap-3 text-body">
              <ul className="m-0 flex list-disc flex-col gap-1 ps-5">
                <li>{aiSettingsText('consentFiles')}</li>
                <li>{aiSettingsText('consentCategories')}</li>
              </ul>
              <p className="m-0 text-muted">{aiSettingsText('consentNot')}</p>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </form>
  );
}
