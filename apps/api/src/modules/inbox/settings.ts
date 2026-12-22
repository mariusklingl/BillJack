// Settings of the inbox (MAIL-08): which folders of the workspace's mailbox are read, whether and
// how often, and how the last read went. The credentials stay with `delivery`; the inbox only
// says which mailbox it reads. "Jetzt abrufen" queues a run – the network is never touched inside
// a request.
import {
  INBOX_DEFAULT_SENDER_FILTER,
  INBOX_FILTERED_LIST_MAX,
  inboxEvents,
  type InboxFetchStatus,
  type InboxInterval,
  type InboxSettings,
  type SaveInboxSettingsRequest,
} from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { getInboxAccount } from '../delivery/public.ts';
import { imapMissing, inboxDisabled } from './errors.ts';
import { fetchJobRef, fetchSingletonKey } from './job-ref.ts';
import * as repo from './repo.ts';

export function statusOf(row: repo.MailboxRow | null): InboxFetchStatus {
  return {
    lastFetchAt: row?.lastFetchAt?.toISOString() ?? null,
    lastSuccessAt: row?.lastSuccessAt?.toISOString() ?? null,
    lastFailure:
      row && row.lastFailureKind !== null
        ? { kind: row.lastFailureKind, detail: row.lastFailureDetail }
        : null,
    pending: row ? row.fetchRequestedAt !== null : false,
    filteredLastRun: row?.lastRunFiltered ?? 0,
    deferredLastRun: row?.lastRunDeferred ?? 0,
  };
}

/** `GET /inbox/settings` */
export async function getSettings(ctx: Ctx): Promise<InboxSettings> {
  const account = await getInboxAccount(ctx);
  const row = account ? await repo.findMailbox(ctx, account.accountId) : null;
  return {
    imapAvailable: account?.imapAvailable ?? false,
    mailbox: row
      ? {
          id: row.id,
          enabled: row.enabled,
          folders: row.folders,
          intervalMinutes: row.intervalMinutes as InboxInterval,
          senderFilter: row.senderFilter,
          updatedAt: row.updatedAt.toISOString(),
        }
      : null,
    status: statusOf(row),
    // Held back by the sender filter: the domain and a short subject, nothing else.
    filtered: row
      ? (await repo.listFiltered(ctx, row.id, INBOX_FILTERED_LIST_MAX)).map((message) => ({
          senderDomain: message.senderDomain,
          subject: message.subject,
          receivedAt: message.receivedAt.toISOString(),
        }))
      : [],
  };
}

/** `PUT /inbox/settings` – needs a mailbox with IMAP access (`INBOX_IMAP_MISSING`). */
export async function saveSettings(
  ctx: Ctx,
  input: SaveInboxSettingsRequest,
): Promise<InboxSettings> {
  const account = await getInboxAccount(ctx);
  if (!account?.imapAvailable) throw imapMissing();
  const values = {
    enabled: input.enabled,
    folders: [...input.folders],
    intervalMinutes: input.intervalMinutes,
    ...(input.senderFilter === undefined ? {} : { senderFilter: input.senderFilter }),
  };
  let existing = await repo.findMailbox(ctx, account.accountId, { lock: true });
  let created = false;
  if (!existing) {
    created =
      (await repo.insertMailbox(ctx, account.accountId, {
        senderFilter: INBOX_DEFAULT_SENDER_FILTER,
        ...values,
      })) !== null;
    existing = created ? null : await repo.findMailbox(ctx, account.accountId, { lock: true });
  }
  if (existing) {
    await repo.updateMailbox(ctx, existing.id, {
      ...values,
      // Switched off: a queued "jetzt abrufen" is void.
      ...(input.enabled ? {} : { fetchRequestedAt: null }),
    });
  }
  const saved = await repo.findMailbox(ctx, account.accountId);
  if (!saved) throw new Error('Inbox vanished after save');
  await ctx.emit(
    inboxEvents.InboxSettingsSaved,
    {
      mailboxId: saved.id,
      created,
      enabled: saved.enabled,
      folderCount: saved.folders.length,
      intervalMinutes: input.intervalMinutes,
      senderFilter: saved.senderFilter,
    },
    {
      entity: { type: 'inbound_mailbox', id: saved.id },
      summary: created ? 'Posteingang eingerichtet' : 'Posteingang geändert',
      // Switch, interval and number of folders – folder names are left out of the log.
      ...(existing
        ? {
            diff: Object.fromEntries(
              [
                ['enabled', existing.enabled, saved.enabled],
                ['intervalMinutes', existing.intervalMinutes, saved.intervalMinutes],
                ['folderCount', existing.folders.length, saved.folders.length],
                ['senderFilter', existing.senderFilter, saved.senderFilter],
              ]
                .filter(([, from, to]) => from !== to)
                .map(([field, from, to]) => [String(field), { from, to }]),
            ),
          }
        : {}),
    },
  );
  return getSettings(ctx);
}

/**
 * `POST /inbox/fetch` – queues a run now ("jetzt abrufen"); a run already queued is not queued
 * twice. Without IMAP → `INBOX_IMAP_MISSING`; switched off or not set up → `INBOX_DISABLED`.
 */
export async function requestFetch(ctx: Ctx): Promise<InboxFetchStatus> {
  const account = await getInboxAccount(ctx);
  if (!account?.imapAvailable) throw imapMissing();
  const row = await repo.findMailbox(ctx, account.accountId, { lock: true });
  if (!row?.enabled) throw inboxDisabled();
  if (row.fetchRequestedAt === null) {
    await repo.updateMailbox(ctx, row.id, { fetchRequestedAt: ctx.clock.now() });
  }
  await ctx.enqueue(
    fetchJobRef,
    { manual: true },
    { singletonKey: fetchSingletonKey(ctx.workspaceId) },
  );
  return statusOf(await repo.findMailbox(ctx, account.accountId));
}
