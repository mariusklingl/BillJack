import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { IconButton } from '../Button/index.ts';
import { Ellipsis } from 'lucide-react';
import { Tooltip, TooltipBubble, TooltipProvider } from './Tooltip.tsx';

describe('Tooltip', () => {
  it('opens at once on keyboard focus, describes the trigger and closes with Escape', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Weitere Aktionen" shortcut="J">
        <IconButton variant="quiet" icon={Ellipsis} label="Mehr" />
      </Tooltip>,
    );
    expect(screen.queryByRole('tooltip')).toBeNull();
    await user.tab();
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Weitere Aktionen');
    expect(screen.getByRole('button', { name: 'Mehr' })).toHaveAccessibleDescription(
      /Weitere Aktionen/,
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens on hover only after a delay', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Drucken">
        <IconButton variant="quiet" icon={Ellipsis} label="Mehr" />
      </Tooltip>,
    );
    await user.hover(screen.getByRole('button', { name: 'Mehr' }));
    expect(screen.queryByRole('tooltip')).toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Drucken');
  });

  it('works inside a TooltipProvider and shows the reason line', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <Tooltip content="Noch nicht möglich" sub="Das Leistungsdatum fehlt.">
          <button type="button" aria-disabled="true">
            Festschreiben
          </button>
        </Tooltip>
      </TooltipProvider>,
    );
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Das Leistungsdatum fehlt.');
  });
});

describe('TooltipBubble', () => {
  it('shows a sequence as a group named by its keys', () => {
    render(<TooltipBubble content="Zu Rechnungen" shortcut={['G', 'R']} />);
    expect(screen.getByRole('group')).toHaveAccessibleName('G, dann R');
  });

  it('passes className', () => {
    const { container } = render(<TooltipBubble content="x" className="mt-2" />);
    expect(container.firstElementChild).toHaveClass('mt-2');
  });
});
