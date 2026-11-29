import { TEXT } from './text.ts';

/**
 * The page's question before any sound: the browser plays nothing without a gesture, so the player is asked
 * plainly, and the answer is theirs. Shown only while the table plays something this page does not.
 */
export class SoundPrompt {
  private readonly element: HTMLElement;

  constructor(host: HTMLElement, enable: () => void, later: () => void) {
    this.element = document.createElement('div');
    this.element.className = 'sound-prompt';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', TEXT.sound.enable);
    this.element.hidden = true;
    const text = document.createElement('p');
    text.className = 'sound-prompt-text';
    text.textContent = TEXT.sound.prompt;
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'sound-prompt-enable';
    yes.textContent = TEXT.sound.enable;
    // A click is the gesture the browser asks for: the output starts inside it.
    yes.addEventListener('click', () => enable());
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'sound-prompt-later';
    no.textContent = TEXT.sound.later;
    no.addEventListener('click', () => later());
    const buttons = document.createElement('div');
    buttons.className = 'sound-prompt-buttons';
    buttons.append(no, yes);
    this.element.append(text, buttons);
    host.append(this.element);
  }

  show(on: boolean): void {
    this.element.hidden = !on;
  }
}
