// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { lootBasesAvailable, onLootBasesReturned, registerLootQueryView } from '../../src/app/loot/lootQueryView';
import { LOOT_QUERY_VIEW } from '../../src/app/loot/lootBaseQuery';

/** Obsidian's Bases core plugin as Atlas sees it: turning it off forgets every plugin's view. */
function basesCore(): { on: boolean; views: Map<string, unknown>; registerCalls: number } {
  return { on: true, views: new Map(), registerCalls: 0 };
}

let bases: ReturnType<typeof basesCore>;
let changed: Array<() => void>;
let cleanups: Array<() => void>;

/** Bases switched in Obsidian's core plugins, which announces it with `post-processor-change`. */
function switchBases(on: boolean): void {
  bases.on = on;
  if (!on) bases.views.clear();
  for (const listener of changed) listener();
}

beforeEach(() => {
  bases = basesCore();
  changed = [];
  cleanups = [];
  const app = {
    internalPlugins: {
      getEnabledPluginById: (id: string) => (id === 'bases' && bases.on
        ? { getRegistration: (viewId: string) => bases.views.get(viewId) ?? null }
        : null),
    },
    workspace: { on: (name: string, callback: () => void) => { if (name === 'post-processor-change') changed.push(callback); return {}; } },
  };
  const plugin = {
    app,
    registerEvent: () => undefined,
    register: (cleanup: () => void) => { cleanups.push(cleanup); },
    registerBasesView: (viewId: string, registration: unknown) => {
      if (!bases.on) return false;
      bases.registerCalls++;
      if (bases.views.has(viewId)) throw new Error('Obsidian refuses a second registration');
      bases.views.set(viewId, registration);
      return true;
    },
  } as unknown as Plugin;
  registerLootQueryView(plugin);
});

afterEach(() => { for (const cleanup of cleanups) cleanup(); });

describe('loot bases while Bases is turned off and on', () => {
  it('registers Atlas\'s view at start, once', () => {
    expect(lootBasesAvailable()).toBe(true);
    expect(lootBasesAvailable()).toBe(true);
    expect(bases.registerCalls).toBe(1);
    expect(bases.views.has(LOOT_QUERY_VIEW)).toBe(true);
  });

  it('says Bases is off while it is', () => {
    switchBases(false);
    expect(lootBasesAvailable()).toBe(false);
  });

  it('registers the view again once Bases is back on, once, and tells the open readers', () => {
    const reread = vi.fn();
    onLootBasesReturned(reread);
    switchBases(false);
    expect(reread).not.toHaveBeenCalled();
    switchBases(true);
    expect(bases.views.has(LOOT_QUERY_VIEW)).toBe(true);
    expect(bases.registerCalls).toBe(2);
    expect(reread).toHaveBeenCalledTimes(1);
    expect(lootBasesAvailable()).toBe(true);
    expect(bases.registerCalls).toBe(2);
  });

  it('registers again when asked, also where Obsidian never said Bases came back', () => {
    bases.views.clear();
    expect(lootBasesAvailable()).toBe(true);
    expect(bases.views.has(LOOT_QUERY_VIEW)).toBe(true);
  });

  it('tells no reader once it stopped listening', () => {
    const reread = vi.fn();
    const stop = onLootBasesReturned(reread);
    stop();
    switchBases(false);
    switchBases(true);
    expect(reread).not.toHaveBeenCalled();
  });
});
