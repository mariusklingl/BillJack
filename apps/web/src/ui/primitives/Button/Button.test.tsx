import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Lock, Star } from 'lucide-react';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button, IconButton, ToggleButton } from './Button.tsx';
import { ButtonSplit } from './ButtonSplit.tsx';

describe('Button', () => {
  it('is a button with the text as its name and does not submit forms by default', () => {
    render(<Button>Festschreiben</Button>);
    const button = screen.getByRole('button', { name: 'Festschreiben' });
    expect(button).toHaveAttribute('type', 'button');
  });

  it('is operated with Enter and Space', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Zuordnen</Button>);
    await user.tab();
    expect(screen.getByRole('button')).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('shows a shortcut as a hint, not as part of the name, and announces it', () => {
    render(
      <Button variant="primary" shortcut="⌘↵">
        Festschreiben
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Festschreiben' });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Meta+Enter');
    expect(button.querySelector('kbd')).toHaveAttribute('aria-hidden', 'true');
    expect(button.querySelector('kbd')).toHaveClass('text-on-accent');
  });

  it('does not react when disabled and greys out the shortcut', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabled shortcut="B" onClick={onClick}>
        Beleg hochladen
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Beleg hochladen' });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(button.querySelector('kbd')).toHaveClass('text-disabled');
  });

  it('while loading: busy, spinner instead of icon and shortcut, not triggerable again', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading icon={Lock} shortcut="N" onClick={onClick}>
        Zuordnen
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Zuordnen' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button.querySelector('svg.animate-spinner')).toBeInTheDocument();
    expect(button.querySelectorAll('svg')).toHaveLength(1);
    expect(button.querySelector('kbd')).toBeNull();
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('passes ref, className (merged last) and native attributes', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button
        ref={ref}
        className="h-control-sm w-sidebar"
        data-testid="b"
        aria-describedby="why"
        form="f"
      >
        Senden
      </Button>,
    );
    const button = screen.getByTestId('b');
    expect(ref.current).toBe(button);
    expect(button).toHaveClass('w-sidebar', 'h-control-sm');
    expect(button).not.toHaveClass('h-control');
    expect(button).toHaveAttribute('aria-describedby', 'why');
    expect(button).toHaveAttribute('form', 'f');
  });

  it('renders the child with the look of a button (asChild)', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <Button asChild icon={Lock} onClick={onClick}>
        <a href="#rechnungen">Zur Rechnungsliste</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Zur Rechnungsliste' });
    expect(link).toHaveAttribute('href', '#rechnungen');
    expect(link).toHaveClass('h-control', 'border-line-strong');
    expect(link.querySelector('svg')).toBeInTheDocument();
    expect(link).not.toHaveAttribute('type');
    await user.click(link);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('draws every variant with its own classes', () => {
    render(
      <>
        <Button variant="primary">P</Button>
        <Button variant="quiet" size="sm">
          Q
        </Button>
        <Button variant="critical">C</Button>
        <Button variant="link">L</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'P' })).toHaveClass('bg-accent', 'text-on-accent');
    expect(screen.getByRole('button', { name: 'Q' })).toHaveClass(
      'text-accent-text',
      'h-control-sm',
      'px-1.5',
    );
    expect(screen.getByRole('button', { name: 'C' })).toHaveClass('text-status-critical');
    expect(screen.getByRole('button', { name: 'L' })).toHaveClass('h-auto', 'p-0');
  });
});

describe('IconButton', () => {
  it('takes its name from the required label', () => {
    render(<IconButton icon={Lock} label="Position entfernen" />);
    expect(screen.getByRole('button', { name: 'Position entfernen' })).toBeInTheDocument();
  });

  it('is square and gets wider with a shortcut', () => {
    render(
      <>
        <IconButton icon={Lock} label="Eins" />
        <IconButton icon={Lock} label="Zwei" size="sm" shortcut="J" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Eins' })).toHaveClass('w-control');
    const withKey = screen.getByRole('button', { name: 'Zwei' });
    expect(withKey).toHaveClass('w-auto');
    expect(withKey).toHaveAttribute('aria-keyshortcuts', 'J');
  });

  it('names an icon button with a key mark by its label alone; the mark is decoration', () => {
    render(<IconButton icon={Lock} label="Schließen" shortcut="Esc" />);
    const button = screen.getByRole('button', { name: 'Schließen' });
    expect(button).not.toHaveAttribute('aria-label');
    expect(button).toHaveTextContent('Schließen');
    expect(button.querySelector('kbd')).toHaveAttribute('aria-hidden', 'true');
  });

  it('supports disabled, loading, ref, className and native attributes', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    const { rerender } = render(
      <IconButton
        ref={ref}
        icon={Lock}
        label="Löschen"
        disabled
        onClick={onClick}
        className="ml-2"
        data-x="1"
      />,
    );
    const button = screen.getByRole('button', { name: 'Löschen' });
    expect(ref.current).toBe(button);
    expect(button).toBeDisabled();
    expect(button).toHaveClass('ml-2');
    expect(button).toHaveAttribute('data-x', '1');
    rerender(<IconButton icon={Lock} label="Löschen" loading onClick={onClick} />);
    expect(screen.getByRole('button', { name: 'Löschen' })).toHaveAttribute('aria-busy', 'true');
    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('ToggleButton', () => {
  function Favourite() {
    const [pressed, setPressed] = useState(false);
    return (
      <ToggleButton
        pressed={pressed}
        onPressedChange={setPressed}
        icon={Star}
        label={pressed ? 'Bewirtung aus den Favoriten nehmen' : 'Bewirtung als Favorit merken'}
      />
    );
  }

  it('holds a state with aria-pressed and is switched with the keyboard', async () => {
    const user = userEvent.setup();
    render(<Favourite />);
    const off = screen.getByRole('button', { name: 'Bewirtung als Favorit merken' });
    expect(off).toHaveAttribute('aria-pressed', 'false');
    await user.tab();
    await user.keyboard(' ');
    const on = screen.getByRole('button', { name: 'Bewirtung aus den Favoriten nehmen' });
    expect(on).toHaveAttribute('aria-pressed', 'true');
    expect(on).toHaveClass('aria-pressed:text-accent-text');
    expect(on.querySelector('svg')).toHaveClass('group-aria-pressed/button:fill-current');
    await user.keyboard('{Enter}');
    expect(
      screen.getByRole('button', { name: 'Bewirtung als Favorit merken' }),
    ).toBeInTheDocument();
  });

  it('can be disabled and passes ref, className and native attributes', async () => {
    const user = userEvent.setup();
    const onPressedChange = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <ToggleButton
        ref={ref}
        pressed={false}
        onPressedChange={onPressedChange}
        icon={Star}
        label="Favorit"
        disabled
        className="ml-2"
        data-x="1"
      />,
    );
    const button = screen.getByRole('button', { name: 'Favorit' });
    expect(ref.current).toBe(button);
    expect(button).toBeDisabled();
    expect(button).toHaveClass('ml-2');
    expect(button).toHaveAttribute('data-x', '1');
    await user.click(button);
    expect(onPressedChange).not.toHaveBeenCalled();
  });

  it('shows text next to the icon when given', () => {
    render(
      <ToggleButton
        pressed
        onPressedChange={() => {}}
        icon={Star}
        label="Favorit aus den Favoriten nehmen"
      >
        Favorit
      </ToggleButton>,
    );
    expect(
      screen.getByRole('button', { name: 'Favorit aus den Favoriten nehmen' }),
    ).toHaveTextContent('Favorit');
  });
});

describe('ButtonSplit', () => {
  it('has two tab stops; the arrow half announces a menu', async () => {
    const user = userEvent.setup();
    render(
      <ButtonSplit>
        <ButtonSplit.Main variant="primary">Senden</ButtonSplit.Main>
        <ButtonSplit.Trigger variant="primary" label="Weitere Versandarten" />
      </ButtonSplit>,
    );
    await user.tab();
    expect(screen.getByRole('button', { name: 'Senden' })).toHaveFocus();
    await user.tab();
    const trigger = screen.getByRole('button', { name: 'Weitere Versandarten' });
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveClass('border-l-line-on-accent');
  });

  it('passes className, ref-able children and native attributes to the group', () => {
    render(
      <ButtonSplit className="ml-2" aria-label="Senden" data-x="1">
        <ButtonSplit.Main>Senden</ButtonSplit.Main>
        <ButtonSplit.Trigger label="Mehr" disabled />
      </ButtonSplit>,
    );
    const group = screen.getByRole('group', { name: 'Senden' });
    expect(group).toHaveClass('ml-2');
    expect(group).toHaveAttribute('data-x', '1');
    expect(screen.getByRole('button', { name: 'Mehr' })).toBeDisabled();
  });
});
