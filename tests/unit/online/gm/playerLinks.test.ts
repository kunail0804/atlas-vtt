// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { MenuEntry } from '../../../../src/app/online/gm/dock/dockMenu.ts';
import { renderPanel, panelView, type PanelActions } from '../../../../src/app/online/gm/dock/OnlinePanel.ts';
import { NO_CAMPAIGNS, statusOf, type OnlineSnapshot, type SceneFacts } from '../../../../src/app/online/gm/dock/panelModel.ts';
import { worldRowOf } from '../../../../src/app/online/gm/dock/worldRow.ts';
import { PlayerLinks } from '../../../../src/app/online/gm/playerLinks.ts';
import { parsePlayerLinkState, parsePlayerMessage, SLOW_LINK_MS } from '../../../../src/app/online/protocol/index.ts';

vi.mock('../../../../src/app/online/gm/dock/dockMenu.ts', () => ({ openMenuBelow: (_entries: readonly MenuEntry[]) => undefined }));

// The GM sees how each player's link stands, and their own (#68), from what pages and the connection already measure.
const ANA = { id: 'a'.repeat(20), name: 'Ana', online: true };
const SCENE: SceneFacts = { isShared: true, tokens: {}, selected: [] };
const feedback = { open: false, diagnostics: false, state: 'idle', errorReports: false } as const;
const snapshot = (over: Partial<OnlineSnapshot> = {}): OnlineSnapshot => ({ status: 'online', link: 'https://play.example/#code', campaignId: null, sharedLeaf: null, sharedName: null, sharedTokens: {}, players: [ANA], playerTokens: [], seats: null, gate: null, rests: [], cardOrder: [], ...over });
const actions = (): PanelActions => ({
  selectToken: vi.fn(), assign: vi.fn(), release: vi.fn(), unmark: vi.fn(), mark: vi.fn(), kick: vi.fn(), drawingsOf: () => 0, clearDrawings: vi.fn(), selected: () => [], imageSrc: (path: string) => path,
  playerCode: () => null, newPlayerCode: vi.fn(), renamePlayer: vi.fn(), removeFromCampaign: vi.fn(), addPlayer: vi.fn(), newLink: vi.fn(),
  start: vi.fn(), choose: vi.fn(), chooseWorld: vi.fn(), search: vi.fn(), openCampaigns: vi.fn(), stop: vi.fn(), share: vi.fn(), copy: () => Promise.resolve(true), toggleQr: vi.fn(), close: vi.fn(), hideImage: vi.fn(), openAccountPage: vi.fn(),
  newCode: vi.fn(), setRequireCode: vi.fn(), setAskToJoin: vi.fn(),
  toggleFeedback: vi.fn(), feedbackText: () => '', setFeedbackText: vi.fn(), setFeedbackDiagnostics: vi.fn(), sendFeedback: vi.fn(), setErrorReports: vi.fn(),
}) as unknown as PanelActions;

describe('a player\'s link as the GM reads it', () => {
  it('takes a well-formed link state and refuses the rest', () => {
    expect(parsePlayerLinkState({ t: 'link-state', latencyMs: 42.6, reconnects: 1, rateLimited: false })).toEqual({ t: 'link-state', latencyMs: 43, reconnects: 1, rateLimited: false });
    expect(parsePlayerLinkState({ t: 'link-state', latencyMs: null, reconnects: 0, rateLimited: true })).toMatchObject({ latencyMs: null });
    for (const bad of [{ t: 'link-state', latencyMs: -1, reconnects: 0, rateLimited: false }, { t: 'link-state', latencyMs: 5, reconnects: 'x', rateLimited: false }, { t: 'link-state', latencyMs: 5, reconnects: 0 }, { t: 'link-state', latencyMs: Number.NaN, reconnects: 0, rateLimited: false }]) {
      expect(parsePlayerLinkState(bad)).toBeNull();
    }
    expect(parsePlayerMessage({ t: 'link-state', latencyMs: 10, reconnects: 0, rateLimited: false })).toMatchObject({ t: 'link-state' });
  });

  it('keeps each player\'s last state, tells the panel only when it changed, and forgets a player who left', () => {
    const changed = vi.fn();
    const links = new PlayerLinks(changed);
    expect(links.receive('ana', { t: 'chat', text: 'hi' })).toBe(false);
    expect(links.receive('ana', { t: 'link-state', latencyMs: 40, reconnects: 0, rateLimited: false })).toBe(true);
    links.receive('ana', { t: 'link-state', latencyMs: 40, reconnects: 0, rateLimited: false });
    expect(changed).toHaveBeenCalledTimes(1);
    links.receive('ana', { t: 'link-state', latencyMs: 900, reconnects: 1, rateLimited: true });
    expect(links.of('ana')).toMatchObject({ latencyMs: 900, rateLimited: true });
    expect(changed).toHaveBeenCalledTimes(2);
    links.playerLeft('ana');
    expect(links.of('ana')).toBeNull();
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it('says the GM\'s own link is slow in the table\'s status', () => {
    expect(statusOf(snapshot({ gmLink: { latencyMs: 40, reconnects: 0 } })).tone).toBe('green');
    const slow = statusOf(snapshot({ gmLink: { latencyMs: SLOW_LINK_MS + 100, reconnects: 2 } }));
    expect(slow.tone).toBe('amber');
    expect(slow.text).toContain(`${SLOW_LINK_MS + 100} ms`);
  });

  it('shows a player\'s link in their row, louder when it is slow or was cut, and nothing for a page that told none', () => {
    const layer = document.body.createDiv();
    const draw = (players: OnlineSnapshot['players']): HTMLElement | null => {
      renderPanel(layer, panelView(snapshot({ players }), SCENE, feedback, worldRowOf(null, NO_CAMPAIGNS)), actions());
      return layer.querySelector<HTMLElement>('.atlas-online-player__link');
    };
    expect(draw([ANA])).toBeNull();
    const well = draw([{ ...ANA, link: { t: 'link-state', latencyMs: 38, reconnects: 0, rateLimited: false } }]);
    expect(well?.textContent).toBe('38 ms');
    expect(well?.classList.contains('is-troubled')).toBe(false);
    const cut = draw([{ ...ANA, link: { t: 'link-state', latencyMs: 950, reconnects: 2, rateLimited: true } }]);
    expect(cut?.textContent).toBe('Sent too much at once: the server cut the link · Slow link (950 ms) · 2 reconnections');
    expect(cut?.classList.contains('is-troubled')).toBe(true);
  });
});
