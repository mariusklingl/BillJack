import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FormField } from '../FormField/index.ts';
import { DateInput } from './DateInput.tsx';
import { parseGermanDate } from './iso.ts';
import { defaultDatePresets, defaultRangePresets, type DateRangeValue } from './presets.ts';

const TODAY = '2027-06-14';

describe('parseGermanDate', () => {
  it('reads German dates and completes the year', () => {
    expect(parseGermanDate('14.06.2027', TODAY)).toBe('2027-06-14');
    expect(parseGermanDate('14.6.', TODAY)).toBe('2027-06-14');
    expect(parseGermanDate('14.6', TODAY)).toBe('2027-06-14');
    expect(parseGermanDate('1.2.28', TODAY)).toBe('2028-02-01');
    expect(parseGermanDate('2027-06-14', TODAY)).toBe('2027-06-14');
    expect(parseGermanDate('  ', TODAY)).toBeNull();
  });
  it('refuses text and days that do not exist', () => {
    expect(parseGermanDate('31.06.2027', TODAY)).toBeUndefined();
    expect(parseGermanDate('29.02.2027', TODAY)).toBeUndefined();
    expect(parseGermanDate('29.02.2028', TODAY)).toBe('2028-02-29');
    expect(parseGermanDate('morgen', TODAY)).toBeUndefined();
    expect(parseGermanDate('14.13.2027', TODAY)).toBeUndefined();
  });
});

describe('presets', () => {
  it('computes month end, month and quarter from today', () => {
    expect(defaultDatePresets(TODAY).map((p) => p.value)).toEqual(['2027-06-14', '2027-06-30']);
    expect(defaultRangePresets(TODAY).map((p) => p.value)).toEqual([
      { from: '2027-06-01', to: '2027-06-30' },
      { from: '2027-05-01', to: '2027-05-31' },
      { from: '2027-04-01', to: '2027-06-30' },
    ]);
    expect(defaultRangePresets('2028-01-10')[1]?.value).toEqual({
      from: '2027-12-01',
      to: '2027-12-31',
    });
  });
});

describe('DateInput (single)', () => {
  it('shows the ISO value as German text and keeps the placeholder when empty', () => {
    const { rerender } = render(<DateInput today={TODAY} value="2027-06-01" aria-label="Datum" />);
    expect(screen.getByRole('textbox', { name: 'Datum' })).toHaveValue('01.06.2027');
    rerender(<DateInput today={TODAY} value={null} aria-label="Datum" />);
    expect(screen.getByRole('textbox', { name: 'Datum' })).toHaveAttribute(
      'placeholder',
      'TT.MM.JJJJ',
    );
  });

  it('reports an ISO string (never a Date) when the text is completed on leaving', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<DateInput today={TODAY} onValueChange={onValueChange} aria-label="Datum" />);
    const input = screen.getByRole('textbox', { name: 'Datum' });
    await user.type(input, '14.6.');
    expect(onValueChange).not.toHaveBeenCalled();
    await user.tab();
    expect(onValueChange).toHaveBeenCalledWith('2027-06-14');
    expect(typeof onValueChange.mock.calls[0]?.[0]).toBe('string');
    expect(input).toHaveValue('14.06.2027');
  });

  it('sets today with the key T in the field, in any case, and does not type the letter', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<DateInput today={TODAY} onValueChange={onValueChange} aria-label="Datum" />);
    const input = screen.getByRole('textbox', { name: 'Datum' });
    await user.click(input);
    await user.keyboard('t');
    expect(onValueChange).toHaveBeenLastCalledWith('2027-06-14');
    expect(input).toHaveValue('14.06.2027');
    await user.clear(input);
    await user.keyboard('T');
    expect(onValueChange).toHaveBeenLastCalledWith('2027-06-14');
  });

  it('keeps T unreadable when today is outside the limits', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <DateInput today={TODAY} min="2027-07-01" onValueChange={onValueChange} aria-label="Datum" />,
    );
    const input = screen.getByRole('textbox', { name: 'Datum' });
    await user.click(input);
    await user.keyboard('t');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(input).toBeInvalid();
  });

  it('empties to null', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <DateInput
        today={TODAY}
        value="2027-06-01"
        onValueChange={onValueChange}
        aria-label="Datum"
      />,
    );
    await user.clear(screen.getByRole('textbox', { name: 'Datum' }));
    await user.tab();
    expect(onValueChange).toHaveBeenCalledWith(null);
  });

  it('an invalid date stays in the field, marks it invalid and says so', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onUnreadableChange = vi.fn();
    render(
      <DateInput
        today={TODAY}
        onValueChange={onValueChange}
        onUnreadableChange={onUnreadableChange}
        aria-label="Datum"
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Datum' });
    await user.type(input, '31.06.2027');
    await user.tab();
    expect(input).toHaveValue('31.06.2027');
    expect(input).toBeInvalid();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onUnreadableChange).toHaveBeenLastCalledWith(true);
    await user.clear(input);
    await user.type(input, '30.06.2027');
    expect(onUnreadableChange).toHaveBeenLastCalledWith(false);
    await user.tab();
    expect(onValueChange).toHaveBeenCalledWith('2027-06-30');
    expect(input).toBeValid();
  });

  it('min and max: dates outside cannot be typed', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <DateInput
        today={TODAY}
        min="2027-06-01"
        max="2027-06-30"
        onValueChange={onValueChange}
        aria-label="Datum"
      />,
    );
    const input = screen.getByRole('textbox', { name: 'Datum' });
    await user.type(input, '31.05.2027');
    await user.tab();
    expect(input).toBeInvalid();
    expect(onValueChange).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, '01.06.2027');
    await user.tab();
    expect(onValueChange).toHaveBeenCalledWith('2027-06-01');
  });

  it('Esc restores the value before the edit', async () => {
    const user = userEvent.setup();
    render(<DateInput today={TODAY} value="2027-06-01" aria-label="Datum" />);
    const input = screen.getByRole('textbox', { name: 'Datum' });
    await user.type(input, '9');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('01.06.2027');
  });

  it('Alt+↓ opens the calendar on the month of the value, Esc closes and focus returns to the field', async () => {
    const user = userEvent.setup();
    render(<DateInput today={TODAY} value="2027-03-05" aria-label="Datum" />);
    const input = screen.getByRole('textbox', { name: 'Datum' });
    input.focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    const dialog = await screen.findByRole('dialog', { name: 'Kalender' });
    expect(within(dialog).getByText('März 2027')).toBeInTheDocument();
    expect(within(dialog).getByRole('grid')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(input).toHaveFocus();
  });

  it('picking a day in the calendar reports its ISO date and closes', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<DateInput today={TODAY} onValueChange={onValueChange} aria-label="Datum" />);
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /18\. Juni 2027/ }));
    expect(onValueChange).toHaveBeenCalledWith('2027-06-18');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('navigates months with the buttons', async () => {
    const user = userEvent.setup();
    render(<DateInput today={TODAY} aria-label="Datum" />);
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    await user.click(await screen.findByRole('button', { name: 'Nächster Monat' }));
    expect(screen.getByText('Juli 2027')).toBeInTheDocument();
  });

  it('presets: "Heute" and "Monatsende" set the value; a preset outside min is disabled', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <DateInput
        today={TODAY}
        onValueChange={onValueChange}
        aria-label="Datum"
        min="2027-06-10"
        max="2027-06-20"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    expect(await screen.findByRole('button', { name: 'Monatsende' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Heute' }));
    expect(onValueChange).toHaveBeenCalledWith('2027-06-14');
  });

  it('days outside min are disabled in the calendar', async () => {
    const user = userEvent.setup();
    render(<DateInput today={TODAY} min="2027-06-10" aria-label="Datum" />);
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: /, 9\. Juni 2027/ })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /, 10\. Juni 2027/ })).toBeEnabled();
  });

  it('custom presets and presets={[]}', async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <DateInput
        today={TODAY}
        presets={[{ label: 'Jahresende', value: '2027-12-31' }]}
        aria-label="Datum"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    expect(await screen.findByRole('button', { name: 'Jahresende' })).toBeInTheDocument();
    unmount();
    render(<DateInput today={TODAY} presets={[]} aria-label="Datum" />);
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('group', { name: 'Kurzwahl' })).toBeNull();
  });

  it('readOnly hides the calendar button; disabled disables both', () => {
    const { rerender } = render(
      <DateInput today={TODAY} value="2027-06-01" readOnly aria-label="Datum" />,
    );
    expect(screen.queryByRole('button', { name: 'Kalender öffnen' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Datum' })).toHaveAttribute('readonly');
    rerender(<DateInput today={TODAY} disabled aria-label="Datum" />);
    expect(screen.getByRole('textbox', { name: 'Datum' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Kalender öffnen' })).toBeDisabled();
  });

  it('works inside a FormField (label, error) and passes ref and className', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <FormField label="Rechnungsdatum" error="Den 31.06. gibt es nicht.">
        <DateInput today={TODAY} ref={ref} className="max-w-field-min" />
      </FormField>,
    );
    const input = screen.getByRole('textbox', { name: 'Rechnungsdatum' });
    expect(ref.current).toBe(input);
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription('Den 31.06. gibt es nicht.');
  });
});

describe('DateInput (range)', () => {
  function Range({ min }: { min?: string }) {
    const [value, setValue] = useState<DateRangeValue>({ from: null, to: null });
    return (
      <>
        <DateInput
          mode="range"
          today={TODAY}
          value={value}
          onValueChange={setValue}
          {...(min ? { min } : {})}
        />
        <output data-testid="out">{`${value.from ?? '–'}|${value.to ?? '–'}`}</output>
      </>
    );
  }

  it('has two fields von/bis', () => {
    render(<Range />);
    expect(screen.getByRole('textbox', { name: 'Von' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Bis' })).toBeInTheDocument();
  });

  it('two clicks in the calendar set the range (also backwards) and close', async () => {
    const user = userEvent.setup();
    render(<Range />);
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /20\. Juni 2027/ }));
    expect(screen.getByTestId('out')).toHaveTextContent('2027-06-20|–');
    await user.click(within(dialog).getByRole('button', { name: /15\. Juni 2027/ }));
    expect(screen.getByTestId('out')).toHaveTextContent('2027-06-15|2027-06-20');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Bis' })).toHaveValue('20.06.2027');
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
  });

  it('a preset sets both ends', async () => {
    const user = userEvent.setup();
    render(<Range />);
    await user.click(screen.getByRole('button', { name: 'Kalender öffnen' }));
    await user.click(await screen.findByRole('button', { name: 'Dieses Quartal' }));
    expect(screen.getByTestId('out')).toHaveTextContent('2027-04-01|2027-06-30');
  });

  it('an end before the start is refused', async () => {
    const user = userEvent.setup();
    render(<Range />);
    await user.type(screen.getByRole('textbox', { name: 'Von' }), '10.06.2027');
    await user.tab();
    await user.type(screen.getByRole('textbox', { name: 'Bis' }), '01.06.2027');
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Bis' })).toBeInvalid();
    expect(screen.getByTestId('out')).toHaveTextContent('2027-06-10|–');
  });
});
