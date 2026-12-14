import { normalizePath, type App, type WorkspaceLeaf } from 'obsidian';
import { MAX_PREPARED_IMAGES, type AssetRef, type GmMessage, type ScenePrepare } from '../../protocol/index.ts';
import { showNotice } from '../../../ui/notice';
import type { Timers } from '../companionTimers.ts';
import { tabSourceOf } from '../presentedScene.ts';
import type { AssetSalt } from './assetSalt.ts';
import { stagedSceneAssets } from './assetGather.ts';
import { AssetPublisher } from './AssetPublisher.ts';
import type { AssetRefs } from './assetRefs.ts';
import type { CopyState } from './uploadQueue.ts';
import type { MapFocus } from './pyramidPlan.ts';
import { buildMapPyramid } from '../../../pixi/mosaicCanvas/prebuildMosaicCanvas';
import { TesseraDecoderClient } from '../../../pixi/mosaicCanvas/TesseraDecoderClient';
import { call } from '../atlasView.ts';
import { AssetStoreClient } from './storeClient.ts';

/** What a table needs of the account to keep assets in the store for players. */
export interface TableAssets {
  /** The account's token, or null while signed out. */
  token(): string | null;
  readonly salt: Pick<AssetSalt, 'soon' | 'ensure'>;
  /** The relay refused the token. */
  signedOutByServer(): void;
  /** Uploads came to rest: what the store holds may have changed. */
  settled(): void;
}

export interface TablePublisherDeps {
  readonly app: App;
  /** The relay's origin, where the store's routes are. */
  readonly origin: string;
  readonly assets: TableAssets;
  readonly timers: Timers;
  send(body: GmMessage, to?: string): void;
  sendLive(body: GmMessage, key: string, to?: string): void;
  /** The players connected now, and the time the socket's last keep-alive took. */
  connection(): { readonly players: number; readonly latencyMs: number | null };
  /** The ids of the players connected now. */
  connected(): readonly string[];
  /** Assets handed to players can no longer be stored: what names them hands them again. */
  withdrawn(): void;
  /** Where the shared map is looked at now, as shares of it; null: its centre. */
  focus(): MapFocus | null;
  /** How far an asset has come changed. */
  storeChanged(): void;
}

/** Where a tab's renderer looks on its map, as shares of the map image's world rect; null while it cannot say. */
export function viewFocus(renderer: unknown): MapFocus | null {
  const rect = call(renderer, 'getMapRect') as { x: number; y: number; width: number; height: number } | null | undefined;
  const centre = (call(renderer, 'getViewportInstance') as { center?: { x: number; y: number } } | null | undefined)?.center;
  if (rect === null || rect === undefined || centre === undefined || !(rect.width > 0) || !(rect.height > 0)) return null;
  const share = (value: number): number => Math.min(1, Math.max(0, value));
  return { x: share((centre.x - rect.x) / rect.width), y: share((centre.y - rect.y) / rect.height) };
}

/** A table's publisher, reading the vault as Obsidian has it: bytes with `readBinary`, never decoded. */
export function tablePublisher(deps: TablePublisherDeps): AssetPublisher {
  const { app, assets } = deps;
  const fileOf = (path: string): ReturnType<App['vault']['getFileByPath']> => app.vault.getFileByPath(normalizePath(path));
  return new AssetPublisher({
    client: new AssetStoreClient(deps.origin, () => assets.token()),
    pyramids: {
      build: (path) => buildMapPyramid(app, path),
      level: (hash, level, signal) => TesseraDecoderClient.forApp(app).levelReady(hash, level, signal),
      blobs: (hash, tiles) => TesseraDecoderClient.forApp(app).tesseraBlobs(hash, [...tiles]),
      focus: () => deps.focus(),
    },
    salt: assets.salt,
    timers: deps.timers,
    readFile: async (path) => {
      const file = fileOf(path);
      return file === null ? null : new Uint8Array(await app.vault.readBinary(file));
    },
    stat: (path) => {
      const file = fileOf(path);
      return file === null ? null : { mtime: file.stat.mtime, size: file.stat.size };
    },
    connection: () => deps.connection(),
    connected: () => deps.connected(),
    send: (body, to) => deps.send(body, to),
    sendLive: (body, key, to) => deps.sendLive(body, key, to),
    notify: (text) => showNotice(text),
    signedOutByServer: () => assets.signedOutByServer(),
    settled: () => (assets.settled(), deps.storeChanged()),
    shareChanged: () => deps.storeChanged(),
    withdrawn: () => deps.withdrawn(),
  });
}

/** What `OpenScenes` asks of the asset store: to offer a scene's assets, and whether players can have one now. */
export interface OpenScenesStore {
  stage(assets: Parameters<AssetRefs['stage']>[0]): Promise<AssetRef[]>;
  copyState(id: string): CopyState;
}

/**
 * Offers the scenes open in Atlas's map tabs ahead of their turn (ASD-41's last rank): each scene file
 * once while it stays open, the presented one left to the shares that hand it to players. The images of
 * those scenes the store holds are named to players to fetch ahead (`scene-prepare`, #70): only what
 * `stagedSceneAssets` offers (the maps and the art of tokens that are not hidden), so nothing players
 * may not see, and only once stored, so a page never asks the relay for what it does not hold yet.
 */
export class OpenScenes {
  /** The scenes open now, each with the references it offered once they came (none while offering). */
  private readonly staged = new Map<string, readonly AssetRef[]>();
  private presented: string | null = null;
  private hint: string | null = null;

  constructor(private readonly app: App, private readonly store: OpenScenesStore, private readonly send: (body: ScenePrepare, to?: string) => void = () => undefined) {}

  /** Looks at the open map tabs again: a scene opened since is offered, and players hear what to fetch ahead once it changed. */
  check(leaves: readonly WorkspaceLeaf[], presented: string | null): void {
    this.presented = presented;
    const open = new Set<string>();
    for (const leaf of leaves) for (const tab of tabSourceOf(leaf.view)?.getState().tabs ?? []) open.add(tab.filePath);
    for (const path of [...this.staged.keys()]) if (!open.has(path)) this.staged.delete(path);
    for (const path of open) {
      if (path === presented || this.staged.has(path)) continue;
      this.staged.set(path, []);
      void stagedSceneAssets(this.app, path).then((assets) => this.store.stage(assets)).then((refs) => {
        if (this.staged.has(path)) this.staged.set(path, refs);
      });
    }
    const message = this.prepared();
    const text = JSON.stringify(message.assets);
    if (text === this.hint) return;
    this.hint = text;
    this.send(message);
  }

  /** What to fetch ahead, to a player who came. */
  resend(to: string): void {
    const message = this.prepared();
    if (message.assets.length > 0) this.send(message, to);
  }

  /** The stored images of the open scenes but the presented one, each once, as many as one message holds. */
  private prepared(): ScenePrepare {
    const seen = new Set<string>();
    const assets: AssetRef[] = [];
    for (const [path, refs] of this.staged) {
      if (path === this.presented) continue;
      for (const ref of refs) {
        if (assets.length >= MAX_PREPARED_IMAGES || seen.has(ref.id) || this.store.copyState(ref.id).state !== 'ready') continue;
        seen.add(ref.id);
        assets.push(ref);
      }
    }
    return { t: 'scene-prepare', assets };
  }
}
