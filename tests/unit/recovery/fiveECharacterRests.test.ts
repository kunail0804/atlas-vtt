import { describe, expect, it } from 'vitest';
import { restOutcome } from '../../../src/app/recovery/restOutcome';
import { restPlan } from '../../../src/app/recovery/restPlan';
import type { RestCharacter, RestOutcome } from '../../../src/app/recovery/restTypes';
import { HP_RESOURCE } from '../../../src/app/resources/resourceDefinitions';
import type { ResourceValue } from '../../../src/app/resources/resourceTypes';
import { resourceOfField } from '../../../src/app/resources/trackedResources';
import type { BuiltInTemplate, FieldValue } from '../../../src/app/statblocks/model/templateTypes';
import { FIVE_E_2014_CHARACTER, FIVE_E_2024_CHARACTER } from '../../../src/app/statblocks/presets/fiveECharacter';
import { FIVE_E_LONG_REST_ID, FIVE_E_SHORT_REST_ID } from '../../../src/app/statblocks/presets/fiveECharacterRests';
import { derivedValues } from '../../../src/app/statblocks/values/derivedValues';
import { trackedKey } from '../../../src/app/statblocks/values/trackedNumbers';
import { roller, row } from './restFixtures';

const SPENT = trackedKey('hit_dice_spent');

/** A cleric 5 with 14 Constitution: 3 hit points of 38 left, 4 Hit Dice spent, slots used, one row back on a Short rest. */
function cleric(built: BuiltInTemplate): RestCharacter {
  const template = built.template;
  const record: Record<string, FieldValue> = {
    name: 'Lia', classes: [{ name: 'Clerc', level: 5, die: 'd8', caster: 'Complet' }], stats: [10, 10, 14, 10, 16, 10],
    spell_slots: [row('Niveau 1', 4, 4), row('Niveau 2', 3, 2), row('Niveau 3', 2, 1, FIVE_E_SHORT_REST_ID)],
  };
  const note: Record<string, FieldValue> = { ...record, ...Object.fromEntries(derivedValues(template, record)) };
  const resources: Record<string, ResourceValue> = { hp: { current: 3, max: 38 }, [SPENT]: { current: 4, max: 5 } };
  return {
    id: 'lia',
    name: 'Lia',
    resources: [HP_RESOURCE],
    resourceOf: resourceOfField(template, [HP_RESOURCE]),
    conditions: [],
    fields: new Map(template.fields.map((field) => [field.key, field])),
    resourceValue: (key) => resources[key],
    conditionValue: () => 0,
    fieldValue: (key) => note[key],
    lookup: (path) => path.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), note),
  };
}

function rest(built: BuiltInTemplate, id: string, spends: number, ...totals: number[]): { outcome: RestOutcome; rolled: string[] } {
  const button = built.template.recovery?.find((each) => each.id === id);
  if (!button) throw new Error(`no ${id}`);
  const character = cleric(built);
  const plan = restPlan(button, character);
  const spending = new Map(plan.rules.filter((rule) => rule.spend).map((rule) => [rule.ref, spends]));
  const roll = roller(...totals);
  return { outcome: restOutcome(plan, character, { picks: [], spends: spending }, roll), rolled: roll.rolled.map((each) => each.formula) };
}

const usedSlots = (outcome: RestOutcome): number[] | undefined =>
  (outcome.byCharacter.get('lia')?.counters.get('spell_slots')?.next as Array<{ used: number }> | undefined)?.map((slot) => slot.used);

describe.each([
  ['2014', FIVE_E_2014_CHARACTER, 2],
  ['2024', FIVE_E_2024_CHARACTER, 0],
])('the rests of a 5E character (%s rules)', (_, built, spentAfterLongRest) => {
  it('offer a Short rest and a Long rest, by ids that never change', () => {
    expect(built.template.recovery?.map((button) => [button.id, button.name])).toEqual([
      [FIVE_E_SHORT_REST_ID, 'Repos court'], [FIVE_E_LONG_REST_ID, 'Repos long'],
    ]);
  });

  it('a Long rest gives back every hit point, every spell slot and the Hit Dice the rules give back', () => {
    const { outcome } = rest(built, FIVE_E_LONG_REST_ID, 0);
    const changes = outcome.byCharacter.get('lia');
    expect(outcome.skipped).toEqual([]);
    expect(changes?.resources.get('hp')).toEqual({ current: 38, max: 38 });
    // 2014: half of the five Hit Dice, rounded down; 2024: all of them
    expect(changes?.resources.get(SPENT)).toEqual({ current: spentAfterLongRest, max: 5 });
    expect(usedSlots(outcome)).toEqual([0, 0, 0]);
  });

  it('a Short rest spends the Hit Dice chosen, each the class\'s die plus the Constitution modifier, and gives back the counters set to it', () => {
    const { outcome, rolled } = rest(built, FIVE_E_SHORT_REST_ID, 1, 7);
    const changes = outcome.byCharacter.get('lia');
    expect(rolled).toEqual(['1d8+(2)']);
    expect(changes?.resources.get('hp')).toEqual({ current: 10, max: 38 });
    expect(changes?.resources.get(SPENT)).toEqual({ current: 5, max: 5 });
    expect(usedSlots(outcome)).toEqual([4, 2, 0]);
  });

  it('a Short rest spends no more Hit Dice than are left', () => {
    const { outcome, rolled } = rest(built, FIVE_E_SHORT_REST_ID, 3, 12);
    expect(rolled).toEqual(['1d8+(2)']);
    expect(outcome.byCharacter.get('lia')?.resources.get(SPENT)?.current).toBe(5);
  });
});
