import {
  WORKSPACE_ROLES,
  type Invitation,
  type Member,
  type WorkspaceRole,
} from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Plus, UserMinus, UserPen, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { isApiError, sessionQuery, useApi } from '../../../api/index.ts';
import { FormBanner, apiErrorNotice, type ErrorNotice } from '../../../forms/index.ts';
import {
  Badge,
  Banner,
  Button,
  Card,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  FormField,
  formatDate,
  Input,
  Select,
  Sheet,
  SheetContent,
  toast,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { useMembersQuery, useSettingsMutation } from '../api.ts';
import { QueryBoundary } from '../components/QueryBoundary.tsx';
import { SettingsFrame } from '../components/SettingsFrame.tsx';
import { membersText, roleText } from '../members.messages.ts';

type Pending =
  | { kind: 'role'; member: Member }
  | { kind: 'remove'; member: Member }
  | { kind: 'revoke'; invitation: Invitation };

const INVITE_ROLES = WORKSPACE_ROLES.filter((role) => role !== 'owner');

/** The notice for a failed change; the server's refusals get their own German sentence. */
function failureNotice(error: unknown): ErrorNotice {
  if (isApiError(error) && error.code === 'LAST_OWNER') {
    return { title: membersText('lastOwnerError') };
  }
  return apiErrorNotice(error);
}

/** Mitglieder (SCR-78, `manage` only): members, open invitations, invite, change role, remove. */
export function MembersPage() {
  const query = useMembersQuery();
  const session = useQuery(sessionQuery(useApi())).data;
  const me = session?.user.id;
  const [inviting, setInviting] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const changeRole = useSettingsMutation((api, input: { userId: string; role: WorkspaceRole }) =>
    api.members.changeRole(input.userId, input.role),
  );
  const removeMember = useSettingsMutation((api, userId: string) => api.members.remove(userId));
  const revoke = useSettingsMutation((api, id: string) => api.members.revokeInvitation(id));
  const [role, setRole] = useState<WorkspaceRole>('member');

  const finish = (title: string) => {
    setPending(null);
    setNotice(null);
    toast({ tone: 'positive', title });
  };
  const fail = (error: unknown) => {
    setPending(null);
    setNotice(failureNotice(error));
  };

  const memberColumns = (ownerCount: number): DataTableColumn<Member>[] => [
    {
      key: 'person',
      header: membersText('colPerson'),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold">
            {row.name}
            {row.userId === me ? ` (${membersText('you')})` : ''}
          </span>
          <span className="text-meta text-muted">{row.email}</span>
        </span>
      ),
    },
    {
      key: 'role',
      header: membersText('colRole'),
      cell: (row) => <Badge tone="neutral">{roleText(row.role)}</Badge>,
      nowrap: true,
    },
    {
      key: 'since',
      header: membersText('colSince'),
      cell: (row) => formatDate(row.joinedAt.slice(0, 10)),
      nowrap: true,
    },
    {
      key: 'note',
      header: membersText('colNote'),
      hideHeader: true,
      cell: (row) =>
        row.role === 'owner' && ownerCount <= 1 ? (
          <span className="text-meta text-muted">{membersText('lastOwner')}</span>
        ) : null,
    },
  ];

  const invitationColumns: DataTableColumn<Invitation>[] = [
    { key: 'email', header: membersText('colAddress'), cell: (row) => row.email },
    {
      key: 'role',
      header: membersText('colRole'),
      cell: (row) => <Badge tone="neutral">{roleText(row.role)}</Badge>,
      nowrap: true,
    },
    { key: 'by', header: membersText('colInvitedBy'), cell: (row) => row.invitedByName },
    {
      key: 'until',
      header: membersText('colValidUntil'),
      cell: (row) => formatDate(row.expiresAt.slice(0, 10)),
      nowrap: true,
    },
  ];

  return (
    <SettingsFrame title={membersText('title')} lead={membersText('lead')}>
      <QueryBoundary query={query} what={membersText('loading')}>
        {({ members, invitations }) => {
          const ownerCount = members.filter((member) => member.role === 'owner').length;
          return (
            <>
              <FormBanner notice={notice} />
              <Card
                title={membersText('membersTitle')}
                meta={
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Plus}
                    onClick={() => {
                      setInviting(true);
                    }}
                  >
                    {membersText('invite')}
                  </Button>
                }
              >
                <Card.Section>
                  <DataTable
                    label={membersText('membersTitle')}
                    columns={memberColumns(ownerCount)}
                    data={members}
                    getRowId={(row) => row.userId}
                    rowActions={{
                      visible: 'always',
                      render: (row) => {
                        const protectedOwner = row.role === 'owner' && ownerCount <= 1;
                        return (
                          <>
                            <Button
                              variant="quiet"
                              size="sm"
                              icon={UserPen}
                              disabled={protectedOwner}
                              aria-label={membersText('changeRoleLabel', { name: row.name })}
                              onClick={() => {
                                setRole(row.role);
                                setPending({ kind: 'role', member: row });
                              }}
                            >
                              {membersText('changeRole')}
                            </Button>
                            <Button
                              variant="quiet"
                              size="sm"
                              icon={UserMinus}
                              disabled={protectedOwner}
                              aria-label={membersText('removeLabel', { name: row.name })}
                              onClick={() => {
                                setPending({ kind: 'remove', member: row });
                              }}
                            >
                              {membersText('remove')}
                            </Button>
                          </>
                        );
                      },
                    }}
                  />
                </Card.Section>
              </Card>

              <Card title={membersText('invitationsTitle')}>
                <Card.Section>
                  <p className="m-0 text-muted">{membersText('invitationsText')}</p>
                  <DataTable
                    label={membersText('invitationsTitle')}
                    columns={invitationColumns}
                    data={invitations}
                    getRowId={(row) => row.id}
                    state={
                      invitations.length === 0
                        ? {
                            kind: 'empty',
                            title: membersText('invitationsEmpty'),
                            description: '',
                          }
                        : { kind: 'ready' }
                    }
                    rowActions={{
                      visible: 'always',
                      render: (row) => (
                        <Button
                          variant="quiet"
                          size="sm"
                          icon={Undo2}
                          aria-label={membersText('revokeLabel', { email: row.email })}
                          onClick={() => {
                            setPending({ kind: 'revoke', invitation: row });
                          }}
                        >
                          {membersText('revoke')}
                        </Button>
                      ),
                    }}
                  />
                </Card.Section>
              </Card>

              <Card title={membersText('rolesTitle')}>
                <Card.Section>
                  <dl className="m-0 flex flex-col gap-3">
                    {WORKSPACE_ROLES.map((entry) => (
                      <div key={entry}>
                        <dt className="font-semibold">{roleText(entry)}</dt>
                        <dd className="m-0 text-muted">
                          {membersText(
                            entry === 'owner'
                              ? 'rolesOwner'
                              : entry === 'member'
                                ? 'rolesMember'
                                : 'rolesReadonly',
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </Card.Section>
              </Card>
            </>
          );
        }}
      </QueryBoundary>

      <Sheet open={inviting} onOpenChange={setInviting}>
        {inviting ? (
          <InviteSheet
            onDone={() => {
              setInviting(false);
            }}
          />
        ) : null}
      </Sheet>

      <Dialog
        variant="form"
        open={pending?.kind === 'role'}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent
          title={membersText('roleDialogTitle')}
          description={membersText('roleDialogText', {
            name: pending?.kind === 'role' ? pending.member.name : '',
          })}
          busy={changeRole.isPending}
          footer={
            <DialogFooter
              cancelLabel={membersText('cancelDialog')}
              confirm={{
                label: membersText('roleSave'),
                loading: changeRole.isPending,
                onClick: () => {
                  if (pending?.kind !== 'role') return;
                  changeRole.mutate(
                    { userId: pending.member.userId, role },
                    {
                      onSuccess: () => {
                        finish(membersText('roleSaved'));
                      },
                      onError: fail,
                    },
                  );
                },
              }}
            />
          }
        >
          <FormField label={membersText('fieldRole')}>
            <Select
              value={role}
              options={WORKSPACE_ROLES.map((entry) => ({ value: entry, label: roleText(entry) }))}
              onValueChange={(value) => {
                const next = WORKSPACE_ROLES.find((entry) => entry === value);
                if (next) setRole(next);
              }}
            />
          </FormField>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pending?.kind === 'remove'}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent
          title={membersText('removeTitle')}
          description={membersText('removeText', {
            name: pending?.kind === 'remove' ? pending.member.name : '',
          })}
          tone="critical"
          busy={removeMember.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={membersText('cancelDialog')}
              confirm={{
                label: membersText('remove'),
                loading: removeMember.isPending,
                onClick: () => {
                  if (pending?.kind !== 'remove') return;
                  removeMember.mutate(pending.member.userId, {
                    onSuccess: () => {
                      finish(membersText('removed'));
                    },
                    onError: fail,
                  });
                },
              }}
            />
          }
        />
      </Dialog>

      <Dialog
        open={pending?.kind === 'revoke'}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <DialogContent
          title={membersText('revokeTitle')}
          description={membersText('revokeText', {
            email: pending?.kind === 'revoke' ? pending.invitation.email : '',
          })}
          tone="critical"
          busy={revoke.isPending}
          footer={
            <DialogFooter
              tone="critical"
              cancelLabel={membersText('cancelDialog')}
              confirm={{
                label: membersText('revoke'),
                loading: revoke.isPending,
                onClick: () => {
                  if (pending?.kind !== 'revoke') return;
                  revoke.mutate(pending.invitation.id, {
                    onSuccess: () => {
                      finish(membersText('revoked'));
                    },
                    onError: fail,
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

const FORM_ID = 'invite-member-form';

function InviteSheet({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'member' | 'readonly'>('member');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [notice, setNotice] = useState<ErrorNotice | null>(null);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const invite = useSettingsMutation((api, body: { email: string; role: 'member' | 'readonly' }) =>
    api.members.invite(body),
  );

  const submit = () => {
    setNotice(null);
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setEmailError(membersText('fieldEmailInvalid'));
      return;
    }
    invite.mutate(
      { email: address, role },
      {
        onSuccess: (result) => {
          toast({ tone: 'positive', title: membersText('invited') });
          setLink({ email: result.invitation.email, url: result.acceptUrl });
        },
        onError: (error) => {
          if (isApiError(error) && error.code === 'ALREADY_MEMBER') {
            setEmailError(membersText('alreadyMember'));
          } else {
            setNotice(apiErrorNotice(error));
          }
        },
      },
    );
  };

  if (link) {
    return (
      <SheetContent
        title={membersText('linkTitle')}
        footer={
          <Button variant="primary" onClick={onDone}>
            {membersText('done')}
          </Button>
        }
      >
        <p className="m-0">{membersText('linkText', { email: link.email })}</p>
        <FormField label={membersText('linkField')}>
          <Input
            readOnly
            value={link.url}
            spellCheck={false}
            onFocus={(event) => {
              event.target.select();
            }}
          />
        </FormField>
      </SheetContent>
    );
  }

  return (
    <SheetContent
      title={membersText('inviteTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onDone}>
            {membersText('cancel')}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            shortcut="⌘↵"
            data-sheet-main=""
            loading={invite.isPending}
          >
            {membersText('send')}
          </Button>
        </>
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
          label={membersText('fieldEmail')}
          hint={membersText('fieldEmailHint')}
          error={emailError}
          required
        >
          <Input
            type="email"
            autoComplete="off"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setEmailError(undefined);
            }}
          />
        </FormField>
        <FormField label={membersText('fieldRole')}>
          <Select
            value={role}
            options={INVITE_ROLES.map((entry) => ({ value: entry, label: roleText(entry) }))}
            onValueChange={(value) => {
              if (value === 'member' || value === 'readonly') setRole(value);
            }}
          />
        </FormField>
        <Banner variant="inline" tone="info" title={roleText('owner')}>
          {membersText('ownerNote')}
        </Banner>
      </form>
    </SheetContent>
  );
}
