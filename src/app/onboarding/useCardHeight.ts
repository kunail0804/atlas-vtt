import { useLayoutEffect, useState, type RefObject } from 'react';

/** Height a card takes before it is measured: about one step of text and its buttons. */
const FIRST_GUESS = 240;

/**
 * The card's own height, measured after each change of its size, so it is placed by the height it
 * has now and not by the one of the step before (a taller step went off the bottom of a low window).
 */
export function useCardHeight(card: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(FIRST_GUESS);
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const measure = (): void => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [card]);
  return height;
}
