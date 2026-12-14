import { describe, expect, it } from 'vitest';
import { isRollColumn } from '../../src/app/services/rollColumns';

describe('table columns whose bare bonuses roll', () => {
  it.each(['Attack', 'Attack Bonus', 'To Hit', 'ATK', 'Save', 'Saving Throw', 'Checks', 'Initiative', 'Init', 'Mod', 'Modifier', 'Roll', 'Skill'])(
    'English: %j', (name) => expect(isRollColumn(name)).toBe(true),
  );

  it.each(['Attaque', 'Sauvegarde', 'Jet de sauvegarde', 'Compétence', 'Competence', 'COMPÉTENCES', 'JET', 'Toucher', 'Modificateur', 'Test'])(
    'French, with or without accents, in any case: %j', (name) => expect(isRollColumn(name)).toBe(true),
  );

  it.each(['Angriff', 'Tirada de salvación', 'Iniziativa', 'Perícia', 'Спасбросок', '攻击加值'])(
    'other languages of the interface: %j', (name) => expect(isRollColumn(name)).toBe(true),
  );

  it.each(['Bonus', 'Bonus de maîtrise', 'Dégâts de rage', 'Proficiency Bonus', 'Rage Damage', 'Level', 'Arme', 'Attackers', 'Model', 'Jetons', ''])(
    'stays text: %j', (name) => expect(isRollColumn(name)).toBe(false),
  );
});
