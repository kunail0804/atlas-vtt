import type { HealthView } from './connectionHealth.ts';
import { TEXT } from './text.ts';
import { closeText } from './ui.ts';

/**
 * The link's state in a corner of the page: a dot and a word, the round trip while connected, how
 * often the page came back, and the reason of the last close while it is recent (the rate limit
 * among them). Drawn only when the view changes.
 */
export class ConnectionHud {
  private readonly element: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly detail: HTMLElement;
  private shown = '';

  constructor(host: HTMLElement) {
    this.element = document.createElement('div');
    this.element.className = 'connection-hud';
    this.element.setAttribute('role', 'status');
    this.element.setAttribute('aria-label', TEXT.connection.label);
    this.summary = document.createElement('span');
    this.summary.className = 'connection-hud-summary';
    this.detail = document.createElement('span');
    this.detail.className = 'connection-hud-detail';
    this.element.append(this.summary, this.detail);
    host.append(this.element);
  }

  show(view: HealthView): void {
    const parts: string[] = [TEXT.connection.states[view.state]];
    if (view.latencyMs !== null) parts.push(TEXT.connection.latency(view.latencyMs));
    if (view.reconnects > 0) parts.push(TEXT.connection.reconnects(view.reconnects));
    const summary = parts.join(' · ');
    const detail = view.lastClose === null ? '' : closeText(view.lastClose);
    const key = `${view.state}|${summary}|${detail}`;
    if (key === this.shown) return;
    this.shown = key;
    this.element.dataset.state = view.state;
    this.element.dataset.rateLimited = String(view.rateLimited);
    this.summary.textContent = summary;
    this.detail.textContent = detail;
    this.detail.hidden = detail === '';
  }
}
