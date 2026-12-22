import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DeliveryLog } from './DeliveryLog.tsx';
import {
  apiFailure,
  ENTITY,
  json,
  message,
  renderWithDelivery,
  type Routes,
} from './delivery-test-kit.tsx';

const show = (routes: Routes, role: 'owner' | 'member' | 'readonly' = 'owner') =>
  renderWithDelivery(<DeliveryLog entity={ENTITY} />, { role, routes });

const failed = message({
  status: 'failed',
  attempts: 1,
  sentAt: null,
  failedAt: '2027-03-05T09:31:00.000Z',
  archive: null,
  failure: { kind: 'recipient_rejected', detail: '550 5.1.1 unknown user' },
  subject: 'Rechnung RE-1001',
});

describe('DeliveryLog (MAIL-04)', () => {
  it('lists every mail with status, recipients, attachment and the reason of a failure', async () => {
    show({
      'GET /messages': json({
        items: [failed, message({ subject: 'Rechnung RE-1000', cc: ['kopie@holzwerk.example'] })],
      }),
    });
    const list = await screen.findByRole('list', { name: 'Versand' });
    const [first, second] = within(list).getAllByRole('listitem');
    expect(within(first!).getByText('Fehlgeschlagen')).toBeInTheDocument();
    expect(
      within(first!).getByText('Der Server hat einen Empfänger abgelehnt.'),
    ).toBeInTheDocument();
    expect(
      within(first!).getByText('Antwort des Servers: 550 5.1.1 unknown user'),
    ).toBeInTheDocument();
    expect(within(second!).getByText('Gesendet')).toBeInTheDocument();
    expect(within(second!).getByText(/Cc: kopie@holzwerk.example/)).toBeInTheDocument();
    expect(within(second!).getByText(/Kopie im Postfach abgelegt/)).toBeInTheDocument();
  });

  it('"Erneut senden" creates a new message', async () => {
    const { calls } = show({
      'GET /messages': json({ items: [failed] }),
      [`POST /messages/${failed.id}/resend`]: json(
        message({ status: 'queued', resendOfId: failed.id, sentAt: null, attempts: 0 }),
        202,
      ),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'E-Mail „Rechnung RE-1001“ erneut senden' }),
    );
    expect(await screen.findByText('E-Mail wird erneut gesendet')).toBeInTheDocument();
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1);
  });

  it('a mail still on its way cannot be sent again', async () => {
    show({
      'GET /messages': json({
        items: [
          message({
            status: 'queued',
            sentAt: null,
            attempts: 1,
            archive: null,
            nextAttemptAt: '2027-03-05T09:36:00.000Z',
            failure: { kind: 'timeout', detail: null },
          }),
        ],
      }),
    });
    expect(await screen.findByText('In Zustellung')).toBeInTheDocument();
    expect(screen.getByText('Der Server hat nicht rechtzeitig geantwortet.')).toBeInTheDocument();
    expect(screen.getByText(/^Nächster Versuch/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /erneut senden/ })).not.toBeInTheDocument();
  });

  it('read-only members see the log but no button', async () => {
    show({ 'GET /messages': json({ items: [failed] }) }, 'readonly');
    expect(await screen.findByText('Fehlgeschlagen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /erneut senden/ })).not.toBeInTheDocument();
  });

  it('a refused "send again" is reported', async () => {
    show({
      'GET /messages': json({ items: [failed] }),
      [`POST /messages/${failed.id}/resend`]: apiFailure(409, 'MAIL_MESSAGE_PENDING'),
    });
    await userEvent.click(await screen.findByRole('button', { name: /erneut senden/ }));
    expect(await screen.findByText(/Diese E-Mail ist noch unterwegs/)).toBeInTheDocument();
  });

  it('has an empty and an error state', async () => {
    show({ 'GET /messages': json({ items: [] }) });
    expect(await screen.findByText('Noch nicht per E-Mail gesendet')).toBeInTheDocument();
  });

  it('shows a load error with "Erneut versuchen"', async () => {
    show({ 'GET /messages': apiFailure(500, 'INTERNAL') });
    expect(
      await screen.findByText('Das Versandprotokoll konnte nicht geladen werden.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });
});
