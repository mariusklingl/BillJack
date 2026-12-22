import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../Button/index.ts';
import { Input } from '../Input/index.ts';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogItem,
  DialogList,
  DialogTrigger,
  type DialogFooterProps,
} from './Dialog.tsx';

function Example({
  variant = 'confirm',
  tone = 'default',
  confirm,
}: {
  variant?: 'confirm' | 'form';
  tone?: 'default' | 'critical';
  confirm?: Partial<DialogFooterProps['confirm']>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog variant={variant} open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary">Öffnen</Button>
      </DialogTrigger>
      <DialogContent
        tone={tone}
        title="RE-2044 festschreiben?"
        description="Das lässt sich nicht rückgängig machen."
        footer={
          <DialogFooter
            tone={tone}
            note="Ergänze zuerst das Datum."
            confirm={{
              label: 'Festschreiben',
              shortcut: '⌘↵',
              onClick: () => {
                setOpen(false);
              },
              ...confirm,
            }}
          />
        }
      >
        {variant === 'form' ? <Input aria-label="Grund" /> : null}
        <DialogList>
          <DialogItem status="missing">Das Leistungsdatum fehlt.</DialogItem>
        </DialogList>
      </DialogContent>
    </Dialog>
  );
}

describe('Dialog', () => {
  it('confirm: an alertdialog named by its title and described by its sentence', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'RE-2044 festschreiben?' });
    expect(dialog).toHaveAccessibleDescription('Das lässt sich nicht rückgängig machen.');
    expect(screen.queryByRole('button', { name: 'Schließen' })).toBeNull();
  });

  it('puts the first focus on the main action of a confirmation', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('alertdialog');
    expect(screen.getByRole('button', { name: /Festschreiben/ })).toHaveFocus();
  });

  it('Esc cancels and focus returns to the trigger', async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Öffnen' })).toHaveFocus();
  });

  it('traps focus inside while open', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Example />
        <button type="button">draußen</button>
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('⌘↵ runs the main action, but not in a critical dialog', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { unmount } = render(<Example confirm={{ onClick }} />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('alertdialog');
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(onClick).toHaveBeenCalledTimes(1);
    unmount();

    const onCritical = vi.fn();
    render(<Example tone="critical" confirm={{ onClick: onCritical }} />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('alertdialog');
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(onCritical).not.toHaveBeenCalled();
  });

  it('a disabled main action is aria-disabled, stays focusable and does not run', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Example confirm={{ disabled: true, onClick }} />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('alertdialog');
    const main = screen.getByRole('button', { name: /Festschreiben/ });
    expect(main).toHaveAttribute('aria-disabled', 'true');
    await user.click(main);
    expect(onClick).not.toHaveBeenCalled();
    expect(screen.getByText('Ergänze zuerst das Datum.')).toBeInTheDocument();
  });

  it('while loading: cancel is disabled, Esc does nothing and the dialog is busy', async () => {
    const user = userEvent.setup();
    function Busy() {
      return (
        <Dialog open>
          <DialogContent
            busy
            title="RE-2044 festschreiben?"
            footer={<DialogFooter confirm={{ label: 'Festschreiben', loading: true }} />}
          >
            x
          </DialogContent>
        </Dialog>
      );
    }
    render(<Busy />);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('form: a dialog with a close button, focus on the first field', async () => {
    const user = userEvent.setup();
    render(<Example variant="form" />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('dialog', { name: 'RE-2044 festschreiben?' });
    expect(screen.getByRole('textbox', { name: 'Grund' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('critical: shows the warning before the title and a critical main button', async () => {
    const user = userEvent.setup();
    render(<Example tone="critical" confirm={{ label: 'Stornieren' }} />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stornieren' })).toHaveClass('text-status-critical');
  });
});
