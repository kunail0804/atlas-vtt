import { describe, expect, it } from 'vitest';
import { CATALOG_CREATURE_FILTERS } from '../../src/app/creatures/creatureFieldCatalog';
import { factsOf } from '../../src/app/creatures/creatureFacts';
import { evaluateCreatureFilters, type CreatureFacets } from '../../src/app/creatures/creatureFilterEngine';
import { withRange } from '../../src/app/creatures/creatureSelection';
import type { IndexedCreature } from '../../src/app/creatures/CreatureIndex';
import { NO_MEANINGS } from '../../src/app/statblocks/resolve/fieldMeanings';
import { keywordLookup, parseQuery } from '../../src/app/search/querySyntax';
import { applyFilterTokens, type SearchFilters } from '../../src/app/packages/components/asset-manager/search/applyFilterTokens';
import { filterKeywords } from '../../src/app/packages/components/asset-manager/search/filterKeywords';
import { filterSuggestions } from '../../src/app/packages/components/asset-manager/search/filterSuggestions';
import type { CreatureFilterSelection } from '../../src/app/types/creatureFilterTypes';

const NONE = { include: [], exclude: [] };
const NO_SELECTION: CreatureFilterSelection = { statblock: 'any', layouts: NONE, ranges: {}, options: {}, text: NONE };
const definitions = CATALOG_CREATURE_FILTERS;
const keywords = filterKeywords('tokens', definitions);
const lookup = keywordLookup(keywords);

/** Goblin (1/4), Ogre (2), a red dragon (6) and two tokens without a statblock. */
const creatures: Record<string, string> = { 'Goblin.md': '1/4', 'Ogre.md': '2', 'Red.md': '6' };
const tokens = [...Object.keys(creatures).map((statblockPath) => ({ statblockPath })), {}, {}];
const creature = (path: string): IndexedCreature | null => (creatures[path]
  ? { path, fields: { cr: creatures[path] }, templateId: null, meanings: NO_MEANINGS, lookName: null }
  : null);
const facts = tokens.map((token) => factsOf(token, creature, definitions));

function facets(selection = NO_SELECTION): CreatureFacets {
  return evaluateCreatureFilters(facts, definitions, selection).facets;
}

/** What Enter takes at the end of `text`: the first suggestion, completed as the field does. */
function enter(text: string): string {
  const suggestions = filterSuggestions(text, text.length, { keywords, lookup, facets: facets(), tags: [] });
  const first = suggestions?.items[0];
  if (!suggestions || !first || first.kind !== 'value' || suggestions.context.kind !== 'value') return text;
  return text.slice(0, suggestions.context.valueStart) + first.insert;
}

function committed(text: string): CreatureFilterSelection {
  const filters: SearchFilters = { selection: NO_SELECTION, tagIds: [] };
  return applyFilterTokens(text, parseQuery(text, lookup).tokens, filters, { facets: facets(), tags: [] }).filters.selection;
}

describe('a range filter typed in the search', () => {
  it('commits the rating typed in full, not a longer value it begins', () => {
    const suggestions = filterSuggestions('cr>=1', 5, { keywords, lookup, facets: facets(), tags: [] });
    expect(suggestions?.items.map((item) => item.kind === 'value' && item.label)).toEqual(['1', '1/4']);
    expect(enter('cr>=1')).toBe('cr>=1');
    expect(committed(enter('cr>=1')).ranges.cr).toEqual({ min: 1, max: Infinity });
  });

  it('keeps offering the values in view while the rating is not complete', () => {
    const suggestions = filterSuggestions('cr>=1/', 6, { keywords, lookup, facets: facets(), tags: [] });
    expect(suggestions?.items.map((item) => item.kind === 'value' && item.label)).toEqual(['1/4']);
  });

  it('stays a filter when it spans every value in view, and hides the tokens without a statblock', () => {
    const selection = committed('cr>=1/4');
    expect(selection.ranges.cr).toEqual({ min: 0.25, max: Infinity });
    const result = evaluateCreatureFilters(facts, definitions, selection);
    expect(result.passes.filter(Boolean)).toHaveLength(3);
    expect(result.hidden.withoutStatblock).toBe(2);
  });

  it('is no filter once the panel slider is drawn to both ends, which passes no range', () => {
    const narrowed = withRange(NO_SELECTION, 'cr', { min: 2, max: 6 });
    expect(withRange(narrowed, 'cr', null).ranges.cr).toBeUndefined();
  });
});
