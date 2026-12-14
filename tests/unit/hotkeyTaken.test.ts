// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { App } from 'obsidian';
import { setLocale } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';
import { availableHotkeys, canShareHotkey, DEFAULT_MAP_HOTKEYS, type MapHotkeyId } from '../../src/app/keyboard/mapHotkeys';
import { SettingsService } from '../../src/app/services/SettingsService';
import { memoryPluginData } from '../mocks/pluginData';

async function loaded(): Promise<SettingsService> {
  const settings = new SettingsService(new App(), undefined, memoryPluginData(null));
  await settings.initialize();
  return settings;
}

afterEach(() => setLocale('en', TRANSLATIONS));

// The refusal of a key another action holds read in English in a French Obsidian (#232).
describe('a shortcut another action holds', () => {
  it('is refused in the GM\'s language, naming the action that keeps it', async () => {
    setLocale('fr', TRANSLATIONS);
    const settings = await loaded();
    const fog = availableHotkeys(false).find(action => action.id === 'fog')!;
    expect(() => settings.setHotkey('draw', DEFAULT_MAP_HOTKEYS.fog)).toThrow(`Déjà attribué à ${fog.label}. Effacez d'abord ce raccourci.`);
    expect(settings.getHotkeys().draw).toBe(DEFAULT_MAP_HOTKEYS.draw);
    expect(settings.getHotkeys().fog).toBe(DEFAULT_MAP_HOTKEYS.fog);
  });

  it('is refused in English by default', async () => {
    const settings = await loaded();
    expect(() => settings.setHotkey('draw', DEFAULT_MAP_HOTKEYS.fog)).toThrow(/^Already assigned to .+\. Clear that shortcut first\.$/);
  });

  it('is taken where the two actions may share it', async () => {
    const settings = await loaded();
    const ids = availableHotkeys(false).map(action => action.id);
    const pair = ids.flatMap((a): [MapHotkeyId, MapHotkeyId][] => ids.filter(b => b !== a && canShareHotkey(a, b) && DEFAULT_MAP_HOTKEYS[b]).map(b => [a, b]))[0];
    expect(pair).toBeDefined();
    const [a, b] = pair!;
    settings.setHotkey(a, DEFAULT_MAP_HOTKEYS[b]);
    expect(settings.getHotkeys()[a]).toBe(DEFAULT_MAP_HOTKEYS[b]);
    expect(settings.getHotkeys()[b]).toBe(DEFAULT_MAP_HOTKEYS[b]);
  });
});
