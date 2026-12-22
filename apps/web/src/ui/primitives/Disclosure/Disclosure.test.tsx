import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Input } from '../Input/index.ts';
import { Disclosure } from './Disclosure.tsx';

describe('Disclosure', () => {
  it('is a button that announces whether it is expanded and hides its content when closed', () => {
    render(
      <Disclosure title="Weitere Felder">
        <Input aria-label="Kostenstelle" />
      </Disclosure>,
    );
    const button = screen.getByRole('button', { name: 'Weitere Felder' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('textbox', { name: 'Kostenstelle' })).toBeNull();
  });

  it('opens and closes with Enter and Space and keeps the focus on the button', async () => {
    const user = userEvent.setup();
    render(
      <Disclosure title="Weitere Felder">
        <Input aria-label="Kostenstelle" />
      </Disclosure>,
    );
    await user.tab();
    const button = screen.getByRole('button', { name: 'Weitere Felder' });
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('textbox', { name: 'Kostenstelle' })).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-controls');
    await user.keyboard(' ');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('can start open and be controlled from outside', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <Disclosure
          title="Weitere Felder"
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        >
          Inhalt
        </Disclosure>
      );
    }
    render(<Controlled />);
    expect(screen.getByText('Inhalt')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Weitere Felder' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Inhalt')).toBeNull();
  });

  it('defaultOpen shows the content at once', () => {
    render(
      <Disclosure title="Weitere Felder" defaultOpen>
        Inhalt
      </Disclosure>,
    );
    expect(screen.getByText('Inhalt')).toBeInTheDocument();
  });

  it('turns the chevron when open (state, not a helper class)', async () => {
    const user = userEvent.setup();
    render(<Disclosure title="Weitere Felder">x</Disclosure>);
    const button = screen.getByRole('button', { name: 'Weitere Felder' });
    expect(button).toHaveAttribute('data-state', 'closed');
    await user.click(button);
    expect(button).toHaveAttribute('data-state', 'open');
    expect(button.querySelector('svg')).toHaveClass('group-data-[state=open]/disclosure:rotate-0');
  });

  it('passes ref and native attributes to the button, className to it and rootClassName to the block', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Disclosure
        ref={ref}
        title="Weitere Felder"
        className="ps-1"
        rootClassName="mt-4"
        data-x="1"
        disabled
      >
        x
      </Disclosure>,
    );
    const button = screen.getByRole('button', { name: 'Weitere Felder' });
    expect(ref.current).toBe(button);
    expect(button).toHaveClass('ps-1');
    expect(button).toHaveAttribute('data-x', '1');
    expect(button).toBeDisabled();
    expect(button.parentElement).toHaveClass('mt-4');
  });
});
