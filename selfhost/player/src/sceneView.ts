import type { GmMessage, SharedScene } from '../../../src/app/online/protocol/game.ts';
import type { AssetRef } from '../../../src/app/online/protocol/asset.ts';
import type { SharedFog } from '../../../src/app/online/protocol/fog.ts';
import type { SharedGrid } from '../../../src/app/online/protocol/mapLayers.ts';
import { GridSystem } from '../../../src/app/grid/GridSystem.ts';
import type { AssetLoader } from './assets.ts';
import { FogLayer } from './fogLayer.ts';
import { MapLayer } from './mapLayer.ts';
import { frame, type Stage } from './stage.ts';
import type { TokenLayer } from './tokenLayer.ts';
import { PlayerLighting } from './playerLighting.ts';
import { LitMarks } from './litMarks.ts';

/** The map is asked for at most this large; a larger one comes as a scaled copy drawn at its own size. */
const MAP_SIDE = 8192;

/** Whether two references name the same stored object. */
const sameReference = (a: AssetRef, b: AssetRef): boolean => a.id === b.id && a.tiles === b.tiles;

/** What the page tells the player about the scene, outside the canvas. */
export type SceneNotice = 'none' | 'no-scene' | 'loading' | 'lit-failed' | 'map-failed';

/**
 * The shared scene on the canvas: the map, the grid, the tokens and the fog, as the GM's messages
 * say. A lit scene goes through the plugin's lighting (`PlayerLighting`), which keeps the map covered
 * until the players' sight is worked out, so it is never shown unlit.
 */
export class SceneView {
  private readonly stage: Stage;
  private readonly assets: AssetLoader;
  private readonly tokens: TokenLayer;
  private readonly map: MapLayer;
  private readonly fog: FogLayer;
  private readonly notice: (notice: SceneNotice) => void;
  /** Called when another scene (or none) is shown, for what lives beside the canvas. */
  onSceneChange: () => void = () => undefined;
  private grid: GridSystem | null = null;
  private scene: SharedScene | null = null;
  private lastFog: SharedFog | undefined;
  private lastGrid: SharedGrid | null = null;
  private lighting: PlayerLighting | null = null;
  /** Whether the shown lit scene's lighting could not be drawn: said until another scene is shown, the end of the map's load included. */
  private litFailed = false;
  private readonly litMarks: LitMarks;

  constructor(stage: Stage, assets: AssetLoader, tokens: TokenLayer, notice: (notice: SceneNotice) => void) {
    this.stage = stage;
    this.assets = assets;
    this.tokens = tokens;
    this.map = new MapLayer(stage.map);
    this.fog = new FogLayer(stage.fog);
    this.litMarks = new LitMarks(stage.viewport);
    this.notice = notice;
    notice('no-scene');
  }

  get sceneId(): string | null {
    return this.scene?.id ?? null;
  }

  receive(message: GmMessage): void {
    switch (message.t) {
      case 'scene':
        return this.showScene(message.scene);
      case 'tokens':
        if (this.visible(message.scene)) this.tokens.show(message.tokens, message.snap);
        return;
      case 'mine':
        if (message.scene === this.sceneId) this.tokens.setMine(message.tokens, message.bars ?? {});
        return;
      case 'fog':
        if (message.scene !== this.sceneId) return;
        this.lastFog = message.fog;
        return this.drawFog();
      case 'grid':
        if (message.scene !== this.sceneId) return;
        this.lastGrid = message.grid;
        return this.drawGrid();
      case 'live':
        if (this.visible(message.scene)) this.tokens.live(message.tokens);
        return;
      case 'move-refused':
        if (message.scene === this.sceneId) this.tokens.refused(message.id, message.x, message.y);
        return;
      case 'lighting':
        if (message.scene === this.sceneId) this.lighting?.setScene(message);
        return;
      case 'sight':
        if (message.scene === this.sceneId) this.lighting?.setSight(message);
        return;
      case 'doors':
        if (message.scene === this.sceneId) this.litMarks.showDoors(message.doors);
        return;
      case 'sensed':
        if (message.scene === this.sceneId) this.litMarks.showSensed(message.tokens);
        return;
      case 'explored':
        if (message.scene === this.sceneId) this.showExplored(message.png ?? null, message.mask ?? null);
        return;
      default:
        return;
    }
  }

  private visible(scene: string): boolean {
    return this.scene !== null && scene === this.scene.id;
  }

  private showScene(scene: SharedScene | null): void {
    if (scene !== null && this.scene !== null && scene.id === this.scene.id && scene.lit === this.scene.lit && scene.map?.hash === this.scene.map?.hash) {
      // The same image under another reference (its pyramid, then the image itself): only the map loads again.
      if (scene.map !== null && this.scene.map !== null && !sameReference(scene.map, this.scene.map)) {
        this.scene = scene;
        if (this.map.worldRect === null) this.loadMap(scene.id, scene.map);
      }
      return;
    }
    this.scene = scene;
    this.lastFog = undefined;
    this.lighting?.destroy();
    this.lighting = null;
    this.litMarks.clear();
    // The curtain comes before anything of a lit scene: the map loads beneath it.
    this.litFailed = false;
    if (scene?.lit === true) {
      this.lighting = new PlayerLighting(this.stage, `scene-${scene.id}`, () => {
        this.litFailed = true;
        this.notice('lit-failed');
      });
    }
    this.onSceneChange();
    this.tokens.reset(scene?.id ?? null);
    this.fog.clear();
    this.map.show(null);
    this.drawGrid();
    if (scene === null) return this.notice('no-scene');
    if (scene.map === null) return this.notice('none');
    this.loadMap(scene.id, scene.map);
  }

  private loadMap(id: string, ref: AssetRef): void {
    this.notice('loading');
    // This relay serves no tile pyramids: the GM's Atlas hands the map again as one image.
    if (ref.tiles === true) return;
    // A load of an earlier reference, or of an earlier scene, changes nothing.
    const current = (): boolean => this.scene?.id === id && this.scene.map === ref;
    this.assets.image(ref, MAP_SIDE).then((image) => {
      if (!current()) return;
      this.map.show(image);
      this.lighting?.setBounds(image.width, image.height);
      frame(this.stage, image.width, image.height);
      this.drawFog();
      this.drawGrid();
      // Lighting that failed while the map came (on `setBounds`, or before) is still said: the map stays hidden.
      this.notice(this.litFailed ? 'lit-failed' : 'none');
    }).catch(() => {
      if (current()) this.notice('map-failed');
    });
  }

  private drawFog(): void {
    const rect = this.map.worldRect;
    if (rect === null || this.lastFog === undefined || this.scene === null) return;
    this.fog.show(this.lastFog, rect.width, rect.height);
  }

  private drawGrid(): void {
    const grid = this.lastGrid;
    if (grid === null || this.map.worldRect === null || this.scene === null) {
      this.grid?.destroy();
      this.grid = null;
      return;
    }
    const options = {
      type: grid.type, size: grid.size, offsetX: grid.offsetX, offsetY: grid.offsetY,
      color: grid.colour === null ? undefined : Number.parseInt(grid.colour.slice(1), 16),
      alpha: grid.alpha, lineWidth: grid.lineWidth, lineType: grid.lineType, enabled: true,
      cellNumbers: grid.numbers === null ? undefined : { format: grid.numbers.format, opacity: grid.numbers.opacity },
    };
    if (this.grid === null) this.grid = new GridSystem(this.stage.app, this.stage.viewport, this.map, options);
    else this.grid.updateOptions(options);
  }

  /**
   * The explored memory the GM last saved, handed to the lighting as a data URL: inline as base64 PNG
   * (`png`), or a PNG in the asset store (`mask`); none without either.
   */
  private showExplored(png: string | null, mask: AssetRef | null): void {
    if (png !== null) return this.lighting?.setExplored(`data:image/png;base64,${png}`);
    if (mask === null) return this.lighting?.setExplored(null);
    const scene = this.sceneId;
    // The explored memory changes as players explore: kept in the browser, every save would add an entry.
    this.assets.image(mask, null, { persist: false }).then(async (loaded) => {
      if (this.sceneId !== scene) return;
      const reader = new FileReader();
      const url = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('unreadable mask'));
        reader.readAsDataURL(loaded.blob);
      });
      this.lighting?.setExplored(url);
    }).catch(() => undefined);
  }
}
