// One contact (SCR-61): head with name, roles and number, master data, and the areas for
// documents and timeline that later packages fill. Edit and archive are actions of the head.
import type { Contact } from '@billjack/contracts';
import { contactGreeting } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { Archive, ArchiveRestore, Pencil } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Badge,
  Banner,
  Button,
  Card,
  DetailPage,
  Dialog,
  DialogContent,
  DialogFooter,
  EmptyState,
  KeyValueList,
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  Skeleton,
  toast,
  type KeyValueItem,
} from '../../ui/index.ts';
import { ActivityTimeline, ContactDocuments } from '../search/public.ts';
import { contactOptions, useArchiveContact } from './api.ts';
import { ContactSheet } from './components/ContactSheet.tsx';
import { ROLE_MESSAGE } from './contact-form.ts';
import { contactText } from './contacts.messages.ts';

const crumbs = (name: string) =>
  [
    {
      label: contactText('detailBack'),
      asChild: true as const,
      children: <Link to="/contacts" />,
    },
    { label: name },
  ] as const;

/** "DE89 3704 …" – groups of four, as people read an IBAN. */
const groupIban = (iban: string): string => iban.replace(/(.{4})(?=.)/g, '$1 ');

const nth = (base: string, index: number): string =>
  index === 0 ? base : `${base} ${String(index + 1)}`;

function lines(parts: readonly string[]): ReactNode {
  return (
    <span className="flex flex-col">
      {parts.map((part, index) => (
        <span key={`${part}-${String(index)}`}>{part}</span>
      ))}
    </span>
  );
}

function factsOf(contact: Contact): KeyValueItem[] {
  const person = contact.kind === 'person';
  const greeting = contactGreeting(contact);
  const items: KeyValueItem[] = [
    {
      label: contactText('factKind'),
      value: contactText(person ? 'kindPerson' : 'kindOrganization'),
    },
  ];
  if (contact.parentOrganization) {
    items.push({
      label: contactText('factOrganization'),
      value: (
        <Link to="/contacts/$contactId" params={{ contactId: contact.parentOrganization.id }}>
          {contact.parentOrganization.displayName}
        </Link>
      ),
    });
  }
  if (contact.position) items.push({ label: contactText('factPosition'), value: contact.position });
  items.push({
    label: contactText('factSalutation'),
    value: contactText(contact.formOfAddress === 'formal' ? 'formalLabel' : 'informalLabel'),
    sub: `„${greeting}“`,
  });
  contact.addresses.forEach((address, index) => {
    items.push({
      label: nth(contactText('factAddresses'), index),
      value: lines([
        address.street,
        ...(address.addressAddition ? [address.addressAddition] : []),
        `${address.zip} ${address.city}`,
        ...(address.country === 'DE' ? [] : [address.country]),
      ]),
      ...(address.isBilling ? { sub: contactText('billingMark') } : {}),
    });
  });
  const counters = { email: 0, phone: 0, web: 0 };
  for (const channel of contact.channels) {
    const base =
      channel.kind === 'email'
        ? contactText(channel.isBillingEmail ? 'factBillingEmail' : 'factEmail')
        : contactText(channel.kind === 'phone' ? 'factPhone' : 'factWeb');
    items.push({ label: nth(base, counters[channel.kind]), value: channel.value });
    counters[channel.kind] += 1;
  }
  items.push({
    label: contactText('factPaymentTerm'),
    value:
      contact.paymentTermDays === null
        ? contactText('factPaymentTermDefault')
        : contactText('factPaymentTermDays', { days: contact.paymentTermDays }),
  });
  items.push({
    label: contactText('factCustomerKind'),
    value: contactText(contact.isBusiness ? 'factBusiness' : 'factPrivate'),
  });
  if (contact.vatId) items.push({ label: contactText('factVatId'), value: contact.vatId });
  contact.bankAccounts.forEach((account, index) => {
    items.push({
      label: nth(contactText('factIban'), index),
      value: groupIban(account.iban),
      ...(account.holder ? { sub: account.holder } : {}),
    });
  });
  for (const [label, value] of Object.entries(contact.customFields)) {
    items.push({ label, value });
  }
  if (contact.notes) {
    items.push({
      label: contactText('factNotes'),
      value: contact.notes,
      hint: contactText('factNotesHint'),
    });
  }
  return items;
}

export function ContactDetailPage() {
  const params: Record<string, unknown> = useParams({ strict: false });
  const contactId = typeof params['contactId'] === 'string' ? params['contactId'] : '';
  const client = useApiClient();
  const canWrite = useCan('write');
  const query = useQuery(contactOptions(client, contactId));
  const [editing, setEditing] = useState(false);

  if (query.isPending) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        <Skeleton width="40%" />
        <Skeleton width="70%" />
        <Skeleton width="55%" />
      </div>
    );
  }
  if (query.isError) {
    const missing = isApiError(query.error) && query.error.status === 404;
    return (
      <EmptyState
        kind="error"
        title={missing ? contactText('detailNotFoundTitle') : contactText('detailLoadErrorTitle')}
        description={missing ? contactText('detailNotFoundText') : contactText('errorText')}
        actions={
          missing ? (
            <Button variant="secondary" asChild>
              <Link to="/contacts">{contactText('toList')}</Link>
            </Button>
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
              }}
            >
              {contactText('retry')}
            </Button>
          )
        }
      />
    );
  }

  const contact = query.data;
  const archived = contact.archivedAt !== null;
  return (
    <>
      <DetailPage
        header={
          <PageHeader
            context={<PageHeaderCrumbs items={crumbs(contact.displayName)} />}
            title={contact.displayName}
            status={
              <>
                {contact.roles.map((role) => (
                  <Badge key={role} tone="accent">
                    {contactText(ROLE_MESSAGE[role])}
                  </Badge>
                ))}
                {archived ? <Badge tone="muted">{contactText('archivedBadge')}</Badge> : null}
              </>
            }
            subtitle={
              <span className="text-body text-muted">
                {contact.number
                  ? contactText('detailNumber', { number: contact.number })
                  : contactText('detailNoNumber')}{' '}
                · {contactText(contact.kind === 'person' ? 'kindPerson' : 'kindOrganization')}
              </span>
            }
            aside={
              canWrite ? (
                <PageHeaderAside
                  actions={
                    <>
                      <ArchiveAction contact={contact} />
                      <Button
                        variant="primary"
                        icon={Pencil}
                        onClick={() => {
                          setEditing(true);
                        }}
                      >
                        {contactText('edit')}
                      </Button>
                    </>
                  }
                />
              ) : undefined
            }
          />
        }
        banner={
          archived ? (
            <Banner tone="info" title={contactText('archivedBanner')}>
              {contactText('archivedBannerText')}
            </Banner>
          ) : undefined
        }
        primary={
          <Card title={contactText('documents')}>
            <ContactDocuments
              contactId={contact.id}
              empty={{
                title: contactText('documentsEmptyTitle'),
                description: contactText('documentsEmptyText'),
              }}
            />
          </Card>
        }
        secondary={
          <>
            <Card title={contactText('masterData')}>
              <Card.Section>
                <KeyValueList aria-label={contactText('facts')} items={factsOf(contact)} />
              </Card.Section>
            </Card>
            <Card title={contactText('timeline')}>
              <ActivityTimeline
                entityType="contact"
                entityId={contact.id}
                empty={{
                  title: contactText('timelineEmptyTitle'),
                  description: contactText('timelineEmptyText'),
                }}
              />
            </Card>
          </>
        }
      />
      {editing ? (
        <ContactSheet
          contact={contact}
          onClose={() => {
            setEditing(false);
          }}
        />
      ) : null}
    </>
  );
}

/** Archiving asks first (it hides the contact from lists); restoring does not need to. */
function ArchiveAction({ contact }: { contact: Contact }) {
  const archived = contact.archivedAt !== null;
  const mutation = useArchiveContact(contact.id);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setFailed(false);
    try {
      await mutation.mutateAsync(!archived);
      toast({
        tone: 'positive',
        title: contactText(archived ? 'unarchived' : 'archived'),
      });
      setOpen(false);
    } catch {
      setFailed(true);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="secondary"
        icon={archived ? ArchiveRestore : Archive}
        onClick={() => {
          setFailed(false);
          setOpen(true);
        }}
      >
        {contactText(archived ? 'unarchive' : 'archive')}
      </Button>
      <DialogContent
        busy={mutation.isPending}
        title={contactText(archived ? 'unarchiveTitle' : 'archiveTitle', {
          name: contact.displayName,
        })}
        description={contactText(archived ? 'unarchiveText' : 'archiveText')}
        footer={
          <DialogFooter
            {...(failed ? { note: contactText('archiveFailed') } : {})}
            confirm={{
              label: contactText(archived ? 'unarchiveConfirm' : 'archiveConfirm'),
              loading: mutation.isPending,
              onClick: () => {
                void run();
              },
            }}
          />
        }
      />
    </Dialog>
  );
}
