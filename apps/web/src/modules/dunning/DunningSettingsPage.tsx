// Mahnstufen (settings): per level the name, the days after the due date, an optional suggested fee
// (only what the person enters, R-MAHN-01) and the texts with placeholders. Up to five levels; the
// days rise from level to level. Saving replaces all levels.
import { DUNNING_MAX_LEVELS, type DunningLevel } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  MoneyInput,
  Skeleton,
  toast,
} from '../../ui/index.ts';
import { SettingsFrame } from '../settings/public.ts';
import { dunningSettingsOptions, useSaveDunningSettings } from './api.ts';
import { dunningText } from './dunning.messages.ts';

const renumber = (levels: readonly DunningLevel[]): DunningLevel[] =>
  levels.map((level, index) => ({ ...level, level: index + 1 }));

const rising = (levels: readonly DunningLevel[]): boolean =>
  levels.every((level, index) => {
    const before = levels[index - 1];
    return before === undefined || level.daysAfterDue > before.daysAfterDue;
  });

function LevelCard({
  level,
  readOnly,
  removable,
  onChange,
  onRemove,
}: {
  level: DunningLevel;
  readOnly: boolean;
  removable: boolean;
  onChange: (next: DunningLevel) => void;
  onRemove: () => void;
}) {
  const set = (patch: Partial<DunningLevel>) => {
    onChange({ ...level, ...patch });
  };
  return (
    <Card
      title={dunningText('levelTitle', { level: level.level })}
      {...(removable && !readOnly
        ? {
            footer: (
              <Button variant="quiet" size="sm" icon={Trash2} onClick={onRemove}>
                {dunningText('removeLevel')}
              </Button>
            ),
          }
        : {})}
    >
      <Card.Section>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-4">
            <FormField label={dunningText('fieldName')} required>
              <Input
                value={level.name}
                readOnly={readOnly}
                maxLength={60}
                onChange={(event) => {
                  set({ name: event.target.value });
                }}
              />
            </FormField>
            <FormField label={dunningText('fieldDays')} required>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                value={String(level.daysAfterDue)}
                readOnly={readOnly}
                onChange={(event) => {
                  const days = Number.parseInt(event.target.value, 10);
                  set({ daysAfterDue: Number.isNaN(days) ? 0 : days });
                }}
              />
            </FormField>
            <FormField label={dunningText('fieldDefaultFee')} hint={dunningText('defaultFeeHint')}>
              <MoneyInput
                value={level.feeCents}
                readOnly={readOnly}
                onValueChange={(cents) => {
                  set({ feeCents: cents });
                }}
              />
            </FormField>
          </div>
          <FormField label={dunningText('fieldLetter')} hint={dunningText('letterHint')}>
            <Input
              multiline="auto"
              value={level.letterText}
              readOnly={readOnly}
              onChange={(event) => {
                set({ letterText: event.target.value });
              }}
            />
          </FormField>
          <FormField label={dunningText('fieldSubject')}>
            <Input
              value={level.subject}
              readOnly={readOnly}
              onChange={(event) => {
                set({ subject: event.target.value });
              }}
            />
          </FormField>
          <FormField label={dunningText('fieldMailBody')}>
            <Input
              multiline="auto"
              value={level.mailBody}
              readOnly={readOnly}
              onChange={(event) => {
                set({ mailBody: event.target.value });
              }}
            />
          </FormField>
        </div>
      </Card.Section>
    </Card>
  );
}

function Editor({ initial, isDefault }: { initial: readonly DunningLevel[]; isDefault: boolean }) {
  const canManage = useCan('manage');
  const save = useSaveDunningSettings();
  const [levels, setLevels] = useState<DunningLevel[]>(() => [...initial]);
  const ordered = rising(levels);

  const submit = async () => {
    try {
      const saved = await save.mutateAsync(levels);
      setLevels([...saved.levels]);
      toast({ tone: 'positive', title: dunningText('saved') });
    } catch {
      toast({ tone: 'critical', title: dunningText('saveFailed') });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {!canManage ? (
        <Banner variant="inline" tone="info" title={dunningText('readOnlyBanner')} />
      ) : isDefault ? (
        <Banner variant="inline" tone="info" title={dunningText('defaultsBanner')} />
      ) : null}
      {levels.map((level, index) => (
        <LevelCard
          key={level.level}
          level={level}
          readOnly={!canManage}
          removable={levels.length > 1}
          onChange={(next) => {
            setLevels(levels.map((entry, at) => (at === index ? next : entry)));
          }}
          onRemove={() => {
            setLevels(renumber(levels.filter((_, at) => at !== index)));
          }}
        />
      ))}
      {!ordered ? (
        <Banner variant="inline" tone="warning" title={dunningText('daysOrder')} />
      ) : null}
      {canManage ? (
        <div className="flex flex-wrap justify-between gap-3">
          <Button
            variant="secondary"
            icon={Plus}
            disabled={levels.length >= DUNNING_MAX_LEVELS}
            onClick={() => {
              const last = levels.at(-1);
              setLevels(
                renumber([
                  ...levels,
                  {
                    level: levels.length + 1,
                    name: '',
                    daysAfterDue: (last?.daysAfterDue ?? 0) + 14,
                    subject: last?.subject ?? '',
                    letterText: last?.letterText ?? '',
                    mailBody: last?.mailBody ?? '',
                    feeCents: null,
                  },
                ]),
              );
            }}
          >
            {dunningText('addLevel')}
          </Button>
          <Button
            variant="primary"
            loading={save.isPending}
            disabled={!ordered}
            onClick={() => {
              void submit();
            }}
          >
            {dunningText('save')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function DunningSettingsPage() {
  const client = useApiClient();
  const query = useQuery(dunningSettingsOptions(client));
  return (
    <SettingsFrame title={dunningText('settingsTitle')} lead={dunningText('settingsLead')}>
      {query.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton width="60%" />
          <Skeleton width="80%" />
        </div>
      ) : query.isError ? (
        <EmptyState
          kind="error"
          title={dunningText('errorTitle')}
          description={dunningText('errorText')}
        />
      ) : (
        <Editor initial={query.data.levels} isDefault={query.data.isDefault} />
      )}
    </SettingsFrame>
  );
}
