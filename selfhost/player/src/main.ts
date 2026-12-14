// The plugin's whole stylesheet, so its toolbar, menus, dice tray and log look as they do for the GM.
import '../../../styles/index.css';
import '../../../styles/main.scss';
import './page.css';
// The page's policy forbids eval (relay/staticFiles.ts); PixiJS then needs its own replacement for it.
import 'pixi.js/unsafe-eval';
import type { GmMessage } from '../../../src/app/online/protocol/game.ts';
import type { AdvantageSide } from '../../../src/app/online/protocol/dice.ts';
import { TABLE_CODE_PATTERN } from '../../../src/app/online/protocol/relay.ts';
import { AssetLoader } from './assets.ts';
import { AssetCache } from './assetCache.ts';
import { PlayerConnection, keptSeat, type ConnectionEvent, type JoinRequest } from './connection.ts';
import { installBrowserDomHost } from './domHost.ts';
import { GameInbox } from './inbox.ts';
import { LogPanel } from './logPanel.ts';
import { MarksView } from './marks.ts';
import { ImageViewer } from './shownImage.ts';
import { InitiativePanel } from './initiative.ts';
import { AnnotationsView } from './annotations.ts';
import { WidgetBar } from './widgets.ts';
import { DiceView } from './dice.tsx';
import { designedFormula, shelfOfSharedRow } from './diceRow.ts';
import { BookPanel } from './book.ts';
import { deviceKey } from './deviceKey.ts';
import { Notice } from './notice.ts';
import { Reader } from './reader.ts';
import { TEXT } from './text.ts';
import { SceneView, type SceneNotice } from './sceneView.ts';
import { createStage } from './stage.ts';
import { TokenLayer } from './tokenLayer.ts';
import { ConnectionHealth } from './connectionHealth.ts';
import { ConnectionHud } from './connectionHud.ts';
import { StatusLine, askToJoin, closeText } from './ui.ts';
import { DrawTools, askText } from './drawTools.ts';
import { mountToolbar, type SoundShown, type ToolbarState } from './toolbar.tsx';
import { ToolSettingsStore } from './toolSettings.ts';
import { SoundSettingsStore, diceVolume } from './soundSettings.ts';
import { PlayerSound } from './tableSound.ts';
import { SoundPrompt } from './soundPrompt.ts';
import { parseYourCode } from '../../../src/app/online/protocol/seat.ts';
import { shownJoinCode } from '../../../src/app/online/protocol/identity.ts';

/** How long a player's own code stays on screen. */
const YOUR_CODE_MS = 30_000;

const NOTICE_TEXT: Readonly<Record<SceneNotice, string | null>> = {
  none: null,
  'no-scene': 'Le MJ n\'a pas encore partagé de scène.',
  loading: 'Chargement de la carte…',
  'lit-failed': 'L\'éclairage dynamique ne peut pas s\'afficher sur ce navigateur : la carte reste masquée.',
  'map-failed': 'La carte n\'a pas pu être chargée.',
};

async function main(): Promise<void> {
  installBrowserDomHost();
  // Obsidian's dark theme marks the body; the plugin's styles read it (the dice tray's faces among them).
  document.body.classList.add('theme-dark');
  document.documentElement.dataset.pointer = window.matchMedia('(pointer: coarse)').matches ? 'coarse' : 'fine';
  const app = document.querySelector<HTMLDivElement>('#app');
  if (app === null) return;
  const table = window.location.hash.slice(1);
  followPastedLinks(table);
  if (!TABLE_CODE_PATTERN.test(table)) {
    app.textContent = 'Ce lien ne contient pas de table. Demande le lien d\'invitation au MJ.';
    return;
  }

  const status = new StatusLine(app);
  const health = new ConnectionHealth();
  const hud = new ConnectionHud(app);
  // A reload takes the seat this browser keeps back at once; only a page without one asks.
  let request: JoinRequest = keptSeat(table) ?? await askToJoin(app, null);
  const canvasHost = document.createElement('div');
  canvasHost.className = 'canvas';
  app.prepend(canvasHost);
  const stage = await createStage(canvasHost);

  let connection: PlayerConnection | null = null;
  const send = (body: Parameters<PlayerConnection['send']>[0]): void => connection?.send(body);
  const assetCache = new AssetCache();
  const assets = new AssetLoader(assetCache);
  let playerId: string | null = null;
  const tokens = new TokenLayer(stage.tokens, stage.viewport, assets, send, () => playerId);
  let notice: SceneNotice = 'no-scene';
  let gmOnline = false;
  const refresh = (): void => {
    if (!gmOnline) return status.show('Le MJ n\'est pas connecté pour l\'instant.', 'warn');
    status.show(NOTICE_TEXT[notice]);
  };
  const scene = new SceneView(stage, assets, tokens, (next) => {
    notice = next;
    refresh();
  });
  const settings = new ToolSettingsStore();
  const marks = new MarksView(stage.viewport, stage.app.canvas, send, () => playerId, () => scene.sceneId, settings);
  tokens.onOwnDrag = (drag) => marks.ownDrag(drag, drag === null ? 1 : tokens.cellsOf(drag.id) ?? 1);
  scene.onSceneChange = () => {
    marks.clear();
    drawTools.clear();
    initiative.show(null);
    annotations.clear();
    widgets.show(null);
  };
  const logHost = document.createElement('div');
  app.append(logHost);
  const viewer = new ImageViewer(app, assets);
  const initiative = new InitiativePanel(app, assets);
  const widgets = new WidgetBar(app);
  let dice: DiceView | null = null;
  const notices = new Notice(app);
  // What the toolbar shows, kept for when it mounts (the book or the rules may come first). The tray
  // offers both sides of advantage until the scene's rules name the map's dice (`rules.dice`): a GM's
  // Atlas that names none still rolls them by its set's rules, and a set without them rolls as it is.
  let toolbarState: ToolbarState = { advantage: ['advantage', 'disadvantage'], dice: null, book: false };
  const reader = new Reader(app, assets);
  /** A roll of the player's, from the dice tray or the sheet; false while no scene is shared to roll in. */
  const rollAs = (formula: string, how: { readonly flavor?: string; readonly advantage?: AdvantageSide | null; readonly preset?: string } = {}): boolean => {
    const shared = scene.sceneId;
    if (shared === null) {
      notices.show(TEXT.rolls.noScene);
      return false;
    }
    send({ t: 'roll', scene: shared, formula, token: null, ...(how.flavor !== undefined && { flavor: how.flavor.slice(0, 80) }), ...(how.advantage != null && { advantage: how.advantage }), ...(how.preset !== undefined && { preset: how.preset }) });
    return true;
  };
  const book = new BookPanel(app, assets, send, (text) => notices.show(text), (has) => {
    toolbarState = { ...toolbarState, book: has };
    bar?.update(toolbarState);
  }, { roll: (formula, label) => void rollAs(formula, { flavor: label }), openNote: (note) => reader.open(note) });
  const annotations = new AnnotationsView(stage.annotations, stage.pins, send, () => scene.sceneId, (found) => {
    if (found === null || !log.openFound(found)) log.show();
  });
  const log = new LogPanel(logHost, send, () => scene.sceneId, assets, viewer, reader, () => notices.show(TEXT.rolls.noScene));
  dice = new DiceView(app, (who) => log.nameOf(who));
  // The table's sound, at this device's own levels: nothing plays before the player lets it.
  const soundSettings = new SoundSettingsStore();
  const soundListeners = new Set<() => void>();
  let soundShown: SoundShown = { enabled: false, standing: 'off' };
  const prompt = new SoundPrompt(app, () => sound.enable(), () => sound.dismiss());
  const sound = new PlayerSound({
    settings: soundSettings,
    assets,
    sendTime: (t1) => connection?.sendTime(t1) ?? false,
    report: (state) => send(state),
    onPrompt: (show) => prompt.show(show),
    onChange: () => {
      if (soundShown.enabled === sound.enabled && soundShown.standing === sound.standing) return;
      soundShown = { enabled: sound.enabled, standing: sound.standing };
      for (const listener of [...soundListeners]) listener();
    },
  });
  const followDiceVolume = (): void => dice?.setVolume(diceVolume(soundSettings.get()));
  soundSettings.subscribe(followDiceVolume);
  followDiceVolume();
  // The cell the GM's named sizes are shares of, while the GM lets players draw (`rules.draw`).
  let drawCell: number | null = null;
  const drawTools = new DrawTools(stage.viewport, stage.annotations, annotations, {
    send, scene: () => scene.sceneId, cell: () => drawCell, settings, notify: (text) => notices.show(text), askText: (at) => askText(app, at),
  });
  let bar: ReturnType<typeof mountToolbar> | null = null;
  const showToolbar = (): void => {
    if (bar !== null) return;
    bar = mountToolbar(app, {
      settings,
      setTool: (tool) => {
        marks.setTool(tool);
        drawTools.setTool(tool);
        tokens.setDragsEnabled(tool === 'move');
      },
      deleteMyDrawings: () => drawTools.deleteMine(),
      roll: (formula, advantage) => rollAs(formula, { advantage }),
      rollPreset: (preset, advantage) => rollAs(designedFormula(preset), { advantage, preset: preset.id }),
      toggleChat: () => log.toggle(),
      toggleBook: () => book.toggle(),
      sound: {
        settings: soundSettings,
        enable: () => sound.enable(),
        shown: () => soundShown,
        subscribe: (listener) => {
          soundListeners.add(listener);
          return () => void soundListeners.delete(listener);
        },
      },
      cache: assetCache,
    });
    bar.update(toolbarState);
  };

  const inbox = new GameInbox((message: GmMessage) => {
    if (message.t === 'roll') dice?.roll(message);
    if (message.t === 'roll-refused') return notices.show(TEXT.rolls.refused[message.reason]);
    if (assets.receive(message) || log.receive(message) || sound.receive(message)) return;
    if (message.t === 'marks') return marks.receive(message);
    if (message.t === 'scene-prepare') return assets.prefetch(message.assets);
    if (message.t === 'draw-mine') return message.scene === scene.sceneId ? annotations.showMine(message) : undefined;
    // A refusal because the scene changed names the drawing's scene, which is no longer shown: it is told all the same.
    if (message.t === 'draw-refused') return message.scene === scene.sceneId || message.reason === 'scene' ? notices.show(TEXT.draw.refused[message.reason]) : undefined;
    if (message.t === 'rules') {
      marks.rules(message);
      drawCell = message.draw?.cell ?? null;
      drawTools.rulesChanged();
      if (message.scene !== scene.sceneId) return;
      toolbarState = { ...toolbarState, advantage: message.dice?.sides ?? ['advantage', 'disadvantage'], dice: message.dice?.dice ?? null,
        shelf: message.diceRow === undefined ? undefined : shelfOfSharedRow(message.diceRow) };
      return bar?.update(toolbarState);
    }
    if (message.t === 'shown-image') return viewer.fromGm(message);
    if (message.t === 'book' || message.t === 'book-sheet' || message.t === 'book-item' || message.t === 'book-statblock' || message.t === 'book-rest-answer') return book.receive(message);
    if (message.t === 'character-notes') return book.receiveNotes(message);
    if (message.t === 'compendium' || message.t === 'compendium-entry' || message.t === 'compendium-saved' || message.t === 'sheet-choices' || message.t === 'compendium-missing') return book.receiveCompendium(message);
    if (message.t === 'initiative') return message.scene === scene.sceneId ? initiative.show(message.list) : undefined;
    if (message.t === 'annotations') return message.scene === scene.sceneId ? annotations.showAnnotations(message) : undefined;
    if (message.t === 'widgets') return message.scene === scene.sceneId ? widgets.show(message.bar) : undefined;
    if (message.t === 'pins') return message.scene === scene.sceneId ? annotations.showPins(message.pins) : undefined;
    // Before the token layer takes the places (`scene.receive`), which ends the drops whose drag the GM ended.
    if (message.t === 'live' && message.scene === scene.sceneId) marks.drags(message.tokens.filter((place) => !tokens.echoes(place)), (id) => tokens.cellsOf(id));
    scene.receive(message);
  }, (sceneId, of) => send({ t: 'resync', scene: sceneId, of }));

  const listen = (event: ConnectionEvent): void => {
    if (health.hear(event)) {
      hud.show(health.view());
      // The GM sees each player's link beside them; told after the welcome's own messages, and only when it changed.
      const told = event.kind === 'latency' ? health.toTell() : null;
      if (told !== null) send(told);
    }
    switch (event.kind) {
      case 'connecting':
        return status.show('Connexion à la table…');
      case 'waiting':
        return status.show('Le MJ va t\'accepter à la table, patiente un instant…');
      case 'welcome':
        gmOnline = event.gmOnline;
        playerId = event.id;
        log.setPlayer(event.id, request.name);
        log.setCanSend(gmOnline);
        showToolbar();
        // Who this player is, from one table to the next: the pages the GM shares with them follow.
        send({ t: 'identify', key: deviceKey() });
        sound.linked();
        return refresh();
      case 'gm':
        gmOnline = event.online;
        log.setCanSend(gmOnline);
        // A GM's Atlas that came back knows no one at the table yet.
        if (gmOnline) {
          send({ t: 'identify', key: deviceKey() });
          sound.linked();
        }
        return refresh();
      case 'game': {
        // A player of the campaign is told their own code once, when the GM makes it: long enough to note it.
        const own = parseYourCode(event.body);
        if (own !== null) return own.first ? notices.show(TEXT.seat.yourCode(shownJoinCode(own.code)), YOUR_CODE_MS) : undefined;
        return inbox.receive(event.body);
      }
      case 'time':
        return sound.heardTime(event.t1, event.t2);
      case 'closed':
        sound.linkLost();
        if (!event.final) return status.show(`${closeText(event.code, request.code !== null)} Reconnexion…`, 'warn');
        status.show(null);
        void askToJoin(app, closeText(event.code, request.code !== null)).then((again) => {
          request = again;
          connection = new PlayerConnection(table, request, listen);
          connection.start();
        });
        return;
    }
  };
  connection = new PlayerConnection(table, request, listen);
  connection.start();
}

/**
 * A link pasted into this tab differs from the page's only after `#`, which loads nothing: a code
 * other than `table` loads the page again, which closes the connection to the old table and joins
 * the new one (or takes back the seat this browser keeps for it). The same code changes nothing.
 */
function followPastedLinks(table: string): void {
  window.addEventListener('hashchange', () => {
    if (window.location.hash.slice(1) !== table) window.location.reload();
  });
}

void main();
