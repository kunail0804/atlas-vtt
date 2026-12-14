import { useCallback, useMemo } from 'react';
import { emptyCreatureSelection, type CreatureFilterDefinition } from '../../../../types/creatureFilterTypes';
import { keywordLookup, parseQuery } from '../../../../search/querySyntax';
import type { Tab, Tag } from '../types';
import { activeFilterChips, type FilterChipGroup } from '../search/activeFilterChips';
import { applyFilterTokens } from '../search/applyFilterTokens';
import { filterKeywords, type FilterKeyword } from '../search/filterKeywords';
import { filterSuggestions, type FilterSuggestions } from '../search/filterSuggestions';
import type { CreatureFilterPanel } from './useCreatureFilters';

export interface SearchKeywords {
  keywords: FilterKeyword[];
  lookup: ReadonlyMap<string, FilterKeyword>;
  /** The plain words of the search, which names must contain; filter tokens are left out. */
  nameQuery: string;
}

/** The keywords the search of `tab` understands, and the name search left once they are taken out. */
export function useSearchKeywords(tab: Tab, definitions: readonly CreatureFilterDefinition[], search: string, favorites = false): SearchKeywords {
  const keywords = useMemo(() => filterKeywords(tab, definitions, favorites), [tab, definitions, favorites]);
  const lookup = useMemo(() => keywordLookup(keywords), [keywords]);
  const nameQuery = useMemo(() => parseQuery(search, lookup).leftover, [search, lookup]);
  return { keywords, lookup, nameQuery };
}

export interface FilterSearch {
  suggestionsFor: (text: string, cursor: number) => FilterSuggestions | null;
  /** Applies the filter tokens in `text` and returns the text that stays in the field. */
  commit: (text: string) => string;
  chips: FilterChipGroup[];
  /** Active filters besides the text search. */
  activeCount: number;
  /** The creature filters; set on the Characters tab only. */
  panel: CreatureFilterPanel | null;
  /** Clears the search and every filter. */
  reset: () => void;
}

/** A search without filters: no keywords, suggestions, chips or panel; the text is searched as it is. */
export const PLAIN_SEARCH: FilterSearch = {
  suggestionsFor: () => null,
  commit: (text) => text,
  chips: [],
  activeCount: 0,
  panel: null,
  reset: () => undefined,
};

interface FilterSearchOptions {
  keywords: SearchKeywords;
  setSearch: (search: string) => void;
  panel: CreatureFilterPanel | null;
  tags: readonly Tag[];
  tagIds: readonly string[];
  setTagIds: (update: (current: string[]) => string[]) => void;
  /** Showing only favourites, where the search offers it (`useSearchKeywords` with `favorites`). */
  favorites?: { on: boolean; set: (on: boolean) => void };
}

const NO_FAVORITES = { on: false, set: (): void => undefined };

/**
 * The asset search with filters: typed `keyword:value` tokens become filters
 * when committed, the filter panel edits the same filters, and every active
 * filter shows as a chip.
 */
export function useFilterSearch({ keywords, setSearch, panel, tags, tagIds, setTagIds, favorites = NO_FAVORITES }: FilterSearchOptions): FilterSearch {
  const facets = panel?.result.facets ?? null;
  const wordFacets = panel?.wordFacets ?? null;
  const selection = panel?.selection ?? null;

  const suggestionsFor = useCallback(
    (text: string, cursor: number) => filterSuggestions(text, cursor, { keywords: keywords.keywords, lookup: keywords.lookup, facets, wordFacets, tags }),
    [keywords, facets, wordFacets, tags],
  );

  const commit = useCallback((text: string): string => {
    const { tokens, leftover, incomplete } = parseQuery(text, keywords.lookup);
    if (tokens.length === 0) return text;
    const current = { selection: selection ?? emptyCreatureSelection(), tagIds: [...tagIds], favorites: favorites.on };
    const { filters, words } = applyFilterTokens(text, tokens, current, { facets, tags });
    if (panel && filters.selection !== current.selection) panel.setSelection(() => filters.selection);
    if (filters.tagIds.length !== tagIds.length) setTagIds(() => filters.tagIds);
    if (filters.favorites !== favorites.on) favorites.set(filters.favorites);
    return [...words, leftover, ...incomplete].filter(Boolean).join(' ');
  }, [keywords, selection, tagIds, facets, tags, panel, setTagIds, favorites]);

  const chips = useMemo(() => activeFilterChips({
    selection: selection ?? emptyCreatureSelection(),
    definitions: panel?.definitions ?? [],
    facets,
    tagIds,
    tags,
    favorites: favorites.on,
    setSelection: panel?.setSelection ?? (() => undefined),
    setTagIds,
    setFavorites: favorites.set,
  }), [selection, panel, facets, tagIds, tags, setTagIds, favorites]);

  const reset = useCallback((): void => {
    setSearch('');
    setTagIds(() => []);
    favorites.set(false);
    panel?.setSelection(() => emptyCreatureSelection());
  }, [setSearch, setTagIds, panel, favorites]);

  return {
    suggestionsFor,
    commit,
    chips,
    activeCount: chips.reduce((sum, group) => sum + group.items.length, 0),
    panel,
    reset,
  };
}
