import { TFile, type App, type Menu, type Plugin, type TAbstractFile } from 'obsidian';
import { AssetService } from '../services/AssetService';
import { statblockNoteKnown } from '../statblocks/resolve/statblockNote';
import { FenceStatblockNotes } from '../statblocks/notes/fenceStatblockNotes';
import { formatServiceAsset } from '../packages/components/asset-manager/utils/assetFormatters';
import { spawnTokenAsset } from '../packages/components/asset-manager/utils/tokenSpawnService';
import { runInBackground } from '../utils/backgroundTask';
import { showNotice } from '../ui/notice';
import { t } from '../i18n';
import { diceRandom } from '../services/offlineDiceInputs';

/**
 * Adds a creature of the statblock at `path` to the open scene's tracker, beside the map: a copy of
 * the library token that links the statblock, spawned as a placed token is (its statblock's values,
 * the collection's vision defaults, rolled hit points where the rules say so).
 */
export async function addStatblockCombatant(app: App, path: string): Promise<void> {
  const assets = AssetService.getInstance(app);
  const token = (await assets.getTokenAssets()).find((asset) => asset.statblockPath === path);
  if (!token) {
    showNotice(t('initiative.noStatblockToken'));
    return;
  }
  const shown = formatServiceAsset(token, '', app);
  if (shown.type === 'tokens') await spawnTokenAsset({ app, view: null, assetService: assets, random: diceRandom }, shown, 1, 'beside');
}

function addMenuItem(app: App, menu: Menu, file: TAbstractFile): void {
  if (!(file instanceof TFile) || !statblockNoteKnown(app, file)) return;
  menu.addItem((item) => item
    .setTitle(t('initiative.addStatblock'))
    .setIcon('list-plus')
    .onClick(() => runInBackground(addStatblockCombatant(app, file.path), `Adding ${file.path} to initiative`, t('initiative.addStatblockFailed'))));
}

/**
 * The statblock note's file menu item "Add to initiative", for every note Atlas reads as a statblock
 * (`statblockNoteKnown`), fence notes once the vault's first read has reached them. Obsidian drops the
 * handler when the plugin unloads; the fence notes are released with `FenceStatblockNotes.release`.
 */
export function registerStatblockInitiativeMenu(plugin: Plugin): void {
  const { app } = plugin;
  plugin.registerEvent(app.workspace.on('file-menu', (menu, file) => addMenuItem(app, menu, file)));
  app.workspace.onLayoutReady(() => {
    runInBackground(FenceStatblockNotes.forApp(app).scan(), 'Finding statblock fence notes');
  });
}
