// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { EmbedContext, TFile } from 'obsidian';
import { AssetService } from '../../src/app/services/AssetService';
import { EncounterEmbed } from '../../src/app/links/EncounterEmbed';
import { t } from '../../src/app/i18n';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

/** Workspace events as Obsidian's: refs that know their emitter, so a component lets go of them. */
function workspaceEvents(vault: InMemoryApp): { trigger: (name: string) => void; count: () => number } {
  const refs = new Set<{ name: string; callback: () => void; e: unknown }>();
  const emitter = {
    on: (name: string, callback: () => void) => { const ref = { name, callback, e: emitter }; refs.add(ref); return ref; },
    offref: (ref: { name: string; callback: () => void; e: unknown }) => { refs.delete(ref); },
  };
  Object.assign(vault.app.workspace, emitter);
  return { trigger: (name) => { for (const ref of [...refs]) if (ref.name === name) ref.callback(); }, count: () => refs.size };
}

afterEach(() => AssetService.resetInstance());

async function shownEncounter(): Promise<{ vault: InMemoryApp; assets: AssetService; embed: EncounterEmbed; container: HTMLElement; events: ReturnType<typeof workspaceEvents>; id: string }> {
  const vault = createInMemoryApp({ files: {}, folders: ['atlas-vtt/collections'] });
  AssetService.resetInstance();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  await assets.createCollection('Fen');
  const encounter = await assets.createEncounter({ name: 'Ambush', collection: 'Fen', tags: [], tokens: [] });
  const path = `atlas-vtt/collections/Fen/encounters/${encounter.id}.json`;
  const events = workspaceEvents(vault);
  const container = document.createElement('div');
  const embed = new EncounterEmbed({ app: vault.app, containerEl: container } as unknown as EmbedContext, vault.app.vault.getFileByPath(path) as TFile, '');
  await embed.loadFile();
  return { vault, assets, embed, container, events, id: encounter.id };
}

const settled = (): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));

describe('an encounter embedded in a note', () => {
  it('says it is gone and offers nothing once it leaves the library', async () => {
    const { assets, container, events, id } = await shownEncounter();
    expect(container.querySelectorAll('button')).not.toHaveLength(0);

    await assets.deleteAsset(id);
    events.trigger('atlas-vtt:refresh-assets');
    await settled();

    expect(container.querySelector('.atlas-link-embed__meta')?.textContent).toBe(t('atlasLinks.encounterMissing'));
    expect(container.querySelectorAll('button')).toHaveLength(0);
    assets.cancelScheduledChecks();
  });

  it('reads again when its file is deleted', async () => {
    const { vault, assets, container, id } = await shownEncounter();
    const file = vault.app.vault.getFileByPath(`atlas-vtt/collections/Fen/encounters/${id}.json`)!;
    await assets.deleteAsset(id);
    vault.emit('delete', file);
    await settled();

    expect(container.querySelector('.atlas-link-embed__meta')?.textContent).toBe(t('atlasLinks.encounterMissing'));
    assets.cancelScheduledChecks();
  });

  it('lets go of its listeners when it is unloaded', async () => {
    const { embed, events, assets } = await shownEncounter();
    expect(events.count()).toBe(1);
    embed.unload();
    expect(events.count()).toBe(0);
    assets.cancelScheduledChecks();
  });
});
