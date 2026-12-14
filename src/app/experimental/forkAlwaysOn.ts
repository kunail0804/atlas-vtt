import { EXPERIMENTAL_FEATURES, type ExperimentalFeatureId } from './experimentalFeatures';

/**
 * Upstream's experimental features this fork ships switched on: the statblock editor is the engine of
 * its character sheets. They are on whatever the settings say and never offered on the page.
 */
export const FORK_ALWAYS_ON: ReadonlySet<ExperimentalFeatureId> = new Set<ExperimentalFeatureId>(['statblockEditor']);

/** The experimental features the GM may switch, for every page that lists them (Atlas' settings, the command palette). */
export function offeredExperimentalFeatures(): readonly (typeof EXPERIMENTAL_FEATURES)[number][] {
  return EXPERIMENTAL_FEATURES.filter(({ id }) => !FORK_ALWAYS_ON.has(id));
}
