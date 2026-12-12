import { parseFormula, type FormulaError } from '../../../src/app/tools/parseFormula.ts';
import { writtenSide } from '../../../src/app/tools/writtenAdvantage.ts';

/**
 * What the page's dice tray checks before a roll goes to the GM: the formula without the side written
 * after it (`1d20+7 adv`), as the GM's own tray reads it. Only a first look: the GM's Atlas checks the
 * roll again with the map's rules, which decide what the side does.
 */
export function checkTrayFormula(formula: string): FormulaError | null {
  const parsed = parseFormula(writtenSide(formula).formula);
  return 'code' in parsed ? parsed : null;
}
