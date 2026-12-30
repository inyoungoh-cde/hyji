import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { open as shellOpen } from "@tauri-apps/plugin-shell";
import { Sidebar } from "./components/layout/Sidebar";
import { Splitter } from "./components/layout/Splitter";
import { PdfViewer } from "./components/layout/PdfViewer";
import { TrackerPanel } from "./components/layout/TrackerPanel";
import { AboutModal } from "./components/shared/AboutModal";
import { KeyboardShortcutsModal } from "./components/shared/KeyboardShortcutsModal";
import { PreferencesDialog } from "./components/shared/PreferencesDialog";
import { GlobalSearch } from "./components/shared/GlobalSearch";
import { UpdateDialog } from "./components/shared/UpdateDialog";
import { ensureLibraryIndexed } from "./lib/ftsSearch";
import { useUiStore, SIDEBAR_DEFAULT, TRACKER_DEFAULT } from "./stores/ui";
import { usePapersStore } from "./stores/papers";
import { useProjectsStore } from "./stores/projects";
import { useKeywordsStore } from "./stores/keywords";
import { useNetworkStore } from "./stores/network";
import { useUpdaterStore } from "./stores/updater";
import { emitMenuEvent, hasMenuListener, onMenuEvent } from "./lib/menuEvents";
import { isBrowserKey, shortcutAction } from "./lib/shortcuts";
import { isModalOpen } from "./hooks/useEscape";
import { useLibraryStore } from "./stores/library";
import { ExportDialog } from "./components/shared/ExportDialog";
import { KeywordGraphFullscreen } from "./components/sidebar/KeywordGraphFullscreen";
import { EDITOR_HISTORY_EVENT } from "./components/tracker/BulletEditor";
import { importOrOpenPdf } from "./lib/openPdf";
import { syncFileLocations } from "./lib/relocate";
import { useFileStatusStore } from "./stores/fileStatus";
import { MissingPdfsDialog } from "./components/shared/MissingPdfsDialog";
import { FileNotice } from "./components/shared/FileNotice";

const SIDEBAR_MIN = 160;
const SIDEBAR_MAX = 320;
const TRACKER_MIN = 280;
const TRACKER_MAX = 480;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Edit → Undo / Redo for whatever text field has the focus. */
function editHistory(dir: "undo" | "redo") {
  const el = document.activeElement;
  // The note editors keep their own history; other fields use the browser's.
  if (el?.classList.contains("hyji-bullets")) el.dispatchEvent(new CustomEvent(EDITOR_HISTORY_EVENT, { detail: dir }));
  else document.execCommand(dir);
}

async function exportSelected() {
  const { selectedIds } = useLibraryStore.getState();
  const exporting = usePapersStore.getState().papers.filter((p) => selectedIds.has(p.id));
  if (exporting.length > 0) {
    useLibraryStore.setState({ exporting });
    return;
  }
  const { message } = await import("@tauri-apps/plugin-dialog");
  await message(
    "No papers selected. Ctrl+click / Shift+click papers in the sidebar, or turn on Selection Mode (Ctrl+Shift+S) and check the papers you want to export.",
    { title: "Export Selected", kind: "info" }
  );
}

/** Run a menu item or its shortcut. Items that act inside a panel open that
 *  panel first; with the panel closed they turn the thing on, never off. */
function runAction(id: string) {
  const ui = useUiStore.getState();
  if (id === "expand-metadata") {
    if (!ui.activePaperId) return;
    ui.setMetaOpen(ui.trackerVisible ? !ui.metaOpen : true);
    if (!ui.trackerVisible) ui.toggleTracker();
  } else if (id === "selection-mode") {
    const lib = useLibraryStore.getState();
    lib.setSelectMode(ui.sidebarVisible ? !lib.selectMode : true);
    if (!ui.sidebarVisible) ui.toggleSidebar();
  } else if (id === "new-project" && !hasMenuListener(id)) {
    ui.toggleSidebar();
    // Give React a beat to mount the sidebar and register its handler
    setTimeout(() => emitMenuEvent(id), 120);
  } else {
    emitMenuEvent(id);
  }
}

export default function App() {
  const [aboutOpen, setAboutOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);

  const {
    sidebarWidth,
    trackerWidth,
    sidebarVisible,
    trackerVisible,
    setSidebarWidth,
    setTrackerWidth,
    toggleSidebar,
    toggleTracker,
    textSize,
    setTextSize,
  } = useUiStore();

  const exporting = useLibraryStore((s) => s.exporting);
  const graphFullscreen = useLibraryStore((s) => s.graphFullscreen);

  // Apply text size class to <html> element
  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove("font-large", "font-xlarge");
    if (textSize === "large")  html.classList.add("font-large");
    if (textSize === "xlarge") html.classList.add("font-xlarge");
  }, [textSize]);

  // App-level data bootstrap. Panels can start hidden (viewer-only layout),
  // so loading papers/projects must never depend on Sidebar being mounted.
  useEffect(() => {
    Promise.all([
      usePapersStore.getState().fetchPapers(),
      useProjectsStore.getState().fetchProjects(),
    ])
      .then(() => syncFileLocations())
      .catch(console.error);
  }, []);

  // PDFs are usually renamed or moved in Explorer while HYJI is open —
  // re-check when the user comes back to the window.
  useEffect(() => {
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 5000) return;
      last = Date.now();
      syncFileLocations().catch(console.error);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  // Keywords follow the paper set: fetch + auto-extract for papers that have
  // none yet. Owned here (not in KeywordGraph) so it runs even when the
  // sidebar or the graph section is hidden.
  const papers = usePapersStore((s) => s.papers);
  const paperIdKey = papers.map((p) => p.id).join(",");
  // A PDF attached to an existing paper has to be indexed as well.
  const pdfKey = papers.map((p) => `${p.id}:${p.pdf_path}`).join("\n");
  useEffect(() => {
    const { fetchKeywords, autoExtractForPapers } = useKeywordsStore.getState();
    useLibraryStore.getState().pruneSelection(new Set(papers.map((p) => p.id)));
    if (papers.length === 0) {
      fetchKeywords().catch(console.error);
      return;
    }
    fetchKeywords()
      .then(() => autoExtractForPapers(papers))
      .catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperIdKey]);

  // Full-text search index follows the paper set too — new/changed PDFs are
  // indexed in the background a few seconds after the library settles.
  useEffect(() => {
    if (papers.length === 0) return;
    const t = setTimeout(() => {
      // Locations first (also records new papers' file identity), and the
      // store's current rows: paths may have been updated since this ran.
      syncFileLocations()
        .then(() => ensureLibraryIndexed(usePapersStore.getState().papers))
        .catch((e) => console.warn("[hyji fts] background indexing failed:", e));
    }, 4000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfKey]);

  // Menu events: toggle panels + modals + text size
  useEffect(() => {
    const unsubs = [
      onMenuEvent("toggle-sidebar", toggleSidebar),
      onMenuEvent("toggle-tracker", toggleTracker),
      onMenuEvent("reset-layout", () => useUiStore.getState().resetPanelSizes()),
      onMenuEvent("undo-edit", () => editHistory("undo")),
      onMenuEvent("redo-edit", () => editHistory("redo")),
      onMenuEvent("export-selected", exportSelected),
      onMenuEvent("export-all", () => {
        const all = usePapersStore.getState().papers;
        if (all.length > 0) useLibraryStore.setState({ exporting: all });
      }),
      onMenuEvent("keyword-graph", () => useLibraryStore.setState({ graphFullscreen: true })),
      onMenuEvent("about", () => setAboutOpen(true)),
      onMenuEvent("check-updates", () => { useUpdaterStore.getState().runCheck(); }),
      onMenuEvent("shortcuts", () => setShortcutsOpen(true)),
      onMenuEvent("preferences", () => setPreferencesOpen(true)),
      onMenuEvent("find-missing", () => useFileStatusStore.getState().openDialog()),
      onMenuEvent("find-paper", () => useUiStore.getState().openSearchOverlay("library")),
      onMenuEvent("github", () => shellOpen("https://github.com/inyoungoh-cde/hyji")),
      onMenuEvent("text-size-normal", () => setTextSize("normal")),
      onMenuEvent("text-size-large",  () => setTextSize("large")),
      onMenuEvent("text-size-xlarge", () => setTextSize("xlarge")),
      // Tools → Auto Fit Width on Open. The native check item flips its own
      // mark on click; the store is the source of truth and re-syncs it.
      onMenuEvent("auto-fit", () => useUiStore.getState().toggleAutoFitOnOpen()),
      onMenuEvent("cite-authors", () => useUiStore.getState().toggleCiteField("authors")),
      onMenuEvent("cite-title", () => useUiStore.getState().toggleCiteField("title")),
      onMenuEvent("cite-venue", () => useUiStore.getState().toggleCiteField("venue")),
      onMenuEvent("cite-year", () => useUiStore.getState().toggleCiteField("year")),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, [toggleSidebar, toggleTracker, setTextSize]);

  // Keep the Tools → Auto Fit Width on Open check mark equal to the saved
  // preference (the Rust side builds it checked; this corrects it at launch).
  const autoFitOnOpen = useUiStore((s) => s.autoFitOnOpen);
  useEffect(() => {
    invoke("set_menu_checked", { id: "auto-fit", checked: autoFitOnOpen }).catch(() => undefined);
  }, [autoFitOnOpen]);
  // Same for View → Citation Preview on Hover.
  const citeFields = useUiStore((s) => s.citeFields);
  useEffect(() => {
    for (const [field, on] of Object.entries(citeFields)) {
      invoke("set_menu_checked", { id: `cite-${field}`, checked: on }).catch(() => undefined);
    }
  }, [citeFields]);

  // File > Export Selected... is grayed out while nothing is selected.
  const hasSelection = useLibraryStore((s) => s.selectedIds.size > 0);
  useEffect(() => {
    invoke("set_export_selected_enabled", { enabled: hasSelection }).catch(() => undefined);
  }, [hasSelection]);

  // Keyboard shortcuts — the one place that maps keys to actions.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isBrowserKey(e) && !import.meta.env.DEV) {
        e.preventDefault();
        return;
      }
      const action = shortcutAction(e);
      if (!action) return;
      e.preventDefault();
      if (e.repeat && !action.startsWith("zoom-")) return;
      if (isModalOpen()) return; // act on the dialog in front, not on what's behind it
      runAction(action);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  // Listen for Tauri menu events (emitted from Rust via on_menu_event)
  // Use cancelled flag to handle StrictMode double-invoke race:
  // if cleanup runs before the Promise resolves, unlisten is still null
  // and the first Tauri listener leaks — resulting in every event firing twice.
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<string>("menu-event", (event) => {
      runAction(event.payload);
    }).then((fn) => {
      if (cancelled) fn(); // already unmounted — unregister immediately
      else unlisten = fn;
    }).catch(console.error);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // Opt-in launch-time update check (v3.2). Off by default; never runs in
  // offline mode. Silent unless a newer release exists.
  useEffect(() => {
    const { autoUpdateCheck, offlineMode } = useNetworkStore.getState();
    if (!autoUpdateCheck || offlineMode) return;
    const t = setTimeout(() => {
      useUpdaterStore.getState().runCheck({ silent: true });
    }, 5000);
    return () => clearTimeout(t);
  }, []);

  // PDF file association + single instance. PDFs to open arrive in a Rust-side
  // queue: from argv at launch, and from second launches forwarded by the
  // single-instance plugin. Drain it on mount, and again whenever the
  // "open-pdf-external" nudge fires — the pull model means a PDF forwarded
  // before this listener registered is still picked up by the mount drain.
  useEffect(() => {
    let cancelled = false;
    const drainPendingPdfs = async () => {
      try {
        const paths = await invoke<string[]>("take_pending_open_files");
        // Once taken from the Rust queue the paths exist nowhere else, so
        // they are opened even if this effect instance was cleaned up
        // meanwhile (StrictMode's double mount, a remount) — import is
        // idempotent (dedup by path), so a stale opener does no harm.
        for (const path of paths) {
          await importOrOpenPdf(path);
        }
      } catch (e) {
        console.error("Failed to open pending PDF:", e);
      }
    };

    drainPendingPdfs();

    let unlisten: (() => void) | null = null;
    listen("open-pdf-external", () => { drainPendingPdfs(); })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(console.error);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const onSidebarResize = useCallback(
    (delta: number) => {
      const current = useUiStore.getState().sidebarWidth;
      setSidebarWidth(clamp(current + delta, SIDEBAR_MIN, SIDEBAR_MAX));
    },
    [setSidebarWidth]
  );

  const onTrackerResize = useCallback(
    (delta: number) => {
      const current = useUiStore.getState().trackerWidth;
      setTrackerWidth(clamp(current + delta, TRACKER_MIN, TRACKER_MAX));
    },
    [setTrackerWidth]
  );

  return (
    <div className="h-screen flex overflow-hidden bg-bg-primary">
      {sidebarVisible && (
        <>
          <div style={{ width: sidebarWidth }} className="shrink-0 h-full overflow-hidden">
            <Sidebar />
          </div>
          <Splitter
            onResize={onSidebarResize}
            onReset={() => setSidebarWidth(SIDEBAR_DEFAULT)}
            direction="left"
          />
        </>
      )}

      <div className="flex-1 min-w-[200px] h-full overflow-hidden">
        <PdfViewer />
      </div>

      {trackerVisible && (
        <>
          <Splitter
            onResize={onTrackerResize}
            onReset={() => setTrackerWidth(TRACKER_DEFAULT)}
            direction="right"
          />
          <div style={{ width: trackerWidth }} className="shrink-0 h-full overflow-hidden">
            <TrackerPanel />
          </div>
        </>
      )}

      {aboutOpen && <AboutModal onClose={() => setAboutOpen(false)} />}
      {shortcutsOpen && <KeyboardShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      <PreferencesDialog open={preferencesOpen} onClose={() => setPreferencesOpen(false)} />
      <GlobalSearch />
      {exporting && <ExportDialog papers={exporting} onClose={() => useLibraryStore.setState({ exporting: null })} />}
      {graphFullscreen && <KeywordGraphFullscreen onClose={() => useLibraryStore.setState({ graphFullscreen: false })} />}
      <UpdateDialog />
      <MissingPdfsDialog />
      <FileNotice />
    </div>
  );
}
