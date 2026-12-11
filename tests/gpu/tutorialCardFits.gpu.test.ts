import '../setup/obsidianDom';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import css from '../../styles/main.scss?inline';
import { Tutorial, type TutorialStep } from '../../src/app/onboarding/Tutorial';
import { SettingsService } from '../../src/app/services/SettingsService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

/**
 * The tour's card in a low window, as tiled windows leave one (951 × 571, #231): its buttons stay
 * in the window whatever the step holds, and only its picture and text scroll.
 */

const WIDTH = 951;
const HEIGHT = 571;
// A screenshot as tall as the window, which no step's card can hold beside its text and buttons.
const TALL_PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="440" height="600"><rect width="440" height="600" fill="#888"/></svg>')}`;
const LONG_TEXT = 'Atlas keeps your scenes, tokens and maps in the vault. '.repeat(12);

const style = document.createElement('style');
style.textContent = `${css}\n  body { margin: 0; }`;
let root: Root | null = null;
let target: HTMLElement | null = null;

beforeAll(async () => {
  document.head.append(style);
  await page.viewport(WIDTH, HEIGHT);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  target?.remove();
  target = null;
  document.querySelectorAll('.atlas-portal-host').forEach(host => host.remove());
});

const nextFrames = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

async function show(steps: TutorialStep[]): Promise<void> {
  const settings = new SettingsService(createInMemoryApp({ files: {} }).app);
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root!.render(createElement(Tutorial, { settings, id: 'dashboard', steps })));
  // The card is placed again once it has measured its own height, and glides there (300 ms).
  await nextFrames();
  await new Promise(resolve => setTimeout(resolve, 600));
  await nextFrames();
}

function expectButtonsInWindow(): void {
  const buttons = [...document.querySelectorAll<HTMLElement>('.atlas-onboarding-actions button')];
  expect(buttons.length).toBeGreaterThan(0);
  for (const button of buttons) {
    const box = button.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(HEIGHT);
    expect(box.right).toBeLessThanOrEqual(WIDTH);
  }
  const card = document.querySelector<HTMLElement>('.atlas-onboarding-card')!.getBoundingClientRect();
  expect(card.top).toBeGreaterThanOrEqual(0);
  expect(card.bottom).toBeLessThanOrEqual(HEIGHT);
}

describe('the tour card in a 951 × 571 window', () => {
  it('keeps its buttons in view when a step holds more than the window', async () => {
    await show([
      { title: 'Welcome to Atlas', body: LONG_TEXT, image: { src: TALL_PICTURE, alt: '' } },
      { title: 'Next', body: 'More.' },
    ]);
    expectButtonsInWindow();
    const scroll = document.querySelector<HTMLElement>('.atlas-onboarding-scroll')!;
    expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
  });

  it('keeps its buttons in view beside a target low in the window', async () => {
    target = document.body.appendChild(document.createElement('div'));
    target.className = 'tour-target';
    Object.assign(target.style, { position: 'fixed', left: '40px', top: `${HEIGHT - 120}px`, width: '300px', height: '80px' });
    await show([
      { title: 'Your first scene', body: LONG_TEXT, selector: '.tour-target' },
      { title: 'Next', body: 'More.' },
    ]);
    expectButtonsInWindow();
  });
});
