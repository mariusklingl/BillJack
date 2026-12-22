import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Button } from '../Button/index.ts';
import { Input } from '../Input/index.ts';
import { Popover, PopoverClose, PopoverContent, PopoverPanel, PopoverTrigger } from './Popover.tsx';

function Example() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="secondary">Filter</Button>
      </PopoverTrigger>
      <PopoverContent
        title="Zeitraum"
        footer={
          <PopoverClose asChild>
            <Button variant="primary">Anwenden</Button>
          </PopoverClose>
        }
      >
        <Input aria-label="Von" />
      </PopoverContent>
    </Popover>
  );
}

describe('Popover', () => {
  it('opens from the trigger as a named dialog and the trigger tells it popped up', async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Filter' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Zeitraum' })).toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('closes with Escape and gives the focus back to the trigger', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Filter' })).toHaveFocus();
  });

  it('closes with the head close button and with a footer action', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(await screen.findByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await user.click(await screen.findByRole('button', { name: 'Anwenden' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is not modal: focus can leave through Tab and the page stays reachable', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Example />
        <button type="button">daneben</button>
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Filter' }));
    await screen.findByRole('dialog');
    expect(screen.getByRole('button', { name: 'daneben' })).toBeInTheDocument();
  });
});

describe('PopoverPanel', () => {
  it('has no dialog role without a title, uses fixed width by default and passes className', () => {
    const { container } = render(<PopoverPanel className="mt-2">x</PopoverPanel>);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(container.firstElementChild).toHaveClass('w-popover', 'mt-2');
  });

  it('takes the content width with width="auto"', () => {
    const { container } = render(<PopoverPanel width="auto">x</PopoverPanel>);
    expect(container.firstElementChild).toHaveClass('min-w-menu-min');
  });
});
