import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Radio, RadioGroup } from './Radio.tsx';

function Group(props: Partial<React.ComponentProps<typeof RadioGroup>>) {
  return (
    <RadioGroup aria-label="Intervall" {...props}>
      <Radio value="m" label="monatlich" />
      <Radio value="q" label="vierteljährlich" />
      <Radio value="j" label="jährlich" disabled />
    </RadioGroup>
  );
}

describe('RadioGroup', () => {
  it('is a radiogroup with radios named by their label', () => {
    render(<Group defaultValue="m" />);
    expect(screen.getByRole('radiogroup', { name: 'Intervall' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'monatlich' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'vierteljährlich' })).not.toBeChecked();
  });

  it('arrow keys move and choose, Tab leaves the group, disabled choices are skipped', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <>
        <Group defaultValue="m" onValueChange={onValueChange} />
        <button type="button">danach</button>
      </>,
    );
    await user.tab();
    expect(screen.getByRole('radio', { name: 'monatlich' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'vierteljährlich' })).toBeChecked();
    expect(onValueChange).toHaveBeenLastCalledWith('q');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'monatlich' })).toBeChecked();
    await user.tab();
    expect(screen.getByRole('button', { name: 'danach' })).toHaveFocus();
  });

  it('is controlled through `value`', async () => {
    const user = userEvent.setup();
    render(<Group value="m" />);
    await user.click(screen.getByText('vierteljährlich'));
    expect(screen.getByRole('radio', { name: 'monatlich' })).toBeChecked();
  });

  it('marks all radios invalid with `invalid` and shows descriptions', () => {
    render(
      <RadioGroup aria-label="G" invalid>
        <Radio value="a" label="A" description="Die Folge von A." />
      </RadioGroup>,
    );
    expect(screen.getByRole('radiogroup')).toBeInvalid();
    expect(screen.getByText('Die Folge von A.')).toBeInTheDocument();
  });

  it('renders cards with a semibold label and passes className / native attributes', () => {
    render(
      <RadioGroup aria-label="G" variant="card" className="mt-4" data-x="1">
        <Radio value="a" label="Korrigieren" />
      </RadioGroup>,
    );
    expect(screen.getByRole('radiogroup')).toHaveClass('mt-4');
    expect(screen.getByRole('radiogroup')).toHaveAttribute('data-x', '1');
    expect(screen.getByText('Korrigieren')).toHaveClass('font-semibold');
  });

  it('throws a clear error when a Radio is used outside a group', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Radio value="a" label="A" />)).toThrow(/inside a RadioGroup/);
    spy.mockRestore();
  });
});
