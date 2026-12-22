import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { backend, ID, renderContacts, sonnenkorn, apiFailure, json } from './contacts-test-kit.tsx';

const created = {
  ...sonnenkorn,
  id: ID.created,
  number: 'K-1002',
  displayName: 'Segelschule Förde',
};

async function openSheet(network = backend({ write: () => json(created, 201) })) {
  const user = userEvent.setup();
  const view = await renderContacts('/contacts/new', network);
  const sheet = await screen.findByRole('dialog', { name: 'Kontakt anlegen' });
  return { user, sheet, ...view };
}

describe('ContactSheet', () => {
  it('creates an organization: only the name is needed, the number is left to the range', async () => {
    const { user, sheet, network, router } = await openSheet();
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Segelschule Förde');
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    const post = network.calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({
      kind: 'organization',
      organizationName: 'Segelschule Förde',
      lastName: null,
      roles: ['customer'],
      formOfAddress: 'formal',
      addresses: [],
      channels: [],
      bankAccounts: [],
      customFields: {},
    });
    expect(post?.body).not.toHaveProperty('number');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/contacts/${ID.created}`);
    });
  });

  it('asks for the name before anything is sent, with the error at the field', async () => {
    const { user, sheet, network } = await openSheet();
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    const field = within(sheet).getByRole('textbox', { name: 'Name' });
    expect(
      await within(sheet).findByText('Gib den Namen der Organisation ein.'),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();
    expect(within(sheet).getByRole('alert')).toHaveTextContent('1 Angabe stimmt noch nicht.');
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('switches to a person: last name is required and the greeting follows the salutation', async () => {
    const { user, sheet, network } = await openSheet();
    await user.click(within(sheet).getByRole('radio', { name: 'Person' }));
    await user.click(within(sheet).getByRole('radio', { name: 'Herr' }));
    await user.type(within(sheet).getByRole('textbox', { name: /Nachname/ }), 'Lenz');
    expect(within(sheet).getByText(/Guten Tag Herr Lenz/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('radio', { name: 'Du' }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Vorname' }), 'Tobias');
    expect(within(sheet).getByText(/Hallo Tobias/)).toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      kind: 'person',
      salutation: 'mr',
      firstName: 'Tobias',
      lastName: 'Lenz',
      organizationName: null,
      formOfAddress: 'informal',
    });
  });

  it('shows the server answer CONTACT_NUMBER_TAKEN at the number field', async () => {
    const { user, sheet } = await openSheet(
      backend({ write: () => apiFailure(409, 'CONTACT_NUMBER_TAKEN') }),
    );
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Segelschule Förde');
    await user.type(within(sheet).getByRole('textbox', { name: 'Nummer' }), 'K-1001');
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    expect(
      await within(sheet).findByText(/gehört schon zu einem anderen Kontakt/),
    ).toBeInTheDocument();
    expect(within(sheet).getByRole('textbox', { name: 'Nummer' })).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Kontakt anlegen' })).toBeInTheDocument();
  });

  it('checks the IBAN check digits before sending, and sends a valid one', async () => {
    const { user, sheet, network } = await openSheet();
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Segelschule Förde');
    const iban = within(sheet).getByRole('textbox', { name: 'IBAN' });
    await user.type(iban, 'DE89 3704 0044 0532 0130 01');
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    expect(await within(sheet).findByText(/Prüfziffer passt nicht/)).toBeInTheDocument();
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
    await user.clear(iban);
    await user.type(iban, 'DE89 3704 0044 0532 0130 00');
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      bankAccounts: [{ iban: 'DE89 3704 0044 0532 0130 00', holder: null }],
    });
  });

  it('lets only one e-mail address receive the invoices', async () => {
    const { user, sheet, network } = await openSheet();
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Segelschule Förde');
    await user.type(
      within(sheet).getByRole('textbox', { name: 'Angabe 1' }),
      'buero@forde.billjack.example',
    );
    await user.click(within(sheet).getByRole('button', { name: 'Weitere Angabe' }));
    await user.type(
      within(sheet).getByRole('textbox', { name: 'Angabe 3' }),
      'chef@forde.billjack.example',
    );
    const first = within(sheet).getByRole('checkbox', {
      name: 'Rechnungen gehen an diese Adresse (1)',
    });
    const third = within(sheet).getByRole('checkbox', {
      name: 'Rechnungen gehen an diese Adresse (3)',
    });
    expect(first).toBeChecked();
    await user.click(third);
    expect(first).not.toBeChecked();
    expect(third).toBeChecked();
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    await waitFor(() => {
      expect(network.calls.some((call) => call.method === 'POST')).toBe(true);
    });
    expect(network.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      channels: [
        { kind: 'email', value: 'buero@forde.billjack.example', isBillingEmail: false },
        { kind: 'email', value: 'chef@forde.billjack.example', isBillingEmail: true },
      ],
    });
  });

  it('closes with Escape without sending anything', async () => {
    const { user, network } = await openSheet();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(network.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('shows a general error when saving fails for another reason', async () => {
    const { user, sheet } = await openSheet(backend({ write: () => apiFailure(500, 'INTERNAL') }));
    await user.type(within(sheet).getByRole('textbox', { name: 'Name' }), 'Segelschule Förde');
    await user.click(within(sheet).getByRole('button', { name: /Kontakt anlegen/ }));
    expect(await within(sheet).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Kontakt anlegen' })).toBeInTheDocument();
  });
});
