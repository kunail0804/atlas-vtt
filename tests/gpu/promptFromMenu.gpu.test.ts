import '../setup/obsidianDom';
import { createElement, type ReactElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { ContextMenuProvider, useContextMenu, type ContextMenuController } from '../../src/app/react/root/ContextMenuContext';
import { promptForText } from '../../src/app/ui/textInputDialog';

const style = document.createElement('style');
style.textContent = css;
beforeAll(() => document.head.append(style));
afterAll(() => style.remove());
afterEach(() => {
  cleanup();
  document.querySelectorAll('.atlas-text-dialog, .modal-container').forEach((element) => element.remove());
});

/** A context menu of the map with one entry, Rename, that asks for a name as the map's menus do. */
function menuAskingName(): { open: () => void; answer: Promise<string | null> } {
  let controller: ContextMenuController | null = null;
  let answered: (name: string | null) => void = () => undefined;
  const answer = new Promise<string | null>((resolve) => { answered = resolve; });
  function Grab(): ReactElement | null {
    controller = useContextMenu();
    return null;
  }
  const host = document.body.createDiv({ cls: 'atlas-vtt-plugin' });
  render(createElement(ContextMenuProvider, null, createElement(Grab)), { container: host });
  const entries = [{ type: 'item' as const, label: 'Rename', onClick: () => { void promptForText({ title: 'Rename map feature', confirmLabel: 'Rename', initialValue: 'Puits' }).then(answered); } }];
  return { open: () => controller!.open(entries, { x: 200, y: 200 }), answer };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// The test of 0.19.0 typed a map feature's new name into nothing: the field had no focus (#262).
describe('a name asked for from a context menu', () => {
  it('has the focus and its text selected once the menu is gone, and takes what is typed at once', async () => {
    const { open, answer } = menuAskingName();
    await act(async () => open());
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    // The menu fades out over its animation.
    await sleep(400);
    const field = document.querySelector<HTMLTextAreaElement>('.atlas-text-dialog__input');
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
    expect([field!.selectionStart, field!.selectionEnd]).toEqual([0, 'Puits'.length]);
    await userEvent.keyboard('Margelle{Enter}');
    expect(await answer).toBe('Margelle');
  });
});
