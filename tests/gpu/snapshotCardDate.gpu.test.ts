import '../setup/obsidianDom';
import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { SnapshotCard } from '../../src/app/react/components/command-palette/SnapshotCard';
import type { SceneSnapshotEntry } from '../../src/app/snapshots/SceneSnapshotService';

const style = document.createElement('style');
style.textContent = css;
beforeAll(() => document.head.append(style));
afterAll(() => style.remove());
afterEach(cleanup);

const SAVED = new Date(2026, 11, 12, 14, 5).getTime();
const entry = { snapshot: { format: 1, id: 's2', name: 'Instantané 2', createdAt: SAVED }, path: 'snap.json', thumbnailPath: null } as unknown as SceneSnapshotEntry;

/** A snapshot card of the Scene snapshots page, with the plugin's own styles, in a box the size the grid gives it. */
function card(): { restore: ReturnType<typeof vi.fn>; rename: ReturnType<typeof vi.fn> } {
  const restore = vi.fn();
  const rename = vi.fn();
  const host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  host.style.cssText = 'position: absolute; left: 20px; top: 20px; width: 260px';
  render(
    createElement(TooltipProvider, { delayDuration: 0 }, createElement(SnapshotCard, {
      entry, thumbnailUrl: null, disabled: false, isRenaming: false,
      onRestore: restore, onStartRename: rename, onFinishRename: () => undefined, onContextMenu: () => undefined,
    })),
    { container: host },
  );
  return { restore, rename };
}

const middle = (element: Element): { x: number; y: number } => {
  const box = element.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

// The test of 0.19.0 never saw the exact date: the caption let the pointer through to the image (#258).
describe('a snapshot card\'s date', () => {
  it('takes the pointer, and its tooltip gives the exact date', async () => {
    card();
    const date = document.querySelector('.atlas-snapshot-card__date')!;
    const { x, y } = middle(date);
    expect(document.elementFromPoint(x, y)).toBe(date);
    await userEvent.hover(date);
    expect((await screen.findAllByText(/Saved/)).length).toBeGreaterThan(0);
  });

  it('shows its tooltip to the keyboard', async () => {
    card();
    const date = document.querySelector<HTMLElement>('.atlas-snapshot-card__date')!;
    // Tab from the image: past the name, to the date.
    await act(async () => document.querySelector<HTMLElement>('.atlas-snapshot-card__image')!.focus());
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(date);
    expect((await screen.findAllByText(/Saved/)).length).toBeGreaterThan(0);
  });

  it('leaves the image\'s click to restore and the name\'s to rename', async () => {
    const { restore, rename } = card();
    const image = document.querySelector('.atlas-snapshot-card__image')!;
    const box = image.getBoundingClientRect();
    // The top of the image, above the caption.
    expect(document.elementFromPoint(box.left + box.width / 2, box.top + 8)?.closest('.atlas-snapshot-card__image')).toBe(image);
    await userEvent.click(image, { position: { x: box.width / 2, y: 8 } });
    expect(restore).toHaveBeenCalledTimes(1);
    await userEvent.click(document.querySelector('.atlas-snapshot-card__name')!);
    expect(rename).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
