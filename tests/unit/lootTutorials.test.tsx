// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Atlas' settings as the tours read them: which tours are done, and who listens. */
const tours = vi.hoisted(() => {
  const done = new Set<string>();
  const listeners = new Set<() => void>();
  const settings = {
    shouldShowTutorial: (id: string) => !done.has(id),
    completeTutorial: (id: string) => { done.add(id); for (const listener of [...listeners]) listener(); },
    onChange: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getHotkeys: () => ({}),
  };
  return { done, settings };
});
vi.mock('../../src/app/keyboard/useMapHotkeys', async () => {
  const { useEffect, useState } = await import('react');
  return {
    useAtlasSettings: (explicit?: unknown) => {
      const [, refresh] = useState(0);
      useEffect(() => tours.settings.onChange(() => refresh((n) => n + 1)), []);
      return explicit ?? tours.settings;
    },
    useHotkeyLabels: () => () => 'L',
  };
});

import { LootRollerTutorials } from '../../src/app/react/components/loot/LootRollerTutorials';
import { showsLoot, type ListedLibrary, type SelectedSource } from '../../src/app/react/components/randomTables/tableSelection';
import type { CollectionTable } from '../../src/app/randomTables/TableNoteReader';
import type { LootBase } from '../../src/app/loot/LootBaseReader';
import { t } from '../../src/app/i18n';

afterEach(() => {
  cleanup();
  tours.done.clear();
});

const table = (id: string): CollectionTable => ({ id } as CollectionTable);
const base = { path: 'Loot/Treasure.base' } as LootBase;
const library: ListedLibrary = { items: { bases: [base], tables: [table('Items.md#1')] }, text: [table('Weather.md#1')], generators: [table('Names.md#1')] };
const tableSource = (id: string): SelectedSource => ({ kind: 'table', id, table: table(id) });

describe('the loot tours', () => {
  it('belong to a base or a table of items, never a text table or a generator', () => {
    expect(showsLoot(library, { kind: 'base', id: base.path, base })).toBe(true);
    expect(showsLoot(library, tableSource('Items.md#1'))).toBe(true);
    expect(showsLoot(library, tableSource('Weather.md#1'))).toBe(false);
    expect(showsLoot(library, tableSource('Names.md#1'))).toBe(false);
    expect(showsLoot(library, null)).toBe(false);
  });

  it('count their own steps, and the first roll\'s tour starts at its first step', () => {
    render(<LootRollerTutorials hasRarities={false} rolled={true} />);
    const progress = (): string | null => document.querySelector('.atlas-onboarding-progress__label')?.textContent ?? null;
    expect(progress()).toBe(t('tour.progress', { step: 1, total: 3 }));
    fireEvent.click(screen.getByText(t('tour.next')));
    fireEvent.click(screen.getByText(t('tour.next')));
    expect(progress()).toBe(t('tour.progress', { step: 3, total: 3 }));
    act(() => { fireEvent.click(screen.getByText(t('tour.gotIt'))); });
    expect(tours.done.has('lootRoller')).toBe(true);
    expect(progress()).toBe(t('tour.progress', { step: 1, total: 3 }));
  });
});
