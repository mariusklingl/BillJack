// Kategorien (SCR-76): the categories by group with direction and EÜR line; own categories are
// created and edited in a sheet, start categories can be renamed and archived.
import { CATEGORY_GROUPS, type Category } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApiClient, useCan } from '../../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  Card,
  DataTable,
  EmptyState,
  Switch,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { SettingsFrame } from '../../settings/public.ts';
import { categoryListOptions, useArchiveCategory } from '../api.ts';
import { categoryText, DIRECTION_MESSAGE, GROUP_MESSAGE } from '../categories.messages.ts';
import { euerLineText } from '../category-text.ts';
import { CategoriesBoundary } from '../components/CategoriesBoundary.tsx';
import { CategorySheet } from '../components/CategorySheet.tsx';

type Editing = { readonly category: Category | undefined };

export function CategoriesPage() {
  const client = useApiClient();
  const canManage = useCan('manage');
  const [showArchived, setShowArchived] = useState(false);
  const query = useQuery(
    categoryListOptions(client, { archived: showArchived ? 'include' : 'exclude' }),
  );
  const [editing, setEditing] = useState<Editing | null>(null);
  const archive = useArchiveCategory();

  const toggleArchive = (category: Category) => {
    const archiving = category.archivedAt === null;
    archive.mutate(
      { id: category.id, archive: archiving },
      {
        onSuccess: () => {
          toast({
            tone: 'positive',
            title: categoryText(archiving ? 'archivedToast' : 'unarchivedToast'),
          });
        },
        onError: () => {
          toast({ tone: 'critical', title: categoryText('loadFailed') });
        },
      },
    );
  };

  const columns = useMemo<DataTableColumn<Category>[]>(
    () => [
      {
        key: 'name',
        header: categoryText('colName'),
        cell: (row) => (
          <span className="flex flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{row.name}</span>
              {row.isSystem ? (
                <Badge tone="muted" variant="plain">
                  {categoryText('systemBadge')}
                </Badge>
              ) : null}
              {row.archivedAt ? (
                <Badge tone="muted" variant="plain">
                  {categoryText('archivedBadge')}
                </Badge>
              ) : null}
            </span>
            {row.description ? (
              <span className="text-meta text-muted">{row.description}</span>
            ) : null}
          </span>
        ),
      },
      {
        key: 'direction',
        header: categoryText('colDirection'),
        cell: (row) => categoryText(DIRECTION_MESSAGE[row.direction]),
        nowrap: true,
      },
      {
        key: 'euer',
        header: categoryText('colEuer'),
        cell: (row) => (row.placement ? euerLineText(row.placement) : categoryText('noEuerLine')),
        nowrap: true,
      },
    ],
    [],
  );

  return (
    <SettingsFrame title={categoryText('pageTitle')} lead={categoryText('pageLead')}>
      <CategoriesBoundary query={query}>
        {({ items }) => {
          const unverified = items.find(
            (item) => item.placement && !item.placement.verified,
          )?.placement;
          return (
            <div className="flex flex-col gap-6">
              {unverified ? (
                <Banner
                  variant="inline"
                  tone="info"
                  title={categoryText('unverifiedTitle', { year: unverified.taxYear })}
                >
                  {categoryText('unverifiedText')}
                </Banner>
              ) : null}
              {!canManage ? (
                <Banner variant="inline" tone="info" title={categoryText('readOnlyTitle')}>
                  {categoryText('readOnlyText')}
                </Banner>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Switch
                  label={categoryText('showArchived')}
                  checked={showArchived}
                  onCheckedChange={setShowArchived}
                />
                {canManage ? (
                  <Button
                    variant="primary"
                    icon={Plus}
                    onClick={() => {
                      setEditing({ category: undefined });
                    }}
                  >
                    {categoryText('create')}
                  </Button>
                ) : null}
              </div>
              {items.length === 0 ? (
                <EmptyState
                  kind="first-run"
                  title={categoryText('emptyTitle')}
                  description={categoryText('emptyText')}
                />
              ) : (
                CATEGORY_GROUPS.map((group) => {
                  const rows = items.filter((item) => item.group === group);
                  if (rows.length === 0) return null;
                  const title = categoryText(GROUP_MESSAGE[group]);
                  return (
                    <Card key={group} title={title} meta={String(rows.length)}>
                      <Card.Section>
                        <DataTable
                          label={categoryText('tableLabel', { group: title })}
                          columns={columns}
                          data={rows}
                          getRowId={(row) => row.id}
                          rowActions={
                            canManage
                              ? {
                                  visible: 'always',
                                  render: (row) => (
                                    <>
                                      <Button
                                        variant="quiet"
                                        size="sm"
                                        aria-label={`${categoryText('edit')}: ${row.name}`}
                                        onClick={() => {
                                          setEditing({ category: row });
                                        }}
                                      >
                                        {categoryText('edit')}
                                      </Button>
                                      <Button
                                        variant="quiet"
                                        size="sm"
                                        aria-label={`${categoryText(row.archivedAt ? 'unarchive' : 'archive')}: ${row.name}`}
                                        onClick={() => {
                                          toggleArchive(row);
                                        }}
                                      >
                                        {categoryText(row.archivedAt ? 'unarchive' : 'archive')}
                                      </Button>
                                    </>
                                  ),
                                }
                              : undefined
                          }
                        />
                      </Card.Section>
                    </Card>
                  );
                })
              )}
            </div>
          );
        }}
      </CategoriesBoundary>
      {editing ? (
        <CategorySheet
          key={editing.category?.id ?? 'new'}
          category={editing.category}
          onClose={() => {
            setEditing(null);
          }}
        />
      ) : null}
    </SettingsFrame>
  );
}
