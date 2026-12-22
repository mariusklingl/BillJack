// Managing the allocation rules (ALC-08, SCR-43): the list with switch on/off, create, change and
// archive. A rule is never deleted – allocations point to it – so "archivieren" is the only way out.
import type { AllocationRule } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Badge,
  Button,
  DataTable,
  DataTableLead,
  DataTableSub,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  formatDate,
  ListPage,
  PageHeader,
  PageHeaderAside,
  Switch,
  toast,
  type DataTableColumn,
} from '../../ui/index.ts';
import { allocationText } from './allocation.messages.ts';
import { categoriesOptions, rulesOptions, useArchiveRule, useSaveRule } from './api.ts';
import { RuleDialog } from './components/RuleDialog.tsx';
import { allocationNotice } from './errors.ts';
import { emptyRuleState, stateFromRule } from './rule-form.ts';
import { actionText, conditionsText } from './rule-text.ts';

const getRowId = (row: AllocationRule) => row.id;

type Editing = { kind: 'new' } | { kind: 'edit'; rule: AllocationRule } | null;

/** The on/off switch of one row: saves the whole rule with `active` flipped. */
function ActiveSwitch({ rule, disabled }: { rule: AllocationRule; disabled: boolean }) {
  const save = useSaveRule(rule.id);
  return (
    <Switch
      aria-label={allocationText('ruleToggleLabel', { name: rule.name })}
      checked={rule.active}
      disabled={disabled || save.isPending}
      onCheckedChange={(active) => {
        save.mutate(
          {
            name: rule.name,
            priority: rule.priority,
            conditions: rule.conditions,
            action: rule.action,
            autoApply: rule.autoApply,
            active,
          },
          {
            onSuccess: () => {
              toast({ tone: 'info', title: allocationText('ruleToggled') });
            },
            onError: (error) => {
              toast({ tone: 'critical', title: allocationNotice(error).title });
            },
          },
        );
      }}
    />
  );
}

export function RulesPage() {
  const client = useApiClient();
  const canWrite = useCan('write');
  const rules = useQuery(rulesOptions(client));
  const categories = useQuery(categoriesOptions(client));
  const [editing, setEditing] = useState<Editing>(null);
  const [archiving, setArchiving] = useState<AllocationRule | null>(null);
  const archive = useArchiveRule();
  const [archiveProblem, setArchiveProblem] = useState<string | null>(null);

  const categoryMap = useMemo(
    () => new Map((categories.data?.items ?? []).map((category) => [category.id, category])),
    [categories.data],
  );
  const items = useMemo(
    () => (rules.data?.items ?? []).filter((rule) => rule.archivedAt === null),
    [rules.data],
  );

  const columns = useMemo<readonly DataTableColumn<AllocationRule>[]>(
    () => [
      {
        key: 'name',
        header: allocationText('ruleColName'),
        cell: (rule) => (
          <>
            <DataTableLead primary>{rule.name}</DataTableLead>
            <DataTableSub>
              {rule.lastHitAt
                ? allocationText('ruleLastHit', { date: formatDate(rule.lastHitAt.slice(0, 10)) })
                : allocationText('ruleNeverHit')}
            </DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'conditions',
        header: allocationText('ruleColConditions'),
        cell: (rule) => conditionsText(rule),
        wrap: 'anywhere',
        stack: 'meta',
      },
      {
        key: 'action',
        header: allocationText('ruleColAction'),
        cell: (rule) => actionText(rule, categoryMap),
        wrap: 'anywhere',
        stack: 'meta',
      },
      {
        key: 'mode',
        header: allocationText('ruleColMode'),
        cell: (rule) => (
          <Badge tone={rule.autoApply ? 'accent' : 'neutral'}>
            {allocationText(rule.autoApply ? 'ruleAutoMark' : 'ruleSuggestMark')}
          </Badge>
        ),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'hits',
        header: allocationText('ruleColHits'),
        cell: (rule) => allocationText('ruleHits', { count: rule.hitCount }),
        align: 'end',
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'active',
        header: allocationText('ruleColActive'),
        cell: (rule) => <ActiveSwitch rule={rule} disabled={!canWrite} />,
        nowrap: true,
        stack: 'foot',
      },
    ],
    [canWrite, categoryMap],
  );

  const header = (
    <PageHeader
      title={allocationText('rulesTitle')}
      subtitle={allocationText('rulesLead')}
      aside={
        canWrite ? (
          <PageHeaderAside
            actions={
              <Button
                variant="primary"
                icon={Plus}
                onClick={() => {
                  setEditing({ kind: 'new' });
                }}
              >
                {allocationText('rulesCreate')}
              </Button>
            }
          />
        ) : undefined
      }
    />
  );

  const table = rules.isError ? (
    <EmptyState
      kind="error"
      title={allocationText('rulesLoadError')}
      description={allocationText('loadErrorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void rules.refetch();
          }}
        >
          {allocationText('retry')}
        </Button>
      }
    />
  ) : rules.isSuccess && items.length === 0 ? (
    <EmptyState
      kind="first-run"
      title={allocationText('rulesEmptyTitle')}
      description={allocationText('rulesEmptyText')}
      actions={
        canWrite ? (
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setEditing({ kind: 'new' });
            }}
          >
            {allocationText('rulesCreate')}
          </Button>
        ) : undefined
      }
    />
  ) : (
    <DataTable
      label={allocationText('rulesTable')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        rules.isPending
          ? { kind: 'loading', what: allocationText('rulesPlural') }
          : { kind: 'ready' }
      }
      {...(canWrite
        ? {
            rowActions: {
              visible: 'always' as const,
              render: (rule: AllocationRule) => (
                <>
                  <Button
                    variant="quiet"
                    size="sm"
                    aria-label={allocationText('ruleEditLabel', { name: rule.name })}
                    onClick={() => {
                      setEditing({ kind: 'edit', rule });
                    }}
                  >
                    {allocationText('ruleEdit')}
                  </Button>
                  <Button
                    variant="quiet"
                    size="sm"
                    aria-label={allocationText('ruleArchiveLabel', { name: rule.name })}
                    onClick={() => {
                      setArchiveProblem(null);
                      setArchiving(rule);
                    }}
                  >
                    {allocationText('ruleArchive')}
                  </Button>
                </>
              ),
            },
          }
        : {})}
    />
  );

  return (
    <>
      <ListPage header={header} table={table} />
      {editing && categories.data ? (
        <RuleDialog
          ruleId={editing.kind === 'edit' ? editing.rule.id : null}
          initial={editing.kind === 'edit' ? stateFromRule(editing.rule) : emptyRuleState()}
          categories={categories.data.items}
          onClose={() => {
            setEditing(null);
          }}
          onSaved={() => {
            setEditing(null);
          }}
        />
      ) : null}
      {archiving ? (
        <Dialog
          variant="confirm"
          open
          onOpenChange={(open) => {
            if (!open && !archive.isPending) setArchiving(null);
          }}
        >
          <DialogContent
            busy={archive.isPending}
            title={allocationText('ruleArchiveTitle')}
            description={allocationText('ruleArchiveDescription', { name: archiving.name })}
            footer={
              <DialogFooter
                confirm={{
                  label: allocationText('ruleArchive'),
                  loading: archive.isPending,
                  onClick: () => {
                    archive.mutate(archiving.id, {
                      onSuccess: () => {
                        toast({ tone: 'info', title: allocationText('ruleArchived') });
                        setArchiving(null);
                      },
                      onError: (error) => {
                        setArchiveProblem(allocationNotice(error).title);
                      },
                    });
                  },
                }}
              />
            }
          >
            {archiveProblem ? <p className="m-0 text-status-critical">{archiveProblem}</p> : null}
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
