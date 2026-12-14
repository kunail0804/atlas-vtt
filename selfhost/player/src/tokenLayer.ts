import { Circle, Container, Graphics, Sprite, Text, type FederatedPointerEvent } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { LivePlace } from '../../../src/app/online/protocol/live.ts';
import type { PlayerMessage } from '../../../src/app/online/protocol/game.ts';
import type { SharedToken } from '../../../src/app/online/protocol/tokens.ts';
import type { SnapGrid } from '../../../src/app/online/protocol/moves.ts';
import { snapTokenToGrid } from '../../../src/app/encounters/encounterFormation.ts';
import type { SharedBar } from '../../../src/app/online/protocol/tokenUI.ts';
import { loadedTokenRingTexture, loadTokenRingTexture } from '../../../src/app/pixi/token-renderer/tokenRingTexture.ts';
import { destroyTree } from '../../../src/app/pixi/utils/destroyTree.ts';
import type { AssetLoader } from './assets.ts';
import { TokenArt } from './tokenArt.ts';
import { PendingDrops } from './tokenDrops.ts';
import { drawTokenUI } from './tokenUI.ts';

/** Drags go out at most this often, as the GM's own live messages do (`LIVE_INTERVAL_MS`). */
const DRAG_INTERVAL_MS = 33;

/** The player's own drag under way: the token, where it was taken from and where it is now (world pixels). */
export interface OwnDrag {
  readonly id: string;
  readonly from: { readonly x: number; readonly y: number };
  readonly at: { readonly x: number; readonly y: number };
}

interface Drawn {
  token: SharedToken;
  readonly group: Container;
  /** Everything drawn around the art (placeholder disc, ring, bars, conditions, name), rebuilt as one. */
  readonly decor: Container;
  readonly art: TokenArt;
  /** What the decor was last drawn from (`lookOf`); null draws it again. */
  look: string | null;
}

/**
 * The tokens the players see, in the GM's drawing order. A player drags only their own tokens:
 * the page sends where the token is while it moves (`drag`) and where it was put down (`move`);
 * the GM checks the move and the next token list says where it stands, while the token waits at its
 * drop (`PendingDrops`).
 */
export class TokenLayer {
  private readonly layer: Container;
  private readonly viewport: Viewport;
  private readonly assets: AssetLoader;
  private readonly send: (message: PlayerMessage) => void;
  private readonly drawn = new Map<string, Drawn>();
  private mine = new Set<string>();
  /** The bars of the player's own tokens as their owner sees them, by id: shown in place of those everyone sees. */
  private ownBars: Readonly<Record<string, readonly SharedBar[]>> = {};
  private scene: string | null = null;
  /** The grid a drop snaps to, as the last list gave it (`snap`); null where tokens do not snap. */
  private snap: SnapGrid | null = null;
  /** The drag under way; `drag` is its number, sent with each of its messages, and `lastSent` 0 until one went. */
  private dragging: { id: string; drag: number; from: { x: number; y: number }; offsetX: number; offsetY: number; lastSent: number } | null = null;
  /** The number of the last drag: each drag takes the next, so the GM's word of an earlier one is told apart. */
  private drags = 0;
  private readonly drops: PendingDrops;
  /** Off while the laser or the ruler holds the pointer. */
  private dragsEnabled = true;
  /** Hears of the player's own drag as the token moves under the pointer, and of its end (null): its ruler is drawn from it. */
  onOwnDrag: (drag: OwnDrag | null) => void = () => undefined;

  /** `self` is this player's relay id, null until the table welcomed them. */
  constructor(layer: Container, viewport: Viewport, assets: AssetLoader, send: (message: PlayerMessage) => void, self: () => string | null) {
    this.layer = layer;
    this.viewport = viewport;
    this.assets = assets;
    this.send = send;
    this.drops = new PendingDrops(self, (id) => {
      const drawn = this.drawn.get(id);
      if (drawn !== undefined && this.dragging?.id !== id) drawn.group.position.set(drawn.token.x, drawn.token.y);
    });
    // Moves anywhere on the canvas, and a release anywhere in the window, end up here: a token
    // dragged fast leaves its own shape, and a release outside the canvas must still put it down.
    viewport.on('globalpointermove', (event: FederatedPointerEvent) => this.dragTo(event));
    window.addEventListener('pointerup', () => this.drop());
    window.addEventListener('pointercancel', () => this.drop());
    // Tokens drawn before the ring's artwork arrived show a plain ring until then.
    if (loadedTokenRingTexture() === null) {
      void loadTokenRingTexture().then((texture) => {
        if (texture === null) return;
        for (const drawn of this.drawn.values()) {
          drawn.look = null;
          this.update(drawn);
        }
      });
    }
  }

  /** A new scene: every token goes. */
  reset(scene: string | null): void {
    this.scene = scene;
    this.snap = null;
    this.mine = new Set();
    this.ownBars = {};
    if (this.dragging !== null) this.onOwnDrag(null);
    this.dragging = null;
    this.drops.clear();
    this.viewport.plugins.resume('drag');
    for (const drawn of this.drawn.values()) destroyTree(drawn.group);
    this.drawn.clear();
  }

  setDragsEnabled(enabled: boolean): void {
    this.dragsEnabled = enabled;
  }

  setMine(ids: readonly string[], bars: Readonly<Record<string, readonly SharedBar[]>> = {}): void {
    this.mine = new Set(ids);
    this.ownBars = bars;
    for (const drawn of this.drawn.values()) this.update(drawn);
  }

  /** The whole token list: tokens not in it go, the order is the list's. `snap` is the grid a drop snaps to. */
  show(tokens: readonly SharedToken[], snap: SnapGrid | null = null): void {
    this.snap = snap;
    const kept = new Set(tokens.map((token) => token.id));
    for (const [id, drawn] of this.drawn) {
      if (kept.has(id)) continue;
      destroyTree(drawn.group);
      this.drawn.delete(id);
    }
    tokens.forEach((token, index) => {
      let drawn = this.drawn.get(token.id);
      if (drawn === undefined) {
        drawn = this.create(token);
        this.drawn.set(token.id, drawn);
      }
      drawn.token = token;
      this.layer.setChildIndex(drawn.group, Math.min(index, this.layer.children.length - 1));
      // The token held by this player's pointer stays under the pointer until it is put down, and
      // where it was put down until a list lands it there.
      if (this.dragging?.id !== token.id && !this.drops.keeps(token)) drawn.group.position.set(token.x, token.y);
      this.update(drawn);
    });
  }

  /** A listed token's size as Atlas stores it (1 is one cell), by which its drag is measured. */
  cellsOf(id: string): number | undefined {
    return this.drawn.get(id)?.token.cells;
  }

  /**
   * Whether a live place is the GM's late echo of this player's own drag: of the drag under way, or of a drop
   * the GM has not ended yet. The page draws that drag itself, token and ruler.
   */
  echoes(place: LivePlace): boolean {
    return this.dragging?.id === place.id || this.drops.echoes(place);
  }

  /** Tokens someone is dragging now: drawn where the GM has them, until the list takes over again. */
  live(places: readonly LivePlace[]): void {
    for (const place of places) {
      const drawn = this.drawn.get(place.id);
      if (drawn === undefined || this.dragging?.id === place.id || !this.drops.shows(place)) continue;
      // An end carries where the drag let go of the token: the list that says so may come after it.
      drawn.group.position.set(place.x, place.y);
    }
  }

  /** The GM did not take a move: the token goes back where the GM has it. */
  refused(id: string, x: number | null, y: number | null): void {
    const drawn = this.drawn.get(id);
    if (drawn === undefined) return;
    this.drops.forget(id);
    drawn.group.position.set(x ?? drawn.token.x, y ?? drawn.token.y);
  }

  private create(token: SharedToken): Drawn {
    const group = new Container();
    group.eventMode = 'static';
    group.on('pointerdown', (event: FederatedPointerEvent) => this.pick(token.id, event));
    const decor = new Container();
    group.addChild(decor);
    this.layer.addChild(group);
    return { token, group, decor, art: new TokenArt(group, decor, this.assets, token), look: null };
  }

  /** Draws a token's decor again only where its look changed: a token that only moved or turned keeps it. */
  private update(drawn: Drawn): void {
    const look = lookOf(drawn.token, this.mine.has(drawn.token.id), this.ownBars[drawn.token.id]);
    drawn.art.show(drawn.token);
    // The pointer follows the turn with each list, also where the token looks the same.
    if (this.dragging?.id !== drawn.token.id) this.style(drawn);
    if (look === drawn.look) return;
    drawn.look = look;
    this.draw(drawn);
  }

  private draw(drawn: Drawn): void {
    const { token, group, decor } = drawn;
    for (const child of [...decor.children]) destroyTree(child);
    const radius = token.size / 2;
    // The shapes inside are passive: the group itself takes the pointer, over the token's disc.
    group.hitArea = new Circle(0, 0, Math.max(radius, (token.ring?.size ?? 0) / 2));
    if (token.art === null) decor.addChild(new Graphics().circle(0, 0, radius).fill({ color: 0x5b6270 }));
    if (token.ring !== null) decor.addChild(ringOf(token.size, token.ring));
    const outer = token.ring?.size ?? token.size;
    let nameTop = outer / 2 + 4;
    if (token.ui !== null) {
      const own = this.mine.has(token.id) ? this.ownBars[token.id] : undefined;
      const ui = own === undefined ? token.ui : { ...token.ui, bars: own };
      nameTop = drawTokenUI(decor, ui, token.size, outer).nameTop;
    }
    // A creature shows its name only where the GM's nameplate does; other tokens show the name they are sent.
    const showName = token.name !== null && token.name !== '' && (token.ui === null || token.ui.nameplate);
    if (showName) {
      const label = new Text({ text: token.name ?? '', style: { fontFamily: 'system-ui, sans-serif', fontSize: Math.max(10, radius * 0.35), fill: 0xffffff, stroke: { color: 0x000000, width: 3 } } });
      label.anchor.set(0.5, 0);
      label.position.set(0, nameTop);
      decor.addChild(label);
    }
    this.style(drawn);
  }

  /** The player's own token takes the hand, or the forbidden pointer while the GM holds it (out of turn, `held`). */
  private style(drawn: Drawn): void {
    if (!this.mine.has(drawn.token.id)) drawn.group.cursor = 'default';
    else drawn.group.cursor = drawn.token.held === true ? 'not-allowed' : 'grab';
  }

  private pick(id: string, event: FederatedPointerEvent): void {
    const drawn = this.drawn.get(id);
    if (drawn === undefined || !this.dragsEnabled || !this.mine.has(id) || this.scene === null || event.button !== 0) return;
    event.stopPropagation();
    // A token the GM holds (not this player's turn) is not taken up, as the GM would refuse the move; nor does the press pan the map.
    if (drawn.token.held === true) return;
    this.drops.forget(id);
    const at = this.viewport.toWorld(event.global);
    const from = { x: drawn.group.x, y: drawn.group.y };
    this.drags += 1;
    this.dragging = { id, drag: this.drags, from, offsetX: from.x - at.x, offsetY: from.y - at.y, lastSent: 0 };
    this.viewport.plugins.pause('drag');
    drawn.group.cursor = 'grabbing';
    this.onOwnDrag({ id, from, at: from });
  }

  private dragTo(event: FederatedPointerEvent): void {
    const held = this.dragging;
    if (held === null || this.scene === null) return;
    const drawn = this.drawn.get(held.id);
    if (drawn === undefined) return;
    const at = this.viewport.toWorld(event.global);
    drawn.group.position.set(at.x + held.offsetX, at.y + held.offsetY);
    this.onOwnDrag({ id: held.id, from: held.from, at: { x: drawn.group.x, y: drawn.group.y } });
    const now = performance.now();
    if (now - held.lastSent < DRAG_INTERVAL_MS) return;
    held.lastSent = now;
    this.send({ t: 'drag', scene: this.scene, id: held.id, x: drawn.group.x, y: drawn.group.y, drag: held.drag });
  }

  private drop(): void {
    const held = this.dragging;
    if (held === null) return;
    this.dragging = null;
    this.viewport.plugins.resume('drag');
    this.onOwnDrag(null);
    const drawn = this.drawn.get(held.id);
    if (drawn === undefined || this.scene === null) return;
    drawn.group.cursor = 'grab';
    // The token lands as the GM's drop lands it: in the cell under it, or where its cells meet.
    if (this.snap !== null) {
      const landing = snapTokenToGrid(this.snap, { x: drawn.group.x, y: drawn.group.y }, drawn.token.cells);
      drawn.group.position.set(landing.x, landing.y);
    }
    const moved = Math.hypot(drawn.group.x - held.from.x, drawn.group.y - held.from.y) > 1;
    if (moved) {
      this.drops.put(held.id, drawn.group.x, drawn.group.y, held.drag);
      this.send({ t: 'move', scene: this.scene, id: held.id, x: drawn.group.x, y: drawn.group.y, drag: held.drag });
      return;
    }
    // Put down where it was taken: the GM puts it back there. Once the GM heard of the drag, its late
    // echoes wait behind a drop at that place like those of any drop.
    drawn.group.position.set(held.from.x, held.from.y);
    if (held.lastSent > 0) this.drops.put(held.id, held.from.x, held.from.y, held.drag);
    this.send({ t: 'drag-cancel', scene: this.scene, id: held.id });
  }
}

/**
 * What a token's decor is drawn from, as one text: everything `draw` reads but its place and turn. Lists arrive
 * parsed anew, so their tokens are compared by value.
 */
function lookOf(token: SharedToken, mine: boolean, ownBars: readonly SharedBar[] | undefined): string {
  const { size, art, name, ring, ui } = token;
  return JSON.stringify([size, art?.hash ?? null, name, ring, ui, mine, mine ? ownBars ?? null : null]);
}

/**
 * The ring around a framed token, over its art as the GM's map draws it (`SpriteFactory.createTokenRing`):
 * the ring's artwork tinted with its colour, or a plain ring of that colour until the artwork has loaded.
 */
function ringOf(tokenSize: number, ring: NonNullable<SharedToken['ring']>): Sprite | Graphics {
  const colour = Number.parseInt(ring.colour.slice(1), 16);
  const texture = loadedTokenRingTexture();
  if (texture === null) {
    const width = Math.max(2, (ring.size - tokenSize) / 2);
    return new Graphics().circle(0, 0, ring.size / 2 - width / 2).stroke({ width, color: colour, alpha: 0.95 });
  }
  const sprite = new Sprite(texture);
  sprite.anchor.set(0.5);
  sprite.width = ring.size;
  sprite.height = ring.size;
  sprite.tint = colour;
  return sprite;
}
