// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The rests of the 5E player character, on the recovery engine (`recovery/`). A Short rest spends Hit
 * Dice, each rolling the first class's die plus the Constitution modifier, and gives back the counters
 * set to it; a Long rest gives back every hit point, every spell slot and the Hit Dice spent: half the
 * character's total (at least one) under the 2014 rules, all of them under the 2024 rules. Button ids
 * never change: requests, counter rows (`reset`) and logs name them.
 */

import type { RecoveryButton, ResourceTarget } from '../../recovery/recoveryTypes';

export const FIVE_E_SHORT_REST_ID = '5e-short-rest';
export const FIVE_E_LONG_REST_ID = '5e-long-rest';

const HIT_POINTS: ResourceTarget = { kind: 'resource', field: 'hp' };
/** The Hit Dice spent, a tracked number up to the character's level. */
const HIT_DICE_SPENT: ResourceTarget = { kind: 'resource', field: 'hit_dice_spent' };
/** One Hit Die spent on a Short rest. */
const HIT_DIE_ROLL = '1d@hit_die+@constitution_modifier';

/** The Short rest and the Long rest of a sheet; `allHitDice`: a Long rest gives back every Hit Die spent (2024 rules). */
export function characterRests(allHitDice: boolean): RecoveryButton[] {
  return [
    {
      id: FIVE_E_SHORT_REST_ID,
      name: 'Repos court',
      rules: [
        { target: HIT_POINTS, does: 'spend', from: HIT_DICE_SPENT, each: HIT_DIE_ROLL },
        { target: { kind: 'counters', field: 'spell_slots', rows: [FIVE_E_SHORT_REST_ID] }, does: 'full' },
      ],
    },
    {
      id: FIVE_E_LONG_REST_ID,
      name: 'Repos long',
      rules: [
        { target: HIT_POINTS, does: 'full' },
        allHitDice
          ? { target: HIT_DICE_SPENT, does: 'full' }
          : { target: HIT_DICE_SPENT, does: 'share', share: 0.5, round: 'down', min: 1 },
        { target: { kind: 'counters', field: 'spell_slots', rows: 'all' }, does: 'full' },
      ],
    },
  ];
}
