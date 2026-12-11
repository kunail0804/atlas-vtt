// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { App } from 'obsidian';
import { offeredExperimentalFeatures } from '../../src/app/experimental/forkAlwaysOn';
import { experimentalSettingsSection } from '../../src/app/settings/experimentalSettingsSection';
import { t } from '../../src/app/i18n';
import { SettingsService } from '../../src/app/services/SettingsService';
import { memoryPluginData } from '../mocks/pluginData';

async function loaded(stored: unknown): Promise<SettingsService> {
  const settings = new SettingsService(new App(), undefined, memoryPluginData(stored));
  await settings.initialize();
  return settings;
}

describe('the statblock editor on the fork', () => {
  it('is offered by neither the settings tab nor the command palette, online play by both', async () => {
    const offered = offeredExperimentalFeatures().map(({ id }) => id);
    expect(offered).not.toContain('statblockEditor');
    expect(offered).toContain('onlinePlay');

    const rows = experimentalSettingsSection(await loaded(null)).rows.map(({ name }) => name);
    expect(rows).not.toContain(t('experimental.statblockEditor'));
    expect(rows).toContain(t('experimental.onlinePlay'));
  });

  it('is on although the settings stored it switched off', async () => {
    const settings = await loaded({ experimental: { statblockEditor: false, onlinePlay: false } });
    expect(settings.isExperimentalOn('statblockEditor')).toBe(true);
    expect(settings.isExperimentalOn('onlinePlay')).toBe(false);
  });
});
