// API-Tokens (PLT-11): the list (name, rights, expiry, last use), create – the token is shown
// once in the dialog and dropped when it closes –, and revoke. An owner sees and revokes the
// tokens of every member; everybody else only their own.
import {
  apiTokenScopeErrorDetailsSchema,
  TOKEN_SCOPES,
  type ApiToken,
  type TokenScope,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { KeyRound, Plus, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../../api/index.ts';
import { apiErrorNotice, FormBanner, type ErrorNotice } from '../../../forms/index.ts';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  CodeActions,
  CodeBox,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  Input,
  Select,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { apiAccessText, scopeHint, scopeText } from './api-access.messages.ts';
import { tokensOptions, useCreateToken, useRevokeToken } from './requests.ts';

const when = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' });
const day = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });

const STATUS: Record<ApiToken['status'], { tone: 'positive' | 'muted' | 'warning'; text: string }> =
  {
    active: { tone: 'positive', text: apiAccessText('statusActive') },
    expired: { tone: 'warning', text: apiAccessText('statusExpired') },
    revoked: { tone: 'muted', text: apiAccessText('statusRevoked') },
  };

export function TokensCard() {
  const client = useApiClient();
  const query = useQuery(tokensOptions(client));
  const manage = useCan('manage');
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const revoke = useRevokeToken();

  const columns = useMemo<DataTableColumn<ApiToken>[]>(
    () => [
      {
        key: 'name',
        header: apiAccessText('colName'),
        cell: (row) => (
          <span className="flex flex-col">
            <span className="font-semibold">{row.name}</span>
            <span className="text-meta tabular-nums text-muted">{row.prefix}…</span>
          </span>
        ),
      },
      {
        key: 'scopes',
        header: apiAccessText('colScopes'),
        cell: (row) => (
          <span className="flex flex-wrap gap-1">
            {row.scopes.map((scope) => (
              <Badge key={scope} tone={scope === 'read' ? 'neutral' : 'accent'}>
                {scopeText(scope)}
              </Badge>
            ))}
          </span>
        ),
      },
      ...(manage
        ? [
            {
              key: 'owner',
              header: apiAccessText('colOwner'),
              cell: (row: ApiToken) => row.owner.name,
            },
          ]
        : []),
      {
        key: 'expires',
        header: apiAccessText('colExpires'),
        cell: (row) => day.format(new Date(row.expiresAt)),
        nowrap: true,
      },
      {
        key: 'used',
        header: apiAccessText('colLastUsed'),
        cell: (row) =>
          row.lastUsedAt ? when.format(new Date(row.lastUsedAt)) : apiAccessText('never'),
        nowrap: true,
      },
      {
        key: 'status',
        header: apiAccessText('colStatus'),
        cell: (row) => <Badge tone={STATUS[row.status].tone}>{STATUS[row.status].text}</Badge>,
        nowrap: true,
      },
    ],
    [manage],
  );

  return (
    <Card
      title={apiAccessText('tokensTitle')}
      meta={
        <Button
          variant="primary"
          size="sm"
          icon={Plus}
          onClick={() => {
            setCreating(true);
          }}
        >
          {apiAccessText('createToken')}
        </Button>
      }
    >
      <Card.Section>
        <p className="m-0 text-muted">{apiAccessText('tokensText')}</p>
        <FormBanner notice={notice} />
        <QueryBoundary query={query} what={apiAccessText('loading')}>
          {({ items }) => (
            <DataTable
              label={apiAccessText('tokensTitle')}
              columns={columns}
              data={items}
              getRowId={(row) => row.id}
              state={
                items.length === 0
                  ? {
                      kind: 'empty',
                      title: apiAccessText('tokensEmpty'),
                      description: apiAccessText('tokensEmptyText'),
                    }
                  : { kind: 'ready' }
              }
              rowActions={{
                visible: 'always',
                render: (row) =>
                  row.status === 'active' ? (
                    <Button
                      variant="quiet"
                      size="sm"
                      icon={Undo2}
                      aria-label={apiAccessText('revokeLabel', { name: row.name })}
                      onClick={() => {
                        setRevoking(row);
                      }}
                    >
                      {apiAccessText('revoke')}
                    </Button>
                  ) : null,
              }}
            />
          )}
        </QueryBoundary>
      </Card.Section>

      <Dialog variant="form" open={creating} onOpenChange={setCreating}>
        {creating ? (
          <CreateTokenDialog
            onDone={() => {
              setCreating(false);
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
      >
        <DialogContent
          title={apiAccessText('revokeTitle')}
          description={apiAccessText('revokeText', { name: revoking?.name ?? '' })}
          tone="critical"
          busy={revoke.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={apiAccessText('cancel')}
              confirm={{
                label: apiAccessText('revoke'),
                loading: revoke.isPending,
                onClick: () => {
                  if (!revoking) return;
                  revoke.mutate(revoking.id, {
                    onSuccess: () => {
                      setRevoking(null);
                      setNotice(null);
                      toast({ tone: 'positive', title: apiAccessText('revoked') });
                    },
                    onError: (error) => {
                      setRevoking(null);
                      setNotice(apiErrorNotice(error));
                    },
                  });
                },
              }}
            />
          }
        />
      </Dialog>
    </Card>
  );
}

const LIFETIMES = [
  { value: '30', label: apiAccessText('days30') },
  { value: '90', label: apiAccessText('days90') },
  { value: '180', label: apiAccessText('days180') },
  { value: '365', label: apiAccessText('days365') },
];

const FORM_ID = 'create-api-token-form';

function CreateTokenDialog({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<readonly TokenScope[]>(['read']);
  const [days, setDays] = useState('90');
  const [errors, setErrors] = useState<{ name?: string; scopes?: string }>({});
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  // The token lives only in this dialog's state: closing the dialog drops it.
  const [secret, setSecret] = useState<string | null>(null);
  const create = useCreateToken();

  const submit = () => {
    const trimmed = name.trim();
    const next = {
      ...(trimmed === '' ? { name: apiAccessText('nameRequired') } : {}),
      ...(scopes.length === 0 ? { scopes: apiAccessText('scopesRequired') } : {}),
    };
    setErrors(next);
    setNotice(null);
    if (next.name || next.scopes) return;
    create.mutate(
      { name: trimmed, scopes: [...scopes], expiresInDays: Number(days) },
      {
        onSuccess: (result) => {
          setSecret(result.secret);
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'API_TOKEN_SCOPE_NOT_ALLOWED') {
            const details = apiTokenScopeErrorDetailsSchema.safeParse(error.details);
            setErrors({
              scopes: apiAccessText('scopeNotAllowed', {
                scopes: details.success ? details.data.scopes.map(scopeText).join(', ') : '',
              }),
            });
          } else if (isApiError(error) && error.code === 'API_TOKEN_LIMIT_REACHED') {
            setNotice({ title: apiAccessText('tokenLimit') });
          } else {
            setNotice(apiErrorNotice(error));
          }
        },
      },
    );
  };

  if (secret !== null) {
    return (
      <DialogContent
        title={apiAccessText('createdTitle')}
        description={apiAccessText('createdText')}
        footer={
          <DialogFooter
            cancelLabel={apiAccessText('cancel')}
            confirm={{ label: apiAccessText('done'), onClick: onDone }}
          />
        }
      >
        <CodeBox title={apiAccessText('tokenBox')} headingLevel={3}>
          <code className="text-code select-all break-all tracking-code">{secret}</code>
          <CodeActions
            copyText={secret}
            copyLabel={apiAccessText('copy')}
            copiedLabel={apiAccessText('copied')}
            onCopyFailed={() => {
              toast({ tone: 'critical', title: apiAccessText('copyFailed') });
            }}
          />
        </CodeBox>
      </DialogContent>
    );
  }

  const toggle = (scope: TokenScope, checked: boolean) => {
    setScopes((current) =>
      TOKEN_SCOPES.filter((entry) => (entry === scope ? checked : current.includes(entry))),
    );
  };

  return (
    <DialogContent
      title={apiAccessText('createTitle')}
      description={apiAccessText('createText')}
      busy={create.isPending}
      footer={
        <DialogFooter
          cancelLabel={apiAccessText('cancel')}
          confirm={{
            label: apiAccessText('create'),
            icon: KeyRound,
            loading: create.isPending,
            type: 'submit',
            form: FORM_ID,
          }}
        />
      }
    >
      <form
        id={FORM_ID}
        noValidate
        className="m-0 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <FormBanner notice={notice} />
        <FormField
          label={apiAccessText('fieldName')}
          hint={apiAccessText('fieldNameHint')}
          error={errors.name}
          required
        >
          <Input
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </FormField>
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 font-semibold">{apiAccessText('fieldScopes')}</legend>
          {TOKEN_SCOPES.map((scope) => (
            <Checkbox
              key={scope}
              label={scopeText(scope)}
              description={scopeHint(scope)}
              checked={scopes.includes(scope)}
              onCheckedChange={(checked) => {
                toggle(scope, checked);
              }}
            />
          ))}
          {errors.scopes ? (
            <p role="alert" className="text-meta m-0 text-status-critical">
              {errors.scopes}
            </p>
          ) : null}
        </fieldset>
        <FormField label={apiAccessText('fieldExpires')}>
          <Select options={LIFETIMES} value={days} onValueChange={setDays} />
        </FormField>
      </form>
    </DialogContent>
  );
}
