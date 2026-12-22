// A dialog that is mounted only while it is open gives the focus back to nothing when it goes.
// The page remembers what had the focus when the dialog opened and puts it back when it closed.
import { useCallback, useRef } from 'react';

export function useReturnFocus(): { remember: () => void; restore: () => void } {
  const target = useRef<HTMLElement | null>(null);
  const remember = useCallback(() => {
    target.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);
  const restore = useCallback(() => {
    const element = target.current;
    target.current = null;
    // After the dialog has left the tree: until then its own focus trap would win.
    window.setTimeout(() => {
      if (element?.isConnected) element.focus();
    }, 0);
  }, []);
  return { remember, restore };
}
