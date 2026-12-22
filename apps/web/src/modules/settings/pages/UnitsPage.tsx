import type { Unit } from '@billjack/contracts';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useCan } from '../../../api/index.ts';
import { FormBanner, apiErrorNotice, type ErrorNotice } from '../../../forms/index.ts';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  FormField,
  IconButton,
  Input,
  Select,
  toast,
} from '../../../ui/index.ts';
import { useCompanyQuery, useSettingsMutation, useUnitsQuery } from '../api.ts';
import { companyRequestFrom } from '../company-request.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { unitsText } from '../units.messages.ts';

const MAX_LABEL = 40;
const MAX_UNITS = 50;
const NONE = '__none__';

type Draft = { key: string; id?: string; label: string };

let counter = 0;
const nextKey = () => {
  counter += 1;
  return `new-${String(counter)}`;
};

const toDraft = (units: readonly Unit[]): Draft[] =>
  units.map((unit) => ({ key: unit.id, id: unit.id, label: unit.label }));

/** One message per row that cannot be saved. */
export function unitErrors(drafts: readonly Draft[]): Map<string, string> {
  const errors = new Map<string, string>();
  const seen = new Set<string>();
  for (const draft of drafts) {
    const label = draft.label.trim();
    if (label === '') errors.set(draft.key, unitsText('errorEmpty'));
    else if (label.length > MAX_LABEL) errors.set(draft.key, unitsText('errorTooLong'));
    else if (seen.has(label.toLowerCase())) errors.set(draft.key, unitsText('errorDuplicate'));
    seen.add(label.toLowerCase());
  }
  return errors;
}

/** Einheiten (SET-07): edit the list in a draft, save it as a whole; choose the default unit. */
export function UnitsPage() {
  const query = useUnitsQuery();
  return (
    <SettingsFrame title={unitsText('title')} lead={unitsText('lead')}>
      <QueryBoundary query={query}>
        {({ items }) => (
          <>
            <UnitsEditor key={String(query.dataUpdatedAt)} units={items} />
            <DefaultUnitCard units={items} />
          </>
        )}
      </QueryBoundary>
    </SettingsFrame>
  );
}

function UnitsEditor({ units }: { units: Unit[] }) {
  const canManage = useCan('manage');
  const [drafts, setDrafts] = useState<Draft[]>(() => toDraft(units));
  const [newLabel, setNewLabel] = useState('');
  const [addError, setAddError] = useState<string | undefined>();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const save = useSettingsMutation((api, items: Draft[]) =>
    api.units.replace({
      items: items.map((item) => ({
        ...(item.id ? { id: item.id } : {}),
        label: item.label.trim(),
      })),
    }),
  );
  const errors = unitErrors(drafts);
  const changed =
    drafts.length !== units.length ||
    drafts.some(
      (draft, index) => draft.id !== units[index]?.id || draft.label !== units[index]?.label,
    );

  const move = (index: number, by: -1 | 1) => {
    setDrafts((current) => {
      const target = index + by;
      const moving = current[index];
      const other = current[target];
      if (!moving || !other) return current;
      const next = [...current];
      next[index] = other;
      next[target] = moving;
      return next;
    });
  };

  const add = () => {
    const label = newLabel.trim();
    const draft = { key: nextKey(), label };
    const problem =
      label === ''
        ? unitsText('errorEmpty')
        : (unitErrors([...drafts, draft]).get(draft.key) ??
          (drafts.length >= MAX_UNITS ? unitsText('errorTooMany') : undefined));
    if (problem) {
      setAddError(problem);
      return;
    }
    setDrafts([...drafts, draft]);
    setNewLabel('');
    setAddError(undefined);
  };

  const submit = () => {
    setNotice(null);
    setShowErrors(true);
    if (errors.size > 0) return;
    save.mutate(drafts, {
      onSuccess: () => {
        toast({ tone: 'positive', title: unitsText('saved') });
      },
      onError: (error) => {
        setNotice(apiErrorNotice(error));
      },
    });
  };

  return (
    <Card title={unitsText('listTitle')}>
      <Card.Section>
        <p className="m-0 text-muted">{unitsText('listDescription')}</p>
        <FormBanner notice={notice} />
        {drafts.length === 0 ? (
          <EmptyState
            size="inline"
            title={unitsText('emptyTitle')}
            description={unitsText('emptyText')}
          />
        ) : (
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {drafts.map((draft, index) => (
              <li key={draft.key} className="flex items-start gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Input
                    value={draft.label}
                    disabled={!canManage}
                    autoComplete="off"
                    aria-label={unitsText('rowLabel', { position: index + 1 })}
                    invalid={showErrors && errors.has(draft.key)}
                    aria-describedby={
                      showErrors && errors.has(draft.key) ? `${draft.key}-error` : undefined
                    }
                    onChange={(event) => {
                      const label = event.target.value;
                      setDrafts((current) =>
                        current.map((item) => (item.key === draft.key ? { ...item, label } : item)),
                      );
                    }}
                  />
                  {showErrors && errors.has(draft.key) ? (
                    <p id={`${draft.key}-error`} className="text-meta m-0 text-status-critical">
                      {errors.get(draft.key)}
                    </p>
                  ) : null}
                </div>
                {canManage ? (
                  <div className="flex flex-none gap-1">
                    <IconButton
                      variant="quiet"
                      size="sm"
                      icon={ArrowUp}
                      disabled={index === 0}
                      label={unitsText('moveUp', { name: draft.label })}
                      onClick={() => {
                        move(index, -1);
                      }}
                    />
                    <IconButton
                      variant="quiet"
                      size="sm"
                      icon={ArrowDown}
                      disabled={index === drafts.length - 1}
                      label={unitsText('moveDown', { name: draft.label })}
                      onClick={() => {
                        move(index, 1);
                      }}
                    />
                    <IconButton
                      variant="quiet"
                      size="sm"
                      icon={Trash2}
                      label={unitsText('remove', { name: draft.label })}
                      onClick={() => {
                        setDrafts((current) => current.filter((item) => item.key !== draft.key));
                      }}
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {canManage ? (
          <form
            noValidate
            className="m-0 flex items-start gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <FormField label={unitsText('addLabel')} error={addError} className="flex-1">
              <Input
                value={newLabel}
                placeholder={unitsText('addPlaceholder')}
                autoComplete="off"
                onChange={(event) => {
                  setNewLabel(event.target.value);
                  setAddError(undefined);
                }}
              />
            </FormField>
            <Button type="submit" variant="secondary" icon={Plus} className="mt-6">
              {unitsText('add')}
            </Button>
          </form>
        ) : null}
      </Card.Section>
      {canManage ? (
        <Card.Section>
          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              disabled={!changed}
              onClick={() => {
                setDrafts(toDraft(units));
                setShowErrors(false);
                setNotice(null);
              }}
            >
              {unitsText('discard')}
            </Button>
            <Button variant="primary" disabled={!changed} loading={save.isPending} onClick={submit}>
              {unitsText('save')}
            </Button>
          </div>
        </Card.Section>
      ) : null}
    </Card>
  );
}

function DefaultUnitCard({ units }: { units: Unit[] }) {
  const canManage = useCan('manage');
  const company = useCompanyQuery();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSettingsMutation((api, defaultUnitId: string | null) => {
    if (!company.data) throw new Error('company not loaded');
    return api.company.save(companyRequestFrom(company.data, defaultUnitId));
  });
  const current = company.data?.defaultUnitId ?? NONE;
  return (
    <Card title={unitsText('defaultTitle')}>
      <Card.Section>
        <p className="m-0 text-muted">{unitsText('defaultDescription')}</p>
        <FormBanner notice={notice} />
        {company.isError ? (
          <Banner tone="critical" title={unitsText('defaultNeedsSave')} />
        ) : (
          <FormField label={unitsText('defaultLabel')}>
            <Select
              value={current}
              disabled={!canManage || company.data === undefined || save.isPending}
              options={[
                { value: NONE, label: unitsText('defaultNone') },
                ...units.map((unit) => ({ value: unit.id, label: unit.label })),
              ]}
              onValueChange={(value) => {
                setNotice(null);
                save.mutate(value === NONE ? null : value, {
                  onSuccess: () => {
                    toast({ tone: 'positive', title: unitsText('defaultSaved') });
                  },
                  onError: (error) => {
                    setNotice(apiErrorNotice(error));
                  },
                });
              }}
            />
          </FormField>
        )}
      </Card.Section>
    </Card>
  );
}
