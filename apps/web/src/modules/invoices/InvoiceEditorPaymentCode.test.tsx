// R-PAY-01: the GiroCode switch of a draft in the invoice editor. Its starting value is the one
// the server gave the draft (the setting of the workspace); a change is saved with the content.
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  backend,
  contentOfCall,
  draftInvoice,
  ID,
  putCalls,
  renderInvoices,
} from './invoices-test-kit.tsx';

const EDIT = `/invoices/${ID.draft}/edit`;
const SWITCH = /^GiroCode drucken/;

describe('InvoiceEditorPage – GiroCode (R-PAY-01)', () => {
  it('shows the switch of the draft, with the note that the preview does not show the code', async () => {
    await renderInvoices(EDIT, backend({ invoices: [draftInvoice] }));
    expect(await screen.findByRole('switch', { name: SWITCH })).toBeChecked();
    expect(screen.getByText(/nicht in der Vorschau/)).toBeInTheDocument();
  });

  it('a draft that has it off shows it off', async () => {
    await renderInvoices(EDIT, backend({ invoices: [{ ...draftInvoice, paymentCode: false }] }));
    expect(await screen.findByRole('switch', { name: SWITCH })).not.toBeChecked();
  });

  it('switching it off saves the draft with the switch', async () => {
    const user = userEvent.setup();
    const network = backend({ invoices: [draftInvoice] });
    await renderInvoices(EDIT, network);
    await user.click(await screen.findByRole('switch', { name: SWITCH }));
    await waitFor(() => {
      expect(putCalls(network).length).toBeGreaterThan(0);
    });
    const call = putCalls(network).at(-1)!;
    expect(contentOfCall(call).paymentCode).toBe(false);
  });
});
