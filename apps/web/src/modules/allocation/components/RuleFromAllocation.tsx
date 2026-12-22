// "Regel daraus erstellen" (ALC-08): the draft comes from the server (`rule-draft` of the
// allocation); the dialog opens once it has arrived.
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useApiClient } from '../../../api/index.ts';
import { toast } from '../../../ui/index.ts';
import { allocationText } from '../allocation.messages.ts';
import { categoriesOptions, ruleDraftOptions } from '../api.ts';
import { stateFromRule } from '../rule-form.ts';
import { RuleDialog } from './RuleDialog.tsx';

export function RuleFromAllocation({
  allocationId,
  onClose,
}: {
  readonly allocationId: string;
  readonly onClose: () => void;
}) {
  const client = useApiClient();
  const draft = useQuery(ruleDraftOptions(client, allocationId));
  const categories = useQuery(categoriesOptions(client));
  const failed = draft.isError;
  useEffect(() => {
    if (!failed) return;
    toast({ tone: 'critical', title: allocationText('ruleLoadDraftError') });
    onClose();
  }, [failed, onClose]);
  if (!draft.data || !categories.data) return null;
  return (
    <RuleDialog
      ruleId={null}
      initial={stateFromRule(draft.data)}
      categories={categories.data.items}
      onClose={onClose}
      onSaved={onClose}
    />
  );
}
