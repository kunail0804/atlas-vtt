import type { MeasurementSettings } from '../../grid/measurementFormat';
import type { SharedMeasurement } from '../protocol/index.ts';

/**
 * A shared measurement as the plugin's tools read it on a player's page: the exact inverse of what the
 * GM's Atlas sends (`sharedRules`). A diagonal told as `alternating` with `manhattan` is Manhattan, the
 * cell rule is the areas' `areaCellRule`, and a named unit keeps its name; what an older GM does not
 * tell stays unset, read as the plugin's defaults.
 */
export function measurementOfShared(shared: SharedMeasurement): MeasurementSettings {
  return {
    mode: shared.mode,
    unitType: shared.unitType,
    unitDistance: shared.unitDistance,
    ruleDistance: shared.ruleDistance,
    diagonalRule: shared.manhattan === true ? 'manhattan' : shared.diagonalRule,
    rangeBands: shared.rangeBands.map(({ name, maxSquares }) => ({ name, maxSquares })),
    coneAngle: shared.coneAngle,
    ...(shared.unitName !== undefined && { unitName: shared.unitName }),
    ...(shared.cellRule !== undefined && { areaCellRule: shared.cellRule }),
    ...(shared.coneEnd !== undefined && { coneEnd: shared.coneEnd }),
  };
}
