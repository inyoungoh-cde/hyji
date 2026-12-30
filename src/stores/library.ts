import { create } from "zustand";
import type { Level, Paper } from "../types";

/**
 * What the sidebar shows and has selected. Lives outside the components
 * because hiding the sidebar (Ctrl+B, Focus Mode) unmounts them — filters,
 * selection and open folders used to be lost on every toggle.
 */
export const SORT_KEYS = ["manual", "date_read", "year", "title", "author", "level", "revisit"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

interface LibraryState {
  levelFilter: Level | null;
  revisitOnly: boolean;
  searchQuery: string;
  sortBy: SortKey;
  collapsed: Set<string>;
  selectMode: boolean;
  selectedIds: Set<string>;
  graphVisible: boolean;
  graphFullscreen: boolean;
  /** Papers handed to the export dialog; null = closed. */
  exporting: Paper[] | null;

  setSortBy: (key: SortKey) => void;
  setCollapsed: (update: (prev: Set<string>) => Set<string>) => void;
  setSelection: (ids: Set<string>) => void;
  toggleSelected: (id: string) => void;
  setSelectMode: (on: boolean) => void;
  /** Forget deleted papers — a selection must only hold what can be acted on. */
  pruneSelection: (existing: Set<string>) => void;
}

function load(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function save(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* ignore */ }
}
function loadCollapsed(): Set<string> {
  try {
    const v: unknown = JSON.parse(load("hyji:collapsed-folders") ?? "[]");
    if (Array.isArray(v)) return new Set(v.filter((x): x is string => typeof x === "string"));
  } catch { /* ignore */ }
  return new Set();
}

export const useLibraryStore = create<LibraryState>((set) => ({
  levelFilter: null,
  revisitOnly: false,
  searchQuery: "",
  sortBy: SORT_KEYS.find((k) => k === load("hyji:sort-by")) ?? "manual",
  collapsed: loadCollapsed(),
  selectMode: false,
  selectedIds: new Set(),
  graphVisible: load("hyji:graph-visible") !== "0",
  graphFullscreen: false,
  exporting: null,

  setSortBy: (sortBy) => {
    save("hyji:sort-by", sortBy);
    set({ sortBy });
  },
  setCollapsed: (update) =>
    set((s) => {
      const collapsed = update(s.collapsed);
      save("hyji:collapsed-folders", JSON.stringify([...collapsed]));
      return { collapsed };
    }),
  setSelection: (selectedIds) => set({ selectedIds }),
  toggleSelected: (id) =>
    set((s) => {
      const selectedIds = new Set(s.selectedIds);
      if (!selectedIds.delete(id)) selectedIds.add(id);
      return { selectedIds };
    }),
  setSelectMode: (selectMode) => set(selectMode ? { selectMode } : { selectMode, selectedIds: new Set() }),
  pruneSelection: (existing) =>
    set((s) => {
      const kept = [...s.selectedIds].filter((id) => existing.has(id));
      return kept.length === s.selectedIds.size ? {} : { selectedIds: new Set(kept) };
    }),
}));

export function setGraphVisible(on: boolean): void {
  save("hyji:graph-visible", on ? "1" : "0");
  useLibraryStore.setState({ graphVisible: on });
}
