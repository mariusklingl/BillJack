import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { contrastOnPaper, formatRatio, HASH, readHexDigits, toColor } from './color.ts';
import { ColorSwatchPicker } from './ColorSwatchPicker.tsx';
import { DOC_SWATCHES } from './swatches.ts';

const hex = (digits: string) => `${HASH}${digits}`;

describe('colour helpers', () => {
  it('reads six hex digits with or without #, in any case; refuses the rest', () => {
    expect(readHexDigits(hex('1f4a5c'))).toBe('1F4A5C');
    expect(readHexDigits('1F4A5C')).toBe('1F4A5C');
    expect(readHexDigits('1F4A5')).toBeNull();
    expect(readHexDigits('1F4A5CC')).toBeNull();
    expect(readHexDigits('GGGGGG')).toBeNull();
    expect(readHexDigits('')).toBeNull();
    expect(toColor('1f4a5c')).toBe(hex('1F4A5C'));
  });

  it('computes the WCAG contrast on white paper', () => {
    expect(contrastOnPaper('000000')).toBeCloseTo(21, 5);
    expect(contrastOnPaper('FFFFFF')).toBeCloseTo(1, 5);
    expect(formatRatio(contrastOnPaper('1F4A5C'))).toBe('9,6');
    expect(formatRatio(4.46)).toBe('4,5');
  });
});

describe('DOC_SWATCHES', () => {
  // The digits mirror color-doc-swatch-1…8 in ui/tokens.css (not read here: Vitest transforms the CSS).
  it('has eight swatches, named by token, each readable on paper (≥ 4,5 : 1)', () => {
    expect(DOC_SWATCHES).toHaveLength(8);
    DOC_SWATCHES.forEach((swatch, index) => {
      expect(swatch.token).toBe(`color-doc-swatch-${String(index + 1)}`);
      const digits = readHexDigits(swatch.value);
      expect(digits).not.toBeNull();
      expect(contrastOnPaper(digits ?? '')).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('ColorSwatchPicker', () => {
  it('is a group named by its legend with eight radios named by their colour', () => {
    render(<ColorSwatchPicker />);
    expect(screen.getByRole('group', { name: 'Akzentfarbe' })).toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(8);
    expect(screen.getByRole('radio', { name: 'Petrol' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Graphit' })).not.toBeChecked();
    expect(screen.getByRole('radiogroup', { name: 'Vorgaben' })).toBeInTheDocument();
  });

  it('keyboard: one tab stop, arrows choose and report the colour', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<ColorSwatchPicker onValueChange={onValueChange} />);
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Petrol' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Tinte' })).toBeChecked();
    expect(onValueChange).toHaveBeenLastCalledWith(hex('24406E'));
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Eigene Farbe' })).toHaveFocus();
  });

  it('shows the chosen colour in the hex field, with the contrast as help', () => {
    render(<ColorSwatchPicker defaultValue={hex('1F4A5C')} />);
    const field = screen.getByRole('textbox', { name: 'Eigene Farbe' });
    expect(field).toHaveValue('1F4A5C');
    expect(field).toHaveAccessibleDescription('Kontrast auf weißem Papier 9,6 : 1 – gut lesbar.');
  });

  it('typing six digits selects the matching swatch; other digits leave all unselected', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<ColorSwatchPicker onValueChange={onValueChange} />);
    const field = screen.getByRole('textbox', { name: 'Eigene Farbe' });
    await user.clear(field);
    await user.type(field, '2f5d46');
    expect(onValueChange).toHaveBeenLastCalledWith(hex('2F5D46'));
    expect(screen.getByRole('radio', { name: 'Tanne' })).toBeChecked();
    await user.clear(field);
    await user.type(field, 'ab12cd');
    expect(onValueChange).toHaveBeenLastCalledWith(hex('AB12CD'));
    expect(
      screen.getAllByRole('radio').filter((radio) => (radio as HTMLInputElement).checked),
    ).toHaveLength(0);
  });

  it('removes a pasted # and caps the input', async () => {
    const user = userEvent.setup();
    render(<ColorSwatchPicker />);
    const field = screen.getByRole('textbox', { name: 'Eigene Farbe' });
    await user.clear(field);
    await user.click(field);
    await user.paste(hex('8a2b36'));
    expect(field).toHaveValue('8A2B36');
    expect(screen.getByRole('radio', { name: 'Weinrot' })).toBeChecked();
  });

  it('reports nothing while typing, and an error on leaving when it is not six digits', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<ColorSwatchPicker onValueChange={onValueChange} />);
    const field = screen.getByRole('textbox', { name: 'Eigene Farbe' });
    await user.clear(field);
    await user.type(field, '1F4A');
    expect(screen.queryByText(/Gib sechs Zeichen/)).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
    await user.tab();
    expect(
      screen.getByText('Gib sechs Zeichen aus 0–9 und A–F ein, z. B. 1F4A5C.'),
    ).toBeInTheDocument();
    expect(field).toBeInvalid();
    await user.type(field, '5C');
    expect(field).toBeValid();
    expect(onValueChange).toHaveBeenLastCalledWith(hex('1F4A5C'));
  });

  it('warns (but accepts) when the colour is too pale for the paper', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<ColorSwatchPicker onValueChange={onValueChange} />);
    const field = screen.getByRole('textbox', { name: 'Eigene Farbe' });
    await user.clear(field);
    await user.type(field, 'FFE08A');
    expect(onValueChange).toHaveBeenLastCalledWith(hex('FFE08A'));
    expect(field).not.toBeInvalid();
    expect(field).toHaveAccessibleDescription(/Prüfen: Auf weißem Papier nur 1,3 : 1/);
    expect(field).toHaveAccessibleDescription(/mindestens 4,5 : 1/);
  });

  it('minContrast sets the limit', () => {
    render(<ColorSwatchPicker defaultValue={hex('1F4A5C')} minContrast={12} />);
    expect(screen.getByRole('textbox', { name: 'Eigene Farbe' })).toHaveAccessibleDescription(
      /Prüfen:.*mindestens 12,0 : 1/,
    );
  });

  it('allowCustom={false} shows only the swatches', () => {
    render(<ColorSwatchPicker allowCustom={false} />);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('can be controlled', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [value, setValue] = useState(hex('1F4A5C'));
      return (
        <>
          <ColorSwatchPicker value={value} onValueChange={setValue} />
          <output>{value}</output>
        </>
      );
    }
    render(<Controlled />);
    await user.click(screen.getByRole('radio', { name: 'Kupfer' }));
    expect(screen.getByRole('status')).toHaveTextContent(hex('7A4517'));
    expect(screen.getByRole('textbox', { name: 'Eigene Farbe' })).toHaveValue('7A4517');
  });

  it('draws the swatches from the theme tokens, a custom set from its values', () => {
    render(
      <ColorSwatchPicker
        swatches={[{ name: 'Eigen', value: hex('123456') }]}
        defaultValue={hex('123456')}
      />,
    );
    const label = screen.getByTitle('Eigen');
    expect(label.style.getPropertyValue('--swatch')).toBe(hex('123456'));
  });

  it('disables everything and passes ref, className and attributes', () => {
    const ref = createRef<HTMLFieldSetElement>();
    render(<ColorSwatchPicker ref={ref} disabled className="mt-2" data-testid="f" />);
    expect(ref.current).toBe(screen.getByTestId('f'));
    expect(screen.getByTestId('f')).toHaveClass('mt-2');
    expect(screen.getByRole('radio', { name: 'Petrol' })).toBeDisabled();
    expect(screen.getByRole('textbox', { name: 'Eigene Farbe' })).toBeDisabled();
  });
});
