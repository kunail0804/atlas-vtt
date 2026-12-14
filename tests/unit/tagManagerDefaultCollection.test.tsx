// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TagManager from '../../src/app/packages/components/asset-manager/TagManager';
import { setLocale, t } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';

const calls = vi.hoisted(() => ({ confirms: [] as Array<{ title: string; message: string[] }>, notices: [] as string[], menus: [] as Array<Array<{ label?: string; onClick?: () => void }>> }));
vi.mock('../../src/app/ui/confirmDialog', () => ({ confirmAction: vi.fn(async (options: { title: string; message: string[] }) => { calls.confirms.push(options); return true; }) }));
vi.mock('../../src/app/ui/notice', () => ({ showNotice: (message: string) => { calls.notices.push(message); } }));
vi.mock('../../src/app/react/root/ContextMenuContext', () => ({ openContextMenuGlobal: (entries: Array<{ label?: string; onClick?: () => void }>) => { calls.menus.push(entries); } }));

const COLLECTIONS = [{ id: 'Default', name: 'Default' }, { id: 'Fen', name: 'Fen' }];

function renderManager(onDeleteCollection = vi.fn(async () => undefined)): ReturnType<typeof vi.fn> {
  render(
    <TagManager
      isOpen onClose={() => undefined} tags={{ tokens: [], maps: [], scenes: [], encounters: [], characters: [], notes: [], statblocks: [] } as never}
      initialTab="maps" collections={COLLECTIONS} defaultCollectionId="Default"
      onCreateTag={() => undefined} onCreateCollection={() => undefined} onUpdateTag={() => undefined} onUpdateCollection={() => undefined}
      onDeleteTag={async () => undefined} onDeleteCollection={onDeleteCollection}
    />,
  );
  fireEvent.click(screen.getByText(t('am.manage.collections')));
  return onDeleteCollection;
}

const row = (name: string): HTMLElement => screen.getByText(name).closest('.atlas-item-row') as HTMLElement;
const deleteFromMenu = async (name: string): Promise<void> => {
  fireEvent.contextMenu(row(name));
  const entry = calls.menus.at(-1)!.find((item) => item.label === t('common.delete') || item.label?.startsWith('Delete'))!;
  entry.onClick!();
  await new Promise((resolve) => window.setTimeout(resolve, 0));
};

afterEach(() => {
  cleanup();
  calls.confirms.length = 0;
  calls.notices.length = 0;
  calls.menus.length = 0;
  setLocale('en', TRANSLATIONS);
});

describe('deleting collections in the manager', () => {
  it('refuses the default collection at once, with no dialog saying it goes to the trash', async () => {
    const onDelete = renderManager();
    await deleteFromMenu('Default');
    expect(calls.confirms).toEqual([]);
    expect(calls.notices).toEqual([t('am.collection.defaultUndeletable')]);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('asks as before for another collection', async () => {
    const onDelete = renderManager();
    await deleteFromMenu('Fen');
    expect(calls.confirms).toEqual([expect.objectContaining({ title: t('am.manage.deleteCollection', { name: 'Fen' }), message: [t('am.manage.toTrash')] })]);
    expect(onDelete).toHaveBeenCalledWith('Fen');
  });

  it('deletes only the others of a selection holding the default collection, and says it stays', async () => {
    const onDelete = renderManager();
    for (const name of ['Default', 'Fen']) fireEvent.click(row(name).querySelector('input[type="checkbox"]')!);
    fireEvent.click(screen.getByRole('button', { name: t('am.manage.deleteSelected') }));
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    expect(calls.confirms).toEqual([expect.objectContaining({ title: t('am.manage.deleteCollection', { name: 'Fen' }), message: [t('am.manage.toTrash'), t('am.manage.defaultStays', { name: 'Default' })] })]);
    expect(onDelete.mock.calls).toEqual([['Fen']]);
  });

  it('counts the selection in Obsidian\'s language', () => {
    setLocale('fr', TRANSLATIONS);
    renderManager();
    fireEvent.click(row('Fen').querySelector('input[type="checkbox"]')!);
    expect(document.querySelector('.atlas-selected-count')?.textContent).toBe('1 élément sélectionné');
  });
});
