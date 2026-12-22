import { Dialog } from 'radix-ui';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';

// The frame of every page behind the sign-in: skip link, navigation column (a drawer under
// 768 px), the bar on top and the content. It owns what depends on the screen: which width the
// column has, whether it is a drawer, and where the focus goes. Spec: components/AppShell.

const NARROW = '(max-width: 767px)';
const MEDIUM = '(max-width: 1023px)';
const STORAGE_KEY = 'billjack.sidebar';

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => {
        list.removeEventListener('change', notify);
      };
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Reads and writes the one non-secret preference: collapsed or not. */
function readPreference(): 'collapsed' | 'expanded' | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'collapsed' || value === 'expanded' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Collapsed state of the column: what the person chose (remembered), else collapsed on medium
 * screens (768–1023 px) and expanded on wide ones.
 */
export function useSidebarPreference(): {
  collapsed: boolean;
  setCollapsed: (value: boolean) => void;
} {
  const medium = useMedia(MEDIUM);
  const [choice, setChoice] = useState(readPreference);
  const setCollapsed = useCallback((value: boolean) => {
    const next = value ? 'collapsed' : 'expanded';
    setChoice(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage blocked: the choice lives until the page is closed
    }
  }, []);
  return { collapsed: choice ? choice === 'collapsed' : medium, setCollapsed };
}

export type AppShellProps = {
  /** Gets the state to draw the navigation for: collapsed on wide screens, never in the drawer. */
  sidebar: (state: {
    collapsed: boolean;
    setCollapsed: (value: boolean) => void;
    drawer: boolean;
  }) => ReactNode;
  /** The bar; gets the drawer state to wire the navigation button. */
  topBar: (state: {
    drawerOpen: boolean;
    toggleDrawer: () => void;
    drawerId: string;
    narrow: boolean;
  }) => ReactNode;
  children: ReactNode;
  skipLabel?: string;
  drawerLabel?: string;
  className?: string;
};

export function AppShell({
  sidebar,
  topBar,
  children,
  skipLabel = 'Zum Inhalt springen',
  drawerLabel = 'Navigation',
  className,
}: AppShellProps) {
  const narrow = useMedia(NARROW);
  const { collapsed, setCollapsed } = useSidebarPreference();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerId = useId();
  const main = useRef<HTMLElement>(null);
  const [opener, setOpener] = useState<HTMLElement | null>(null);

  const toggleDrawer = useCallback(() => {
    setOpener(document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setDrawerOpen((open) => !open);
  }, []);

  // Growing past the breakpoint with the drawer open would leave a stuck scrim.
  useEffect(() => {
    const list = window.matchMedia(NARROW);
    const close = () => {
      setDrawerOpen(false);
    };
    list.addEventListener('change', close);
    return () => {
      list.removeEventListener('change', close);
    };
  }, []);

  return (
    <div className={cn('flex h-screen w-full bg-surface text-body text-default', className)}>
      <button
        type="button"
        className="text-button fixed start-2 top-2 z-dialog -translate-y-16 rounded-control border-hairline border-line-strong bg-surface-raised px-3.5 py-2 focus:translate-y-0"
        onClick={() => {
          main.current?.focus();
        }}
      >
        {skipLabel}
      </button>
      {narrow ? null : sidebar({ collapsed, setCollapsed, drawer: false })}
      <div className="flex min-w-0 flex-1 flex-col">
        {topBar({
          drawerOpen,
          toggleDrawer,
          drawerId,
          narrow,
        })}
        <main
          ref={main}
          id="main"
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-y-auto px-8 py-6 outline-none max-narrow:px-4 max-narrow:py-4"
        >
          {children}
        </main>
      </div>
      {narrow ? (
        <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-scrim bg-scrim" />
            <Dialog.Content
              id={drawerId}
              aria-describedby={undefined}
              onCloseAutoFocus={(event) => {
                // Focus goes back to the button that opened the drawer (it is not a Dialog.Trigger).
                event.preventDefault();
                opener?.focus();
              }}
              className="fixed inset-y-0 start-0 z-dialog flex w-sidebar max-w-full"
            >
              <Dialog.Title className="sr-only">{drawerLabel}</Dialog.Title>
              {/* A click on a link inside closes the drawer (the page changes behind it). */}
              <div
                role="presentation"
                className="flex h-full w-full"
                onClickCapture={(event) => {
                  if (event.target instanceof Element && event.target.closest('a')) {
                    setDrawerOpen(false);
                  }
                }}
              >
                {sidebar({ collapsed: false, setCollapsed, drawer: true })}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : null}
    </div>
  );
}
