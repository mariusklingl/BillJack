import { type LayoutSettings, type updateLayoutSettingsRequestSchema } from '@billjack/contracts';
import { useState } from 'react';
import type { z } from 'zod';
import { useCan } from '../../../api/index.ts';
import { FormBanner, apiErrorNotice, type ErrorNotice } from '../../../forms/index.ts';
import {
  Banner,
  Button,
  Card,
  ColorSwatchPicker,
  FormField,
  SegmentedControl,
  Select,
  Switch,
  toast,
} from '../../../ui/index.ts';
import { useLayoutQuery, useSettingsMutation } from '../api.ts';
import { LetterheadPreview } from '../components/LetterheadPreview.tsx';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { layoutText } from '../layout.messages.ts';

type Draft = z.output<typeof updateLayoutSettingsRequestSchema>;

const draftOf = (settings: LayoutSettings): Draft => ({
  logoPosition: settings.logoPosition,
  accentColor: settings.accentColor,
  font: settings.font,
  footerCompany: settings.footerCompany,
  footerContact: settings.footerContact,
  footerBank: settings.footerBank,
  returnAddressLine: settings.returnAddressLine,
  foldMarks: settings.foldMarks,
  paymentCode: settings.paymentCode,
});

const sameDraft = (a: Draft, b: Draft): boolean =>
  (Object.keys(a) as (keyof Draft)[]).every((key) => a[key] === b[key]);

/** Briefpapier (SCR-73): the settings on the left, the sheet with example data on the right. */
export function LayoutPage() {
  const query = useLayoutQuery();
  return (
    <SettingsFrame title={layoutText('title')} lead={layoutText('lead')}>
      <QueryBoundary query={query} what={layoutText('loading')}>
        {(settings) => <LayoutEditor key={String(query.dataUpdatedAt)} settings={settings} />}
      </QueryBoundary>
    </SettingsFrame>
  );
}

function LayoutEditor({ settings }: { settings: LayoutSettings }) {
  const canManage = useCan('manage');
  const saved = draftOf(settings);
  const [draft, setDraft] = useState<Draft>(saved);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const save = useSettingsMutation((api, body: Draft) => api.layout.save(body));
  const dirty = !sameDraft(draft, saved);
  const set = <Key extends keyof Draft>(key: Key, value: Draft[Key]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const toggle = (
    key:
      | 'footerCompany'
      | 'footerContact'
      | 'footerBank'
      | 'returnAddressLine'
      | 'foldMarks'
      | 'paymentCode',
    label: string,
    description?: string,
  ) => (
    <Switch
      layout="between"
      label={label}
      description={description}
      checked={draft[key] ?? false}
      disabled={!canManage}
      onCheckedChange={(checked) => {
        set(key, checked);
      }}
    />
  );

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-6">
        {canManage ? null : (
          <Banner variant="inline" tone="info" title={layoutText('readOnlyTitle')}>
            {layoutText('readOnlyText')}
          </Banner>
        )}
        <Card title={layoutText('designTitle')}>
          <Card.Section>
            <p className="m-0 text-muted">{layoutText('designText')}</p>
            <FormBanner notice={notice} />
            <FormField label={layoutText('logoPosition')}>
              <SegmentedControl
                aria-label={layoutText('logoPosition')}
                value={draft.logoPosition}
                items={[
                  { value: 'left', label: layoutText('positionLeft'), disabled: !canManage },
                  { value: 'center', label: layoutText('positionCenter'), disabled: !canManage },
                  { value: 'right', label: layoutText('positionRight'), disabled: !canManage },
                ]}
                onValueChange={(value) => {
                  if (value === 'left' || value === 'center' || value === 'right') {
                    set('logoPosition', value);
                  }
                }}
              />
            </FormField>
            <ColorSwatchPicker
              label={layoutText('accent')}
              value={draft.accentColor.toUpperCase()}
              disabled={!canManage}
              onValueChange={(value) => {
                set('accentColor', value.toLowerCase());
              }}
            />
            <p className="text-meta m-0 text-muted">{layoutText('accentHint')}</p>
            <FormField label={layoutText('font')}>
              <Select
                value={draft.font}
                disabled
                options={[{ value: 'source_sans_3', label: layoutText('fontSource') }]}
              />
            </FormField>
          </Card.Section>
        </Card>
        <Card title={layoutText('footerTitle')}>
          <Card.Section>
            {toggle('footerCompany', layoutText('footerCompany'))}
            {toggle('footerContact', layoutText('footerContact'))}
            {toggle('footerBank', layoutText('footerBank'))}
            {toggle('returnAddressLine', layoutText('returnLine'))}
            {toggle('foldMarks', layoutText('foldMarks'), layoutText('foldMarksHint'))}
          </Card.Section>
        </Card>
        <Card title={layoutText('paymentTitle')}>
          <Card.Section>
            {toggle('paymentCode', layoutText('paymentCode'), layoutText('paymentCodeHint'))}
          </Card.Section>
        </Card>
        {canManage ? (
          <div className="flex items-center justify-end gap-3">
            {dirty ? <span className="text-meta text-muted">{layoutText('unsaved')}</span> : null}
            <Button
              variant="secondary"
              disabled={!dirty}
              onClick={() => {
                setDraft(saved);
                setNotice(null);
              }}
            >
              {layoutText('discard')}
            </Button>
            <Button
              variant="primary"
              disabled={!dirty}
              loading={save.isPending}
              onClick={() => {
                setNotice(null);
                save.mutate(draft, {
                  onSuccess: () => {
                    toast({ tone: 'positive', title: layoutText('saved') });
                  },
                  onError: (error) => {
                    setNotice(apiErrorNotice(error));
                  },
                });
              }}
            >
              {layoutText('save')}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <LetterheadPreview settings={{ ...settings, ...draft }} />
        <p className="text-meta m-0 text-muted">{layoutText('previewNote')}</p>
        <p className="text-meta m-0 text-muted">
          {layoutText('previewNotShown', {
            items: layoutText('notShownLogo'),
          })}
        </p>
      </div>
    </div>
  );
}
