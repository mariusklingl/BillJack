import { TEXT_TEMPLATE_KINDS, type TextTemplate, type TextTemplateKind } from '@billjack/contracts';
import { Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useCan } from '../../../api/index.ts';
import { apiErrorNotice } from '../../../forms/index.ts';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  formatDate,
  Sheet,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { useSettingsMutation, useTextTemplatesQuery } from '../api.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { TemplateEditor } from '../components/TemplateEditor.tsx';
import { kindText, templatesText } from '../templates.messages.ts';

type Editing = { kind: TextTemplateKind; template: TextTemplate | null };

const snippet = (body: string): string => {
  const line = body.replaceAll(/\s+/g, ' ').trim();
  return line.length > 90 ? `${line.slice(0, 90)}…` : line;
};

/** Textvorlagen (SCR-72): the templates grouped by kind, the default marked; editor in a sheet. */
export function TextTemplatesPage() {
  const query = useTextTemplatesQuery();
  const canManage = useCan('manage');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<TextTemplate | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const remove = useSettingsMutation((api, id: string) => api.textTemplates.remove(id));
  const makeDefault = useSettingsMutation((api, id: string) => api.textTemplates.makeDefault(id));

  const columnsFor = (): DataTableColumn<TextTemplate>[] => [
    { key: 'name', header: templatesText('colName'), cell: (row) => row.name },
    {
      key: 'text',
      header: templatesText('colText'),
      cell: (row) => <span className="text-muted">{snippet(row.body)}</span>,
    },
    {
      key: 'default',
      header: templatesText('colDefault'),
      cell: (row) =>
        row.isDefault ? (
          <Badge tone="positive" icon={Star}>
            {templatesText('default')}
          </Badge>
        ) : (
          '–'
        ),
      nowrap: true,
    },
    {
      key: 'changed',
      header: templatesText('colChanged'),
      cell: (row) => formatDate(row.updatedAt.slice(0, 10)),
      nowrap: true,
    },
  ];

  return (
    <SettingsFrame title={templatesText('title')} lead={templatesText('lead')}>
      <QueryBoundary query={query} what={templatesText('loading')}>
        {({ items }) => (
          <>
            {TEXT_TEMPLATE_KINDS.map((kind) => {
              const ofKind = items.filter((item) => item.kind === kind);
              return (
                <Card
                  key={kind}
                  title={kindText(kind)}
                  meta={
                    canManage ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={Plus}
                        aria-label={templatesText('createFor', { kind: kindText(kind) })}
                        onClick={() => {
                          setEditing({ kind, template: null });
                        }}
                      >
                        {templatesText('create')}
                      </Button>
                    ) : undefined
                  }
                >
                  <Card.Section>
                    <DataTable
                      label={kindText(kind)}
                      columns={columnsFor()}
                      data={ofKind}
                      getRowId={(row) => row.id}
                      state={
                        ofKind.length === 0
                          ? {
                              kind: 'empty',
                              title: templatesText('emptyKind'),
                              description: '',
                            }
                          : { kind: 'ready' }
                      }
                      rowActions={
                        canManage
                          ? {
                              visible: 'always',
                              render: (row) => (
                                <>
                                  <Button
                                    variant="quiet"
                                    size="sm"
                                    icon={Pencil}
                                    aria-label={templatesText('editLabel', { name: row.name })}
                                    onClick={() => {
                                      setEditing({ kind: row.kind, template: row });
                                    }}
                                  >
                                    {templatesText('edit')}
                                  </Button>
                                  {row.isDefault ? null : (
                                    <>
                                      <Button
                                        variant="quiet"
                                        size="sm"
                                        icon={Star}
                                        aria-label={templatesText('makeDefaultLabel', {
                                          name: row.name,
                                        })}
                                        onClick={() => {
                                          setFailure(null);
                                          makeDefault.mutate(row.id, {
                                            onSuccess: () => {
                                              toast({
                                                tone: 'positive',
                                                title: templatesText('defaultSet'),
                                              });
                                            },
                                            onError: (error) => {
                                              setFailure(apiErrorNotice(error).title);
                                            },
                                          });
                                        }}
                                      >
                                        {templatesText('makeDefault')}
                                      </Button>
                                      <Button
                                        variant="quiet"
                                        size="sm"
                                        icon={Trash2}
                                        aria-label={templatesText('removeLabel', {
                                          name: row.name,
                                        })}
                                        onClick={() => {
                                          setDeleting(row);
                                        }}
                                      >
                                        {templatesText('remove')}
                                      </Button>
                                    </>
                                  )}
                                </>
                              ),
                            }
                          : undefined
                      }
                    />
                    {kind === 'small_business_notice' ? (
                      <p className="text-meta m-0 text-muted">{templatesText('kindNoticeLead')}</p>
                    ) : null}
                    {kind === 'consumer_default_notice' ? (
                      <p className="text-meta m-0 text-muted">
                        {templatesText('kindConsumerNoticeLead')}
                      </p>
                    ) : null}
                  </Card.Section>
                </Card>
              );
            })}
            {failure ? (
              <p role="alert" className="m-0 text-status-critical">
                {failure}
              </p>
            ) : null}
          </>
        )}
      </QueryBoundary>

      <Sheet
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        {editing !== null ? (
          <TemplateEditor
            key={editing.template?.id ?? `new-${editing.kind}`}
            kind={editing.kind}
            template={editing.template}
            onDone={() => {
              setEditing(null);
            }}
          />
        ) : null}
      </Sheet>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <DialogContent
          title={templatesText('deleteTitle')}
          description={templatesText('deleteText', { name: deleting?.name ?? '' })}
          tone="critical"
          busy={remove.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={templatesText('cancel')}
              confirm={{
                label: templatesText('remove'),
                loading: remove.isPending,
                onClick: () => {
                  if (!deleting) return;
                  remove.mutate(deleting.id, {
                    onSuccess: () => {
                      setDeleting(null);
                      toast({ tone: 'positive', title: templatesText('deleted') });
                    },
                    onError: (error) => {
                      setDeleting(null);
                      setFailure(apiErrorNotice(error).title);
                    },
                  });
                },
              }}
            />
          }
        />
      </Dialog>
    </SettingsFrame>
  );
}
