import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../Button/index.ts';
import { Input } from '../Input/index.ts';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetPanel,
  SheetSection,
  SheetTrigger,
} from './Sheet.tsx';

function Detail({ onSave }: { onSave?: () => void }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button>Öffnen</Button>
      </SheetTrigger>
      <SheetContent
        title="Bäckerei Sonnenkorn"
        status={<span>Offen</span>}
        meta="Bewegung vom 11.06.2027 · Geschäftskonto"
        footerStart={<Button variant="quiet">Ignorieren</Button>}
        footer={
          <>
            <SheetClose asChild>
              <Button>Abbrechen</Button>
            </SheetClose>
            <Button variant="primary" data-sheet-main onClick={onSave}>
              Speichern
            </Button>
          </>
        }
      >
        <SheetSection label="Angaben" action={<a href="#protokoll">Ganzes Protokoll</a>}>
          <p>Überweisung</p>
        </SheetSection>
        <Input aria-label="Name" defaultValue="Bäckerei Sonnenkorn" />
      </SheetContent>
    </Sheet>
  );
}

describe('Sheet', () => {
  it('opens as a modal dialog named by its title, with meta, status and sections', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Bäckerei Sonnenkorn' });
    expect(dialog).toHaveTextContent('Bewegung vom 11.06.2027 · Geschäftskonto');
    expect(
      screen.getByRole('heading', { name: 'Bäckerei Sonnenkorn', level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Angaben' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ganzes Protokoll' })).toBeInTheDocument();
  });

  it('puts the first focus in the first field and closes with Esc, returning the focus', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    const trigger = screen.getByRole('button', { name: 'Öffnen' });
    await user.click(trigger);
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('has a close button (Esc closes, too) that closes the sheet', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const close = await screen.findByRole('button', { name: 'Schließen' });
    await user.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the Esc mark at the close button without changing its name', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const close = await screen.findByRole('button', { name: 'Schließen' });
    expect(close).toHaveAttribute('aria-keyshortcuts', 'Escape');
    expect(close).toHaveTextContent('Esc');
    expect(close.querySelector('kbd')).toHaveAttribute('aria-hidden', 'true');
  });

  it('slides in and out (classes of the motion utilities)', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    expect((await screen.findByRole('dialog')).className).toContain('animate-sheet-in');
  });

  it('closes with a SheetClose button in the footer', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await user.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('traps the focus inside while open', async () => {
    const user = userEvent.setup();
    render(<Detail />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    const dialog = await screen.findByRole('dialog');
    for (let i = 0; i < 8; i += 1) {
      await user.tab();
      expect(dialog).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it('⌘↵ triggers the main action of the footer', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<Detail onSave={onSave} />);
    await user.click(screen.getByRole('button', { name: 'Öffnen' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('can be controlled from outside', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent title="Kontakt bearbeiten">Inhalt</SheetContent>
        </Sheet>
      );
    }
    render(<Controlled />);
    expect(await screen.findByRole('dialog', { name: 'Kontakt bearbeiten' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('SheetPanel', () => {
  it('is the same look in the flow; footer parts are optional', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <SheetPanel ref={ref} title="Lädt" className="ml-2" data-testid="p">
        Inhalt
      </SheetPanel>,
    );
    expect(ref.current).toBe(screen.getByTestId('p'));
    expect(screen.getByTestId('p')).toHaveClass('ml-2', 'w-sheet');
    expect(screen.getByRole('heading', { name: 'Lädt' })).toBeInTheDocument();
    expect(screen.getByTestId('p').querySelectorAll('.border-t-hairline')).toHaveLength(0);
  });

  it('calls onClose from its close button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<SheetPanel title="Statisch" onClose={onClose} footer={<Button>OK</Button>} />);
    await user.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('SheetSection', () => {
  it('names the region after its label and passes className and attributes', () => {
    render(
      <SheetSection label="Verlauf" className="mt-2" data-testid="s">
        x
      </SheetSection>,
    );
    expect(screen.getByRole('region', { name: 'Verlauf' })).toBe(screen.getByTestId('s'));
    expect(screen.getByTestId('s')).toHaveClass('mt-2');
  });
});
