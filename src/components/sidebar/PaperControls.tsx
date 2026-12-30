import { useState } from "react";
import { emitMenuEvent } from "../../lib/menuEvents";
import { useUiStore } from "../../stores/ui";
import { SORT_KEYS, useLibraryStore } from "../../stores/library";
import { useVisiblePapers } from "../../hooks/usePaperFilter";
import { LEVELS } from "../../types";
import { LEVEL_COLOR, LEVEL_HINT, REVISIT_COLOR, REVISIT_HINT, levelStars } from "../../lib/level";

export function PaperControls() {
  const { levelFilter, revisitOnly, sortBy, selectMode, selectedIds, searchQuery, setSortBy, setSelectMode, setSelection } =
    useLibraryStore();
  const onLevelFilter = (v: typeof levelFilter) => useLibraryStore.setState({ levelFilter: v });
  const onRevisitOnly = (v: boolean) => useLibraryStore.setState({ revisitOnly: v });
  const onSearchQuery = (v: string) => useLibraryStore.setState({ searchQuery: v });
  const keywordFilter = useUiStore((s) => s.keywordFilter);
  const setKeywordFilter = useUiStore((s) => s.setKeywordFilter);
  const visiblePapers = useVisiblePapers();
  const [showSearch, setShowSearch] = useState(!!searchQuery);

  const hasFilters = levelFilter || revisitOnly || searchQuery.trim() || keywordFilter;

  return (
    <div className="flex flex-col">
      {/* Header row */}
      <div className="flex items-center justify-between px-3 py-1.5">
        <span className="text-section font-bold uppercase tracking-wider text-text-secondary">
          Papers
        </span>
        <div className="flex items-center gap-1.5">
          {/* Sort lives in the header so the chip row below never wraps at
              the narrowest sidebar width (a wrapped row moved the chips
              and made the ✕ / ⚑ land on the wrong line). */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(SORT_KEYS.find((k) => k === e.target.value) ?? "manual")}
            className="text-caption bg-bg-tertiary text-text-secondary border border-border rounded px-1 py-0 outline-none focus:border-accent/40 cursor-pointer max-w-[72px]"
            title="Sort papers"
          >
            <option value="manual">Order</option>
            <option value="date_read">Date</option>
            <option value="year">Year</option>
            <option value="title">Title</option>
            <option value="author">Author</option>
            <option value="level">Level ★</option>
            <option value="revisit">Revisit ⚑</option>
          </select>
          <button
            onClick={() => {
              // Closing the box also clears it: an invisible filter looks like
              // papers went missing.
              if (showSearch) onSearchQuery("");
              setShowSearch(!showSearch);
            }}
            className={`text-section transition-colors ${showSearch ? "text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
            title="Filter this list by title, author, venue or summary"
          >
            ⌕
          </button>
          <button
            onClick={() => setSelectMode(!selectMode)}
            className={`text-caption font-bold uppercase tracking-wider px-1.5 py-0.5 rounded transition-colors ${
              selectMode ? "bg-accent text-bg-primary" : "text-text-tertiary hover:text-accent"
            }`}
            title="Select mode for export"
          >
            {selectMode ? "Done" : "Sel"}
          </button>
        </div>
      </div>

      {/* Search bar */}
      {showSearch && (
        <div className="px-3 pb-1.5">
          <input
            autoFocus
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQuery(e.target.value)}
            placeholder="Filter papers…"
            className="w-full bg-bg-tertiary border border-border rounded-[6px] px-2 py-0.5 text-small text-text-primary placeholder:text-text-tertiary outline-none focus:border-accent/40"
          />
        </div>
      )}

      {/* Filter chips (★ level, ⚑ revisit — same glyphs as the rows) */}
      <div className="px-2 pb-1.5 flex flex-nowrap gap-0.5 items-center">
        {LEVELS.map((lv) => {
          const active = levelFilter === lv;
          const c = LEVEL_COLOR[lv];
          return (
            <button
              key={lv}
              onClick={() => onLevelFilter(active ? null : lv)}
              title={`${LEVEL_HINT[lv]} — click to filter`}
              className={`px-1 py-0.5 rounded text-caption font-bold border transition-colors tracking-tighter ${
                active ? "" : "bg-transparent text-text-tertiary border-transparent hover:border-border hover:text-text-secondary"
              }`}
              style={active ? { color: c, background: `${c}36`, borderColor: `${c}44` } : undefined}
            >
              {levelStars(lv)}
            </button>
          );
        })}
        <span className="text-border mx-0.5">|</span>
        <button
          onClick={() => onRevisitOnly(!revisitOnly)}
          title={`${REVISIT_HINT} — click to show flagged papers only`}
          className={`px-1 py-0.5 rounded text-caption font-bold border transition-colors ${
            revisitOnly ? "" : "bg-transparent text-text-tertiary border-transparent hover:border-border hover:text-text-secondary"
          }`}
          style={revisitOnly ? { color: REVISIT_COLOR, background: `${REVISIT_COLOR}36`, borderColor: `${REVISIT_COLOR}44` } : undefined}
        >
          ⚑
        </button>
        {hasFilters && (
          <button
            onClick={() => { onLevelFilter(null); onRevisitOnly(false); onSearchQuery(""); setKeywordFilter(null); }}
            className="px-1 py-0.5 rounded text-caption border-transparent text-text-tertiary hover:text-accent transition-colors ml-0.5"
            title="Clear filters"
          >
            ✕
          </button>
        )}
      </div>

      {/* Keyword picked in the graph — shown here too, since the graph may be
          collapsed or scoped to another folder. */}
      {keywordFilter && (
        <div className="px-3 pb-1.5 -mt-0.5">
          <button
            onClick={() => setKeywordFilter(null)}
            className="max-w-full flex items-center gap-1 px-1.5 py-0.5 rounded-full text-caption border border-accent/40 bg-accent/10 text-accent hover:bg-accent/20 transition-colors"
            title={`Showing papers with the keyword "${keywordFilter}" — click to clear`}
          >
            <span className="truncate"># {keywordFilter}</span>
            <span className="shrink-0">✕</span>
          </button>
        </div>
      )}

      {/* Select mode toolbar */}
      {selectMode && (
        <div className="px-3 pb-1.5 flex items-center gap-2 border-t border-border pt-1.5">
          <button
            onClick={() => setSelection(new Set(visiblePapers.map((p) => p.id)))}
            title={hasFilters ? "Select every paper that matches the filters" : "Select every paper"}
            className="text-caption text-accent hover:opacity-80"
          >
            All
          </button>
          <button
            onClick={() => setSelection(new Set())}
            className="text-caption text-text-tertiary hover:text-text-secondary"
          >
            None
          </button>
          <span className="text-caption text-text-tertiary ml-auto">{selectedIds.size} selected</span>
        </div>
      )}

      {/* Export button in select mode — opens the export dialog */}
      {selectMode && (
        <div className="px-2 pb-2 flex flex-col gap-1">
          <button
            onClick={() => emitMenuEvent("export-selected")}
            disabled={selectedIds.size === 0}
            className="w-full flex items-center justify-between px-2 py-1 rounded-[5px] border border-accent/40 bg-accent/10 hover:bg-accent/20 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
          >
            <span className="text-caption font-medium text-accent">Export Selected…</span>
            <span className="text-caption text-text-tertiary">{selectedIds.size}</span>
          </button>
        </div>
      )}

    </div>
  );
}
