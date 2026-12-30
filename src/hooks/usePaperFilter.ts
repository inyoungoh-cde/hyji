import { useCallback, useMemo } from "react";
import { useKeywordsStore } from "../stores/keywords";
import { useLibraryStore } from "../stores/library";
import { usePapersStore } from "../stores/papers";
import { useUiStore } from "../stores/ui";
import { normalizeLevel } from "../lib/level";
import type { Paper } from "../types";

/** The sidebar's filters (★ level, ⚑, text, graph keyword) as one predicate —
 *  shared by the tree and by "select All", so both mean the same papers. */
export function usePaperFilter(): (paper: Paper) => boolean {
  const levelFilter = useLibraryStore((s) => s.levelFilter);
  const revisitOnly = useLibraryStore((s) => s.revisitOnly);
  const query = useLibraryStore((s) => s.searchQuery).trim().toLowerCase();
  const keywordFilter = useUiStore((s) => s.keywordFilter);
  const keywords = useKeywordsStore((s) => s.keywords);

  const withKeyword = useMemo(
    () => (keywordFilter ? new Set(keywords.filter((k) => k.keyword === keywordFilter).map((k) => k.paper_id)) : null),
    [keywords, keywordFilter]
  );
  return useCallback((p: Paper) => {
    if (levelFilter && normalizeLevel(p.level) !== levelFilter) return false;
    if (revisitOnly && !p.revisit) return false;
    if (withKeyword && !withKeyword.has(p.id)) return false;
    return !query || [p.title, p.authors, p.first_author, p.venue, p.summary].join(" ").toLowerCase().includes(query);
  }, [levelFilter, revisitOnly, withKeyword, query]);
}

export function useVisiblePapers(): Paper[] {
  const papers = usePapersStore((s) => s.papers);
  const matches = usePaperFilter();
  return useMemo(() => papers.filter(matches), [papers, matches]);
}
