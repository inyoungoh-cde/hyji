import { ProjectTree } from "../sidebar/ProjectTree";
import { PaperControls } from "../sidebar/PaperControls";
import { KeywordGraph } from "../sidebar/KeywordGraph";
import { setGraphVisible, useLibraryStore } from "../../stores/library";
import { useEscape } from "../../hooks/useEscape";

export function Sidebar() {
  const graphVisible = useLibraryStore((s) => s.graphVisible);
  const selectMode = useLibraryStore((s) => s.selectMode);
  useEscape(selectMode, () => useLibraryStore.getState().setSelectMode(false));

  return (
    <div className="h-full flex flex-col bg-bg-secondary overflow-hidden">

      {/* ── PROJECTS — takes maximum space ── */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <ProjectTree />
      </div>

      <div className="border-t border-border" />

      {/* ── PAPERS filter/sort — compact bottom controls ── */}
      <div className="shrink-0">
        <PaperControls />
      </div>

      {/* ── KEYWORD GRAPH — very bottom ── */}
      <div className="border-t border-border p-3 shrink-0">
        <div className="flex items-center justify-between w-full">
          <button
            onClick={() => setGraphVisible(!graphVisible)}
            className="flex items-center gap-1.5 group flex-1"
          >
            <span className="text-section font-bold uppercase tracking-wider text-text-tertiary group-hover:text-text-secondary transition-colors">
              Keyword Graph
            </span>
            <span className="text-caption text-text-tertiary group-hover:text-text-secondary transition-colors">
              {graphVisible ? "▾" : "▸"}
            </span>
          </button>
          <button
            onClick={() => useLibraryStore.setState({ graphFullscreen: true })}
            className="text-small text-text-tertiary hover:text-accent transition-colors px-1 py-0.5 rounded hover:bg-bg-tertiary"
            title="Expand full-screen (Ctrl+G)"
          >
            ⤢
          </button>
        </div>
        {graphVisible && <KeywordGraph />}
      </div>
    </div>
  );
}
