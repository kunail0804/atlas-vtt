/**
 * Column names that make a table's bare bonuses rolls ("Attack Bonus", "Jet de sauvegarde", "To Hit"),
 * in every language of Atlas' interface. They are read from the note, not shown, so they never go
 * through `t()`: a French table rolls in an English Obsidian too. "Bonus" alone is no roll column: it
 * also names fixed values (a class table's "Bonus de maîtrise"), whose "+2" stays text.
 */

/** Words naming a roll, by language, written without accents and in lower case. */
const ROLL_WORDS: Readonly<Record<string, readonly string[]>> = {
  en: ['attack', 'atk', 'save', 'saves', 'saving', 'check', 'checks', 'initiative', 'init', 'mod', 'modifier', 'roll', 'skill'],
  fr: ['attaque', 'toucher', 'jet', 'jets', 'sauvegarde', 'sauvegardes', 'test', 'tests', 'initiative', 'modificateur', 'mod', 'competence', 'competences'],
  de: ['angriff', 'rettungswurf', 'wurf', 'probe', 'initiative', 'modifikator', 'fertigkeit'],
  es: ['ataque', 'salvacion', 'tirada', 'prueba', 'iniciativa', 'modificador', 'habilidad'],
  it: ['attacco', 'salvezza', 'tiro', 'prova', 'iniziativa', 'modificatore', 'abilita'],
  pt: ['ataque', 'resistencia', 'rolagem', 'teste', 'iniciativa', 'modificador', 'pericia'],
  ru: ['атака', 'спасбросок', 'бросок', 'проверка', 'инициатива', 'модификатор', 'навык'],
};

/** Phrases of several words naming a roll. */
const ROLL_PHRASES: readonly string[] = ['to hit'];

/** Words of a script written without spaces, found anywhere in the name. */
const ROLL_GLYPHS: readonly string[] = ['攻击', '命中', '豁免', '检定', '先攻', '调整值', '技能'];

const ROLL_WORD_SET: ReadonlySet<string> = new Set(Object.values(ROLL_WORDS).flat());

/** The name's words, without accents and in lower case: "Compétence" → ["competence"]. */
function wordsOf(name: string): string[] {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** Whether a table column of this name holds rolls. */
export function isRollColumn(name: string): boolean {
  const words = wordsOf(name);
  if (words.some((word) => ROLL_WORD_SET.has(word))) return true;
  const spaced = ` ${words.join(' ')} `;
  return ROLL_PHRASES.some((phrase) => spaced.includes(` ${phrase} `)) || ROLL_GLYPHS.some((glyph) => name.includes(glyph));
}
