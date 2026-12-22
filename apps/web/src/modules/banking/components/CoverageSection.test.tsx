// The statement coverage on the import history (R-BANK-07): the timeline per
// account with its table, the gap actions, the confirmation dialog and its refusal, taking a
// confirmation back, the year, read-only access, an account without import, and failed loading.
import type { CoverageResponse } from '@billjack/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  apiFailure,
  backend,
  confirmation,
  coverage,
  coverageAccount,
  ID,
  json,
  renderBank,
} from '../bank-test-kit.tsx';

const postsTo = (network: ReturnType<typeof backend>, suffix: string) =>
  network.calls.filter(
    (call) => call.method === 'POST' && new URL(call.url).pathname.endsWith(suffix),
  );
const coverageReads = (network: ReturnType<typeof backend>) =>
  network.calls.filter(
    (call) => call.method === 'GET' && new URL(call.url).pathname === '/api/v1/bank/coverage',
  );

describe('CoverageSection', () => {
  it('R-BANK-07: shows the covered stretches and the gap per account, in words in a table', async () => {
    await renderBank('/bank/imports');
    const table = await screen.findByRole('table', { name: 'Kontoauszüge 2027' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.querySelector('th')?.textContent)).toEqual([
      'Abgedeckt',
      'Lücke',
      'Abgedeckt',
    ]);
    const gap = within(table).getByRole('row', { name: /Lücke/ });
    expect(within(gap).getByText('01.02.2027 – 14.02.2027')).toBeInTheDocument();
    expect(within(gap).getByText('14 Tage')).toBeInTheDocument();
    expect(screen.getByText('Geschäftskonto', { selector: 'span' })).toBeInTheDocument();
    expect(screen.queryByText(/Der letzte Kontoauszug endet vor/)).toBeNull();
  });

  it('R-BANK-01/R-BANK-07: an import that skipped unreadable lines is named as not gap-free', async () => {
    const withSkipped: CoverageResponse = {
      ...coverage,
      accounts: [
        {
          ...coverageAccount,
          incomplete: [
            { importId: ID.import, from: '2027-01-01', to: '2027-01-31', rowsInvalid: 2 },
          ],
        },
      ],
    };
    await renderBank('/bank/imports', backend({ coverage: withSkipped }));
    expect(
      await screen.findByText('Import 01.01.2027 – 31.01.2027 unvollständig'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Nicht lesbare Zeilen übersprungen: 2/)).toBeInTheDocument();
  });

  it('WCAG 2.5.3: the accessible name of every gap and confirmation button contains its visible text', async () => {
    const confirmed: CoverageResponse = {
      ...coverage,
      accounts: [
        {
          ...coverageAccount,
          confirmed: [
            {
              id: confirmation.id,
              from: '2027-03-01',
              to: '2027-03-10',
              createdAt: confirmation.createdAt,
            },
          ],
        },
      ],
    };
    await renderBank('/bank/imports', backend({ coverage: confirmed }));
    const table = await screen.findByRole('table', { name: 'Kontoauszüge 2027' });
    const buttons = within(table).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(
      expect.arrayContaining(['Auszug importieren', 'Zurücknehmen']),
    );
    for (const button of buttons) {
      const visible = (button.textContent ?? '').trim();
      expect(visible).not.toBe('');
      expect(button.getAttribute('aria-label') ?? visible).toContain(visible);
    }
  });

  it('R-BANK-07: a gap offers to import the statement; it leads to the import of that account', async () => {
    const user = userEvent.setup();
    const { router } = await renderBank('/bank/imports');
    await user.click(
      await screen.findByRole('button', { name: 'Auszug importieren: 01.02.2027 – 14.02.2027' }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/bank/import');
    });
    expect(router.state.location.search).toMatchObject({ account: ID.business });
  });

  it('R-BANK-07: "Keine Bewegungen" asks with the period in words and then confirms it', async () => {
    const user = userEvent.setup();
    const network = backend();
    await renderBank('/bank/imports', network);
    await user.click(
      await screen.findByRole('button', { name: /^Keine Bewegungen in diesem Zeitraum: / }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Keine Bewegungen in diesem Zeitraum?',
    });
    expect(dialog).toHaveTextContent(
      'Du bestätigst, dass das Konto „Geschäftskonto“ vom 01.02.2027 – 14.02.2027 keine Bewegungen hatte.',
    );
    expect(postsTo(network, '/confirmations')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Keine Bewegungen bestätigen' }));
    await waitFor(() => {
      expect(postsTo(network, '/confirmations')).toHaveLength(1);
    });
    expect(postsTo(network, '/confirmations')[0]?.body).toEqual({
      accountId: ID.business,
      from: '2027-02-01',
      to: '2027-02-14',
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    // The list is read again after the change.
    await waitFor(() => {
      expect(coverageReads(network).length).toBeGreaterThanOrEqual(2);
    });
  });

  it('R-BANK-07: refuses in words when the account has movements in the period; the dialog stays', async () => {
    const user = userEvent.setup();
    const network = backend({
      confirmCoverageReply: () => apiFailure(409, 'BANK_COVERAGE_HAS_MOVEMENTS'),
    });
    await renderBank('/bank/imports', network);
    await user.click(
      await screen.findByRole('button', { name: /^Keine Bewegungen in diesem Zeitraum: / }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Keine Bewegungen bestätigen' }));
    expect(
      await within(dialog).findByText('In diesem Zeitraum hat das Konto Bewegungen'),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('R-BANK-07: a confirmed stretch is hatched in the table as "bestätigt" and can be taken back', async () => {
    const user = userEvent.setup();
    const confirmed: CoverageResponse = {
      ...coverage,
      accounts: [
        {
          ...coverageAccount,
          confirmed: [
            {
              id: confirmation.id,
              from: '2027-02-01',
              to: '2027-02-14',
              createdAt: confirmation.createdAt,
            },
          ],
          gaps: [],
        },
      ],
    };
    const network = backend({ coverage: confirmed });
    await renderBank('/bank/imports', network);
    const table = await screen.findByRole('table', { name: 'Kontoauszüge 2027' });
    expect(within(table).getByText('Keine Bewegungen bestätigt')).toBeInTheDocument();
    expect(within(table).queryByText('Lücke')).toBeNull();
    await user.click(
      within(table).getByRole('button', {
        name: 'Zurücknehmen: Bestätigung für 01.02.2027 – 14.02.2027',
      }),
    );
    await waitFor(() => {
      expect(postsTo(network, `/confirmations/${confirmation.id}/withdraw`)).toHaveLength(1);
    });
  });

  it('R-BANK-07: a read-only member sees the timeline but no buttons for the gap', async () => {
    await renderBank('/bank/imports', backend({ role: 'readonly' }));
    const table = await screen.findByRole('table', { name: 'Kontoauszüge 2027' });
    expect(within(table).getByText('Lücke')).toBeInTheDocument();
    expect(within(table).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Aktion' })).toBeNull();
  });

  it('R-BANK-07: an account without a statement says so and offers the import', async () => {
    const user = userEvent.setup();
    const none: CoverageResponse = {
      ...coverage,
      accounts: [
        {
          ...coverageAccount,
          hasImports: false,
          covered: [],
          gaps: [],
          lastCoveredDay: null,
          daysSinceLastCovered: null,
        },
      ],
    };
    const { router } = await renderBank('/bank/imports', backend({ coverage: none }));
    expect(await screen.findByText('Noch kein Kontoauszug importiert')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Kontoauszüge 2027' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Auszug importieren' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/bank/import');
    });
  });

  it('R-BANK-07: says how old the last statement is when it is stale', async () => {
    const stale: CoverageResponse = {
      ...coverage,
      accounts: [{ ...coverageAccount, daysSinceLastCovered: 23, stale: true }],
    };
    await renderBank('/bank/imports', backend({ coverage: stale }));
    expect(
      await screen.findByText('Der letzte Kontoauszug endet vor 23 Tagen'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Zuletzt abgedeckt: 04.03.2027. Importiere den aktuellen Auszug.'),
    ).toBeInTheDocument();
  });

  it('R-BANK-07: the year can be changed; it goes into the address and the title', async () => {
    const user = userEvent.setup();
    const { router } = await renderBank('/bank/imports');
    await screen.findByRole('table', { name: 'Kontoauszüge 2027' });
    await user.click(screen.getByRole('combobox', { name: 'Jahr' }));
    await user.click(await screen.findByRole('option', { name: '2026' }));
    expect(
      await screen.findByText('Für 2026 gibt es keine Angaben zu diesem Konto.'),
    ).toBeInTheDocument();
    expect(router.state.location.search).toMatchObject({ year: 2026 });
  });

  it('R-BANK-07: the address names one account; the others are left out', async () => {
    const other = { ...coverageAccount, accountId: ID.camt, name: 'Sparkonto Beispielbank' };
    await renderBank(
      `/bank/imports?account=${ID.camt}`,
      backend({ coverage: { ...coverage, accounts: [coverageAccount, other] } }),
    );
    expect(
      await screen.findByText('Sparkonto Beispielbank', { selector: 'span' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Geschäftskonto', { selector: 'span' })).toBeNull();
  });

  it('shows an error with "Erneut versuchen" when the coverage cannot be loaded', async () => {
    const user = userEvent.setup();
    let fail = true;
    const network = backend({
      coverage: () => (fail ? apiFailure(500, 'INTERNAL') : json(coverage)),
    });
    await renderBank('/bank/imports', network);
    expect(
      await screen.findByText('Die Abdeckung konnte nicht geladen werden'),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('table', { name: 'Kontoauszüge 2027' })).toBeInTheDocument();
  });
});
