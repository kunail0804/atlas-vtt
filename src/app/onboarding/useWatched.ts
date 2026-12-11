import { useEffect, useState } from 'react';
import { isElementShown } from '../platform/elementShown';

/** A view in a tab behind another is `display: none`; its tour waits until the tab comes to the front. */
export function isOnScreen(root: HTMLElement): boolean {
  return isElementShown(root);
}

/**
 * An Obsidian modal stands open in the view's window (the changelog Atlas opens after an update, a
 * dialog): a tour over it would take its clicks, so a tour that has not begun waits for it to close.
 */
export function modalOpenOver(root: HTMLElement): boolean {
  return root.ownerDocument.querySelector('.modal-container') !== null;
}

/** The start page shows and no modal stands over it: the welcome tour may begin. */
export function isFreeForTour(root: HTMLElement): boolean {
  return isOnScreen(root) && !modalOpenOver(root);
}

/** A fact about a view's DOM that no store holds (online play mounts its controls itself), read twice a second. */
export function useWatched(root: HTMLElement | null, read: (root: HTMLElement) => boolean): boolean {
  const [value, setValue] = useState(() => root !== null && read(root));
  useEffect(() => {
    const check = (): void => setValue(root !== null && read(root));
    check();
    const timer = window.setInterval(check, 500);
    return () => window.clearInterval(timer);
  }, [root, read]);
  return value;
}
