import { CLOSE, JOIN_CODE_PATTERN, playerName } from '../../../src/app/online/protocol/relay.ts';
import type { JoinRequest } from './connection.ts';

const NAME_KEY = 'atlas-vtt:name';

/** Why the relay closed, in the player's words. */
const CLOSE_TEXT: Readonly<Record<number, string>> = {
  [CLOSE.wrongCode]: 'Code incorrect. Tape le code de la table que le MJ t\'a donné, ou ton code personnel.',
  [CLOSE.paused]: 'Trop de codes faux ont été tentés : les arrivées sont en pause pour quelques minutes.',
  [CLOSE.declined]: 'Le MJ a refusé ton entrée.',
  [CLOSE.noAnswer]: 'Le MJ n\'a pas répondu à temps. Tu peux réessayer.',
  [CLOSE.tooManyKnocks]: 'Trop de personnes attendent déjà. Réessaie dans un moment.',
  [CLOSE.full]: 'La table est pleine.',
  [CLOSE.kicked]: 'Le MJ t\'a retiré de la table.',
  [CLOSE.ended]: 'Cette table est terminée. Demande un nouveau lien au MJ.',
  [CLOSE.superseded]: 'Cette table est terminée. Demande un nouveau lien au MJ.',
  [CLOSE.replaced]: 'Cette table est ouverte dans un autre onglet.',
  [CLOSE.movedAway]: 'Ta place a été reprise depuis un autre navigateur ou appareil, avec l\'accord du MJ.',
  [CLOSE.unknownKey]: 'Ta place n\'est plus gardée sur ce navigateur : entre à nouveau.',
  [CLOSE.version]: 'Cette page n\'est plus à jour : recharge-la.',
  [CLOSE.rateLimited]: 'Ta page a envoyé trop de messages d\'un coup : la table l\'a déconnectée, et ce qu\'elle envoyait est perdu.',
  [CLOSE.protocol]: 'Erreur de communication avec la table.',
};

/** A table that asks for a code, refused to a page that sent none: the same close as a wrong code, told as what it is. */
const CODE_NEEDED = 'Cette table demande un code : tape le code de la table que le MJ t\'a donné, ou ton code personnel.';

/** Why the relay closed; `sentCode`: whether the page sent a code, since a table that asks for one refuses an empty field as a wrong code. */
export function closeText(code: number, sentCode = true): string {
  if (code === CLOSE.wrongCode && !sentCode) return CODE_NEEDED;
  return CLOSE_TEXT[code] ?? 'Connexion perdue.';
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The join screen: a name, and the join code when the GM gave one. Resolves once the player sends it. */
export function askToJoin(host: HTMLElement, error: string | null): Promise<JoinRequest> {
  return new Promise((resolve) => {
    const form = element('form', 'join');
    form.append(element('h1', 'join-title', 'Rejoindre la table'));
    if (error !== null) form.append(element('p', 'join-error', error));
    const nameLabel = element('label', 'join-label', 'Ton nom');
    const name = element('input', 'join-input');
    name.maxLength = 32;
    name.required = true;
    name.setAttribute('autocomplete', 'nickname');
    name.value = window.localStorage.getItem(NAME_KEY) ?? '';
    nameLabel.append(name);
    // The page cannot know whether the table asks for a code: the label says which codes, and when the field may stay empty.
    const codeLabel = element('label', 'join-label', 'Code de la table ou ton code personnel (6 chiffres)');
    const codeHelp = element('span', 'join-help', 'Le MJ te donne le code de la table. Laisse vide seulement si le MJ te dit que sa table n\'en demande pas.');
    const code = element('input', 'join-input');
    code.inputMode = 'numeric';
    code.maxLength = 7;
    code.placeholder = '000 000';
    codeLabel.append(code, codeHelp);
    const problem = element('p', 'join-error');
    const button = element('button', 'join-button', 'Entrer');
    button.type = 'submit';
    form.append(nameLabel, codeLabel, problem, button);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const shown = playerName(name.value);
      const digits = code.value.replace(/\s/g, '');
      if (shown === null) {
        problem.textContent = 'Choisis un nom (32 caractères au plus).';
        return;
      }
      if (digits !== '' && !JOIN_CODE_PATTERN.test(digits)) {
        problem.textContent = 'Le code fait 6 chiffres.';
        return;
      }
      window.localStorage.setItem(NAME_KEY, shown);
      form.remove();
      resolve({ name: shown, code: digits === '' ? null : digits });
    });
    host.append(form);
    name.focus();
  });
}

/** The line at the top of the screen that says how the table is. */
export class StatusLine {
  private readonly node: HTMLElement;

  constructor(host: HTMLElement) {
    this.node = element('div', 'status');
    host.append(this.node);
  }

  show(text: string | null, tone: 'info' | 'warn' = 'info'): void {
    this.node.textContent = text ?? '';
    this.node.hidden = text === null;
    this.node.dataset.tone = tone;
  }
}


