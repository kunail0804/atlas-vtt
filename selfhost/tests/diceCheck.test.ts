import { describe, expect, it } from 'vitest';
import { checkTrayFormula } from '../player/src/diceCheck.ts';

// The page's dice tray reads a side written after a formula as the GM's does (#241).
describe('what the player\'s dice tray lets go to the GM', () => {
  it('takes a formula with advantage or disadvantage written after it', () => {
    expect(checkTrayFormula('1d20+7 adv')).toBeNull();
    expect(checkTrayFormula('1d20 dis')).toBeNull();
    expect(checkTrayFormula('2d6+3')).toBeNull();
  });

  it('still refuses a word that is no side, nor a die or a number', () => {
    expect(checkTrayFormula('1d20+7 foo')).toMatchObject({ code: expect.any(String) });
    expect(checkTrayFormula('1d20+7 advantage')).toMatchObject({ code: expect.any(String) });
  });
});
