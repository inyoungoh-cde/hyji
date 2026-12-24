import { useState, useCallback, useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useUiStore } from "../../stores/ui";
import { usePapersStore } from "../../stores/papers";
import { useAnnotationsStore } from "../../stores/annotations";
import { PdfCanvas } from "../pdf/PdfCanvas";
import type { PdfCanvasHandle } from "../pdf/PdfCanvas";
import { Toolbar } from "../pdf/Toolbar";
import { ContextMenu } from "../pdf/ContextMenu";
import { SmartPaste } from "../shared/SmartPaste";
import { ImportDialog } from "../shared/ImportDialog";
import { onMenuEvent, emitMenuEvent } from "../../lib/menuEvents";
import { useKeywordsStore } from "../../stores/keywords";
import { extractPdfMeta } from "../../lib/pdfMeta";
import { closeDb } from "../../lib/db";
import type { PdfContextInfo, PdfDocInfo } from "../pdf/PdfCanvas";
import type { PdfContextMenuState } from "../pdf/ContextMenu";
import { MemoEditor } from "../pdf/MemoEditor";
import { Dashboard } from "../home/Dashboard";
import { MissingPdf } from "../pdf/MissingPdf";
import { useFileStatusStore } from "../../stores/fileStatus";
import { syncFileLocations } from "../../lib/relocate";

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export function PdfViewer() {
  const activePaperId = useUiStore((s) => s.activePaperId);
  const openPaperIds = useUiStore((s) => s.openPaperIds);
  const closePaperTab = useUiStore((s) => s.closePaperTab);
  const focusMode = useUiStore((s) => s.focusMode);
  const pdfDarkMode = useUiStore((s) => s.pdfDarkMode);
  const scrollToAnnotation = useUiStore((s) => s.scrollToAnnotation);
  const setScrollToAnnotation = useUiStore((s) => s.setScrollToAnnotation);
  const papers = usePapersStore((s) => s.papers);
  const updatePaper = usePapersStore((s) => s.updatePaper);
  // updatePaper is also used for tab title rename (F2 / double-click)
  const activePaper = papers.find((p) => p.id === activePaperId);
  const { annotations, fetchAnnotations, createAnnotation, createNoteLink, updateAnnotation, deleteAnnotation } = useAnnotationsStore();
  // Only pass the active paper's annotations to the canvas — the store may
  // briefly hold the previous tab's annotations right after a switch.
  const paperAnnotations = activePaperId
    ? annotations.filter((a) => a.paper_id === activePaperId)
    : [];

  const [scale, setScale] = useState(1);
  const [currentPage, setCurrentPage] = useState(1);
  // Bumped to force a full PdfCanvas remount after the PDF file itself was
  // rewritten in place (e.g. importing external annotations strips them).
  const [pdfReloadNonce, setPdfReloadNonce] = useState(0);
  const [extractModal, setExtractModal] = useState<{ title: string; paperId: string } | null>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const pdfCanvasRef = useRef<PdfCanvasHandle>(null);
  const pageWidthRef = useRef<number | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [goToPage, setGoToPage] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIndex, setSearchIndex] = useState(0);
  const [searchTotal, setSearchTotal] = useState(0);
  const [showSearch, setShowSearch] = useState(false);
  const [smartPasteOpen, setSmartPasteOpen] = useState(false);
  const [smartPasteSeed, setSmartPasteSeed] = useState<string>("");
  const [importOpen, setImportOpen] = useState(false);
  const [droppedFile, setDroppedFile] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<PdfContextMenuState | null>(null);
  const [editingMemo, setEditingMemo] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editingTabTitle, setEditingTabTitle] = useState(false);
  const [tabTitleInput, setTabTitleInput] = useState("");
  const tabTitleInputRef = useRef<HTMLInputElement>(null);
  // "Back to reading position" after clicking an internal PDF reference link
  const [backScrollTop, setBackScrollTop] = useState<number | null>(null);

  const onDocLoaded = useCallback((info: PdfDocInfo) => {
    setTotalPages(info.numPages);
    setCurrentPage(1);
  }, []);

  // Global-search "open at page" requests: fire once the requested paper's
  // document is loaded (page placeholders exist as soon as totalPages is set).
  const goToRequest = useUiStore((s) => s.goToRequest);
  useEffect(() => {
    if (!goToRequest || goToRequest.paperId !== activePaperId || totalPages === 0) return;
    const page = Math.min(Math.max(1, goToRequest.page), totalPages);
    const query = goToRequest.query ?? "";
    const t = setTimeout(() => {
      setGoToPage(page);
      setTimeout(() => setGoToPage(null), 120);
      // Hand the library-search query to the in-PDF search so the match
      // lights up on the page the user just jumped to.
      if (query) {
        setSearchQuery(query);
        setSearchIndex(0);
        setShowSearch(true);
      }
      useUiStore.getState().clearGoToRequest();
    }, 250);
    return () => clearTimeout(t);
  }, [goToRequest, activePaperId, totalPages]);

  // Annotations must load whenever the active paper changes, regardless of
  // TrackerPanel visibility — focus mode and viewer-only layout unmount it,
  // and highlights would otherwise never render (or show the previous paper's).
  useEffect(() => {
    if (activePaperId) fetchAnnotations(activePaperId);
  }, [activePaperId, fetchAnnotations]);

  // Drop persisted tabs whose papers no longer exist (deleted in a previous
  // session, or the DB was restored from an older backup).
  useEffect(() => {
    if (papers.length === 0) return;
    for (const id of openPaperIds) {
      if (!papers.some((p) => p.id === id)) closePaperTab(id);
    }
  }, [papers, openPaperIds, closePaperTab]);

  // Tools → Auto Fit Width on Open (3.3): set when a paper becomes the active
  // tab without a zoom of its own this session; consumed once its first page
  // width arrives, so the paper opens at fit-width instead of 100 %.
  const pendingAutoFitRef = useRef(false);

  const handlePageWidth = useCallback((w: number) => {
    pageWidthRef.current = w;
    if (!pendingAutoFitRef.current) return;
    pendingAutoFitRef.current = false;
    if (!useUiStore.getState().autoFitOnOpen || useUiStore.getState().focusMode) return;
    // The viewer column may still be laying out (first paint after launch);
    // measure on the next frame.
    requestAnimationFrame(() => {
      if (!viewerRef.current || !pageWidthRef.current) return;
      const w2 = viewerRef.current.clientWidth;
      if (w2 <= 0) return;
      setScale(Math.max(0.25, Math.round((w2 / pageWidthRef.current) * 100) / 100));
    });
  }, []);

  const handleFitWidth = useCallback(() => {
    if (!viewerRef.current || !pageWidthRef.current) return;
    const containerWidth = viewerRef.current.clientWidth;
    const newScale = Math.round((containerWidth / pageWidthRef.current) * 100) / 100;
    setScale(Math.max(0.25, newScale));
  }, []);

  const onPageChange = useCallback((page: number) => {
    setCurrentPage(page);
  }, []);

  const handleGoToPage = useCallback((page: number) => {
    setGoToPage(page);
    setTimeout(() => setGoToPage(null), 100);
  }, []);

  const handleSearchChange = useCallback((query: string) => {
    setSearchQuery(query);
    setSearchIndex(0);
  }, []);

  const onSearchResults = useCallback((count: number) => {
    setSearchTotal(count);
  }, []);

  const handleSearchNext = useCallback(() => {
    setSearchIndex((i) => (searchTotal > 0 ? (i + 1) % searchTotal : 0));
  }, [searchTotal]);

  const handleSearchPrev = useCallback(() => {
    setSearchIndex((i) => (searchTotal > 0 ? (i - 1 + searchTotal) % searchTotal : 0));
  }, [searchTotal]);

  const handleContextMenu = useCallback((info: PdfContextInfo) => {
    setContextMenu({ x: info.x, y: info.y, selectedText: info.selectedText, page: info.page, rects: info.rects });
  }, []);

  const handleSendTo = useCallback(
    async (field: "differentiation" | "questions") => {
      if (!contextMenu || !activePaperId || !activePaper) return;
      const color = field === "differentiation" ? "#ff6b35" : "#a78bfa";

      const annotation = await createAnnotation({
        paper_id: activePaperId,
        type: "highlight",
        page: contextMenu.page,
        selected_text: contextMenu.selectedText,
        color,
        rects_json: JSON.stringify(contextMenu.rects || []),
      });

      const singleLine = contextMenu.selectedText.replace(/\n/g, " ").replace(/\s+/g, " ").trim();
      const currentValue = activePaper[field] || "";
      const bullets = currentValue ? currentValue.split("\n") : [];
      const bulletIndex = bullets.length;
      const newValue = currentValue ? currentValue + "\n" + singleLine : singleLine;

      await updatePaper(activePaperId, { [field]: newValue });
      await createNoteLink({
        paper_id: activePaperId,
        annotation_id: annotation.id,
        note_field: field,
        bullet_index: bulletIndex,
      });

      setContextMenu(null);
    },
    [contextMenu, activePaperId, activePaper, createAnnotation, updatePaper, createNoteLink]
  );

  const handleHighlight = useCallback(
    async (color: string, style: "fill" | "underline" | "strikeout" = "fill") => {
      if (!contextMenu || !activePaperId) return;
      await createAnnotation({
        paper_id: activePaperId,
        type: "highlight",
        page: contextMenu.page,
        selected_text: contextMenu.selectedText,
        color,
        style,
        rects_json: JSON.stringify(contextMenu.rects || []),
      });
      setContextMenu(null);
    },
    [contextMenu, activePaperId, createAnnotation]
  );

  const handleAddMemo = useCallback(
    async () => {
      if (!contextMenu || !activePaperId) return;
      const ann = await createAnnotation({
        paper_id: activePaperId,
        type: "memo",
        page: contextMenu.page,
        selected_text: contextMenu.selectedText,
        color: "#ffd166",
        rects_json: JSON.stringify(contextMenu.rects || []),
      });
      setContextMenu(null);
      // Position editor near the context menu click point
      setEditingMemo({ id: ann.id, x: contextMenu.x + 8, y: contextMenu.y });
    },
    [contextMenu, activePaperId, createAnnotation]
  );

  // Reset after flash animation completes
  useEffect(() => {
    if (scrollToAnnotation !== null) {
      const t = setTimeout(() => setScrollToAnnotation(null), 2000);
      return () => clearTimeout(t);
    }
  }, [scrollToAnnotation, setScrollToAnnotation]);

  // Focus Mode toggle (reads latest scale via ref to avoid stale closure)
  const scaleRef = useRef(scale);
  useEffect(() => { scaleRef.current = scale; }, [scale]);

  // Per-tab zoom memory: save the outgoing tab's scale, restore the incoming
  // one's (scroll position is remembered per file inside PdfCanvas).
  const tabScaleMemory = useRef(new Map<string, number>());
  const prevTabRef = useRef<string | null>(null);
  useEffect(() => {
    const prev = prevTabRef.current;
    if (prev && prev !== activePaperId) {
      tabScaleMemory.current.set(prev, scaleRef.current);
    }
    prevTabRef.current = activePaperId;
    if (activePaperId) {
      const saved = tabScaleMemory.current.get(activePaperId);
      if (saved !== undefined) setScale(saved);
      // No zoom chosen for this tab yet → fit it once its page width is known
      // (Auto Fit Width on Open), or start at 1:1 when that option is off —
      // never inherit the previous tab's zoom, which made the opening size
      // depend on whatever was viewed last.
      pendingAutoFitRef.current = saved === undefined;
      if (saved === undefined && !useUiStore.getState().autoFitOnOpen && !useUiStore.getState().focusMode) {
        setScale(1);
      }
    }
    // A rename in progress belongs to the previous tab — abandon it.
    setEditingTabTitle(false);
    // Search state belongs to the previous document — a stale match count
    // over a fresh text layer would mislead.
    setSearchQuery("");
    setSearchIndex(0);
    setSearchTotal(0);
    setShowSearch(false);
  }, [activePaperId]);
  const toggleFocusMode = useCallback(() => {
    const ui = useUiStore.getState();
    if (!ui.activePaperId) return; // dashboard
    if (ui.focusMode) {
      const snap = ui.exitFocusMode();
      if (snap) setScale(snap.zoomLevel);
    } else {
      ui.enterFocusMode({
        sidebarOpen: ui.sidebarVisible,
        trackerOpen: ui.trackerVisible,
        zoomLevel: scaleRef.current,
      });
      setTimeout(() => {
        if (viewerRef.current && pageWidthRef.current) {
          const w = viewerRef.current.clientWidth;
          setScale(Math.max(0.25, Math.round((w / pageWidthRef.current) * 100) / 100));
        }
      }, 0);
    }
  }, []);

  // Focus Mode's contract is "page fits the viewport". Recompute the pdf.js
  // render scale whenever the viewer resizes (window resize, monitor move,
  // DPI change) so pages re-render at the exact fit-width value instead of
  // the old canvas being CSS-stretched into blur. The observer also fires
  // once on observe, which handles the layout settling after panels hide.
  useEffect(() => {
    if (!focusMode) return;
    const el = viewerRef.current;
    if (!el) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (viewerRef.current && pageWidthRef.current) {
          const w = viewerRef.current.clientWidth;
          setScale(Math.max(0.25, Math.round((w / pageWidthRef.current) * 100) / 100));
        }
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [focusMode]);

  // Print: one high-resolution page image per page (PDFium: PNG temp files
  // + CSS annotation overlays; pdf.js: data URLs with highlights burned in)
  // handed to the system print dialog via a hidden iframe. Images must have
  // finished loading before print() — the PDFium ones come from disk.
  const printingRef = useRef(false);
  const handlePrint = useCallback(async () => {
    if (printingRef.current) return;
    printingRef.current = true;
    let job: Awaited<ReturnType<PdfCanvasHandle["getPrintPages"]>> | undefined;
    try {
      job = await pdfCanvasRef.current?.getPrintPages();
      if (!job || job.pages.length === 0) return;
      const iframe = document.createElement("iframe");
      iframe.style.cssText = "position:fixed;width:0;height:0;border:none;left:-9999px;";
      document.body.appendChild(iframe);
      const iDoc = iframe.contentDocument!;
      iDoc.open();
      iDoc.write(`<!DOCTYPE html><html><head><style>@page{margin:0;size:auto}body{margin:0}.page{position:relative;page-break-after:always;break-after:page}.page img{width:100%;display:block}.hl{position:absolute;-webkit-print-color-adjust:exact;print-color-adjust:exact}</style></head><body>${job.pages.join("")}</body></html>`);
      iDoc.close();
      await Promise.all(
        Array.from(iDoc.images).map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res(); })
        )
      );
      const cleanup = job.cleanup;
      job = undefined;
      setTimeout(() => {
        iframe.contentWindow?.print();
        // print() returns when the dialog closes (WebView2), but give the
        // spooler a moment before the images disappear from disk.
        setTimeout(() => { iframe.remove(); void cleanup(); }, 3000);
      }, 100);
    } catch (e) {
      const { message } = await import("@tauri-apps/plugin-dialog");
      await message(`Print failed: ${String(e)}`, { title: "Print", kind: "error" });
    } finally {
      await job?.cleanup();
      printingRef.current = false;
    }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "p") {
        e.preventDefault();
        handlePrint();
      }
      if (e.ctrlKey && e.key === "w") {
        e.preventDefault();
        const { activePaperId: id, closePaperTab: close } = useUiStore.getState();
        if (id) close(id);
      }
      if (e.ctrlKey && e.key === "d") {
        e.preventDefault();
        useUiStore.getState().togglePdfDarkMode();
      }
      if (e.ctrlKey && e.key === "l") {
        e.preventDefault();
        toggleFocusMode();
      }
      if (e.key === "Escape" && useUiStore.getState().focusMode) {
        e.preventDefault();
        toggleFocusMode();
      }
      if (e.ctrlKey && e.key === "f") {
        e.preventDefault();
        // Unified overlay, scoped to the open document
        useUiStore.getState().openSearchOverlay("document");
      }
      if (e.ctrlKey && e.key === "n") {
        e.preventDefault();
        setSmartPasteOpen(true);
      }
      if (e.ctrlKey && e.key === "o") {
        e.preventDefault();
        setImportOpen(true);
      }
      if (e.ctrlKey && e.key === "h") {
        e.preventDefault();
        useUiStore.getState().setActivePaper(null);
      }
      if (e.ctrlKey && e.key === "g") {
        e.preventDefault();
        emitMenuEvent("keyword-graph");
      }
      if (e.ctrlKey && e.key === "b") {
        e.preventDefault();
        useUiStore.getState().toggleSidebar();
      }
      if (e.ctrlKey && e.key === "j") {
        e.preventDefault();
        useUiStore.getState().toggleTracker();
      }
      if (e.ctrlKey && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setScale((s) => ZOOM_STEPS.find((z) => z > s) ?? s);
      }
      if (e.ctrlKey && e.key === "-") {
        e.preventDefault();
        setScale((s) => [...ZOOM_STEPS].reverse().find((z) => z < s) ?? s);
      }
      if (e.ctrlKey && e.key === "0") {
        e.preventDefault();
        if (viewerRef.current && pageWidthRef.current) {
          const w = viewerRef.current.clientWidth;
          setScale(Math.max(0.25, Math.round((w / pageWidthRef.current) * 100) / 100));
        } else {
          setScale(1);
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  // Ctrl+Wheel zoom
  useEffect(() => {
    const handler = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setScale((current) => {
        if (e.deltaY < 0) {
          return ZOOM_STEPS.find((s) => s > current) ?? current;
        } else {
          return [...ZOOM_STEPS].reverse().find((s) => s < current) ?? current;
        }
      });
    };
    document.addEventListener("wheel", handler, { passive: false });
    return () => document.removeEventListener("wheel", handler);
  }, []);

  // Menu bar events
  useEffect(() => {
    const unsubs = [
      // "shortcuts" (Ctrl+/) is handled app-wide in App.tsx
      onMenuEvent("smart-paste", () => setSmartPasteOpen(true)),
      onMenuEvent("import-pdf", () => setImportOpen(true)),
      onMenuEvent("find-pdf", () => useUiStore.getState().openSearchOverlay("document")),
      onMenuEvent("print-pdf", handlePrint),
      onMenuEvent("pdf-dark-mode", () => useUiStore.getState().togglePdfDarkMode()),
      onMenuEvent("focus-mode", toggleFocusMode),
      onMenuEvent("regen-keywords", async () => {
        const id = useUiStore.getState().activePaperId;
        if (!id) return;
        const paper = usePapersStore.getState().papers.find((p) => p.id === id);
        if (paper) await useKeywordsStore.getState().regenForPaper(paper);
      }),
      onMenuEvent("zoom-in", () => setScale((s) => ZOOM_STEPS.find((z) => z > s) ?? s)),
      onMenuEvent("zoom-out", () => setScale((s) => [...ZOOM_STEPS].reverse().find((z) => z < s) ?? s)),
      onMenuEvent("fit-width", () => {
        if (viewerRef.current && pageWidthRef.current) {
          const w = viewerRef.current.clientWidth;
          setScale(Math.max(0.25, Math.round((w / pageWidthRef.current) * 100) / 100));
        }
      }),
      onMenuEvent("dashboard", () => {
        useUiStore.getState().setActivePaper(null);
      }),
      onMenuEvent("delete-paper", async () => {
        const id = useUiStore.getState().activePaperId;
        if (!id) return;
        const { papers, deletePaper } = usePapersStore.getState();
        const paper = papers.find((p) => p.id === id);
        const { ask } = await import("@tauri-apps/plugin-dialog");
        const confirmed = await ask(
          `Delete "${paper?.title ?? "this paper"}"?\nThis cannot be undone.`,
          { title: "Delete Paper", kind: "warning" }
        );
        if (confirmed) {
          useUiStore.getState().closePaperTab(id);
          deletePaper(id);
        }
      }),

      onMenuEvent("rebuild-search-index", async () => {
        const { message, ask } = await import("@tauri-apps/plugin-dialog");
        const papers = usePapersStore.getState().papers;
        const withPdf = papers.filter((p) => p.pdf_path).length;
        const confirmed = await ask(
          `Re-extract and re-index the text of ${withPdf} PDF(s) for full-text search?\nThis runs in the background and may take a while for large libraries.`,
          { title: "Rebuild Search Index", kind: "info" }
        );
        if (!confirmed) return;
        const { rebuildLibraryIndex } = await import("../../lib/ftsSearch");
        rebuildLibraryIndex(papers)
          .then(() => message("Search index rebuilt.", { title: "Rebuild Search Index", kind: "info" }))
          .catch(async (e) => {
            const { message: msg } = await import("@tauri-apps/plugin-dialog");
            await msg(`Rebuild failed: ${String(e)}`, { title: "Rebuild Search Index", kind: "error" });
          });
      }),

      onMenuEvent("import-annotations", async () => {
        const { message, ask } = await import("@tauri-apps/plugin-dialog");
        const id = useUiStore.getState().activePaperId;
        const paper = usePapersStore.getState().papers.find((p) => p.id === id);
        if (!id || !paper?.pdf_path) {
          await message("Open a paper with a PDF first.", { title: "Import Annotations", kind: "info" });
          return;
        }
        try {
          const { scanExternalAnnotations, removeAnnotationsFromPdf } = await import("../../lib/pdfAnnotImport");
          // pdf-lib reads the file directly (3.2) — no viewer document needed.
          const { readFile, writeFile } = await import("@tauri-apps/plugin-fs");
          const bytes = await readFile(paper.pdf_path);
          const found = await scanExternalAnnotations(bytes);
          if (found.length === 0) {
            await message("No annotations from other PDF viewers were found in this file.", { title: "Import Annotations", kind: "info" });
            return;
          }
          const confirmed = await ask(
            `Found ${found.length} annotation(s) made in other PDF viewers (highlights, underlines, notes).\n\nImport them into HYJI? They become editable here, and the originals are removed from the PDF file — "Save annotations to PDF" writes everything back.`,
            { title: "Import Annotations", kind: "info" }
          );
          if (!confirmed) return;

          // Compute the cleaned file first, then persist to DB, then rewrite
          // the file — a write failure leaves annotations safe in the DB.
          const cleaned = await removeAnnotationsFromPdf(bytes, found);

          const { createAnnotation } = useAnnotationsStore.getState();
          for (const a of found) {
            await createAnnotation({
              paper_id: id,
              type: a.type,
              page: a.page,
              selected_text: "",
              color: a.color,
              rects_json: JSON.stringify(a.rects),
              memo_text: a.contents,
              style: a.style,
            });
          }

          try {
            // Release PDFium's handle on the file before rewriting it in
            // place; the reload nonce below remounts the viewer, which
            // reopens the cleaned file.
            const { pdfiumClosePath } = await import("../../lib/pdfium");
            await pdfiumClosePath(paper.pdf_path);
            await writeFile(paper.pdf_path, cleaned);
            setPdfReloadNonce((n) => n + 1);
            await message(`Imported ${found.length} annotation(s) into HYJI.`, { title: "Import Annotations", kind: "info" });
          } catch (writeErr) {
            await message(
              `Imported ${found.length} annotation(s), but the PDF file could not be updated (${String(writeErr)}).\nThe originals remain in the file, so they may appear doubled.`,
              { title: "Import Annotations", kind: "warning" }
            );
          }
        } catch (e) {
          await message(`Import failed: ${String(e)}`, { title: "Import Annotations", kind: "error" });
        }
      }),

      onMenuEvent("extract-meta", async () => {
        const id = useUiStore.getState().activePaperId;
        const { message } = await import("@tauri-apps/plugin-dialog");
        if (!id) {
          await message("Open a paper first to extract its PDF metadata.", { title: "Extract PDF Metadata", kind: "info" });
          return;
        }
        const paper = usePapersStore.getState().papers.find((p) => p.id === id);
        if (!paper?.pdf_path) {
          await message("This paper has no PDF attached.", { title: "Extract PDF Metadata", kind: "info" });
          return;
        }
        const result = await extractPdfMeta(paper.pdf_path);
        if (!result.title) {
          await message("Could not extract a title from this PDF.", { title: "Extract PDF Metadata", kind: "info" });
          return;
        }
        setExtractModal({ title: result.title, paperId: id });
      }),

      onMenuEvent("db-backup", async () => {
        const { save } = await import("@tauri-apps/plugin-dialog");
        const { copyFile } = await import("@tauri-apps/plugin-fs");
        const { appDataDir, join } = await import("@tauri-apps/api/path");
        const { message } = await import("@tauri-apps/plugin-dialog");

        const destPath = await save({
          defaultPath: "hyji-backup.db",
          filters: [{ name: "SQLite Database", extensions: ["db"] }],
        });
        if (!destPath) return;

        try {
          const dataDir = await appDataDir();
          const srcPath = await join(dataDir, "hyji.db");
          await copyFile(srcPath, destPath);
          await message("Database backed up successfully.", { title: "Backup Complete", kind: "info" });
        } catch (e) {
          await message(`Backup failed: ${String(e)}`, { title: "Backup Error", kind: "error" });
        }
      }),

      onMenuEvent("clear-all-data", async () => {
        const { ask, message } = await import("@tauri-apps/plugin-dialog");
        const confirmed = await ask(
          "This will permanently delete ALL papers, folders, highlights, notes, and keywords.\n\nThe app will restart with a completely blank state.\n\nThis cannot be undone.\n\nContinue?",
          { title: "Reset to Blank", kind: "warning" }
        );
        if (!confirmed) return;
        try {
          const db = await (await import("../../lib/db")).getDb();
          await db.execute("DELETE FROM note_links");
          await db.execute("DELETE FROM keywords");
          await db.execute("DELETE FROM annotations");
          await db.execute("DELETE FROM papers");
          await db.execute("DELETE FROM projects");
          await db.execute("DELETE FROM file_identity");
          // Open tabs reference deleted papers — clear them before reload
          try { localStorage.removeItem("hyji:open-tabs"); } catch { /* ignore */ }
          await message("All data cleared. HYJI will now restart.", { title: "Reset complete", kind: "info" });
          window.location.reload();
        } catch (e) {
          const { message: msg } = await import("@tauri-apps/plugin-dialog");
          await msg(`Clear failed: ${String(e)}`, { title: "Error", kind: "error" });
        }
      }),

      onMenuEvent("db-restore", async () => {
        const { open, ask, message } = await import("@tauri-apps/plugin-dialog");
        const { copyFile } = await import("@tauri-apps/plugin-fs");
        const { appDataDir, join } = await import("@tauri-apps/api/path");

        const srcPath = await open({
          title: "Select backup file",
          filters: [{ name: "SQLite Database", extensions: ["db"] }],
          multiple: false,
          directory: false,
        });
        if (!srcPath || Array.isArray(srcPath)) return;

        const confirmed = await ask(
          "This will replace all current data (papers, notes, highlights) with the backup.\n\nThe app will reload automatically.\n\n⚠ Note: PDF files are stored separately and are not included in the backup. If PDF files have moved since the backup was made, use Tools → Find Missing PDFs after the restore.\n\nContinue?",
          { title: "Restore from Backup", kind: "warning" }
        );
        if (!confirmed) return;

        try {
          const dataDir = await appDataDir();
          const destPath = await join(dataDir, "hyji.db");
          await closeDb();
          await copyFile(srcPath, destPath);
          window.location.reload();
        } catch (e) {
          await message(`Restore failed: ${String(e)}`, { title: "Restore Error", kind: "error" });
        }
      }),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, []);

  // Tauri native file drop
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    try {
      const win = getCurrentWindow();
      win.onDragDropEvent(async (event) => {
        if (event.payload.type !== "drop") return;
        const paths = event.payload.paths;

        const pdfPath = paths.find((p) => p.toLowerCase().endsWith(".pdf"));
        if (pdfPath) {
          setDroppedFile(pdfPath);
          setImportOpen(true);
          return;
        }

        const risPath = paths.find((p) => p.toLowerCase().endsWith(".ris"));
        if (risPath) {
          try {
            const { readTextFile } = await import("@tauri-apps/plugin-fs");
            const text = await readTextFile(risPath);
            setSmartPasteSeed(text);
            setSmartPasteOpen(true);
          } catch (e) {
            console.error("Read RIS failed:", e);
          }
        }
      }).then((fn) => { unlisten = fn; })
        .catch(console.error);
    } catch (e) {
      console.error("Drag drop setup failed:", e);
    }
    return () => { unlisten?.(); };
  }, []);

  const hasPdf = !!activePaper?.pdf_path;
  const problem = useFileStatusStore((s) => (activePaperId ? s.problems[activePaperId] : undefined));
  // The file may have been renamed or moved since the last check.
  useEffect(() => {
    if (activePaperId && hasPdf) syncFileLocations([activePaperId]).catch(console.error);
  }, [activePaperId, hasPdf]);
  const setActivePaper = useUiStore.getState().setActivePaper;
  // Tabs in order; papers may still be loading at startup, so unresolved ids
  // are simply not rendered yet (they appear once fetchPapers completes).
  const openPapers = openPaperIds
    .map((id) => papers.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => !!p);

  return (
    <div ref={viewerRef} className="h-full flex flex-col bg-bg-primary">
      {/* Tab strip — browser-like: one tab per open paper, + to import */}
      {openPapers.length > 0 && !focusMode && (
        <div className="flex items-end border-b border-border bg-bg-secondary shrink-0 pl-1 pr-1 pt-1 gap-0.5 overflow-x-auto hyji-tab-scroll">
          {openPapers.map((p) => {
            const isActive = p.id === activePaperId;
            return (
              <div
                key={p.id}
                onClick={() => { if (!isActive) setActivePaper(p.id); }}
                onAuxClick={(e) => {
                  // Middle-click closes the tab, like a browser
                  if (e.button === 1) { e.preventDefault(); closePaperTab(p.id); }
                }}
                className={`group flex items-center gap-1.5 px-2.5 py-1.5 rounded-t-[6px] min-w-[90px] max-w-[200px] cursor-pointer select-none transition-colors ${
                  isActive
                    ? "bg-bg-primary text-text-primary border-x border-t border-border -mb-px"
                    : "text-text-tertiary hover:bg-bg-tertiary/60 hover:text-text-secondary"
                }`}
                title={p.title}
              >
                <span className="text-small flex-shrink-0">📄</span>
                {isActive && editingTabTitle ? (
                  <input
                    ref={tabTitleInputRef}
                    value={tabTitleInput}
                    onChange={(e) => setTabTitleInput(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={async () => {
                      if (tabTitleInput.trim()) {
                        await updatePaper(p.id, { title: tabTitleInput.trim() });
                      }
                      setEditingTabTitle(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") setEditingTabTitle(false);
                    }}
                    className="flex-1 min-w-0 bg-transparent text-body text-text-primary outline-none border-b border-accent selectable"
                    autoFocus
                  />
                ) : (
                  <span
                    className="truncate text-body flex-1 min-w-0"
                    onDoubleClick={() => {
                      if (!isActive) return;
                      setTabTitleInput(p.title);
                      setEditingTabTitle(true);
                      setTimeout(() => tabTitleInputRef.current?.select(), 0);
                    }}
                  >
                    {p.title}
                  </span>
                )}
                <button
                  onClick={(e) => { e.stopPropagation(); closePaperTab(p.id); }}
                  className={`text-small flex-shrink-0 rounded px-0.5 transition-opacity hover:text-text-primary hover:bg-bg-tertiary ${
                    isActive ? "opacity-70" : "opacity-0 group-hover:opacity-70"
                  }`}
                  title="Close tab (Ctrl+W)"
                >
                  ✕
                </button>
              </div>
            );
          })}
          <button
            onClick={() => setImportOpen(true)}
            className="text-body text-text-tertiary hover:text-accent transition-colors px-2 py-1 mb-0.5 rounded hover:bg-bg-tertiary flex-shrink-0"
            title="Import PDF (Ctrl+O)"
          >
            ＋
          </button>
        </div>
      )}

      {!activePaper && (
        <Dashboard
          onImportPdf={() => setImportOpen(true)}
          onSmartPaste={() => setSmartPasteOpen(true)}
        />
      )}

      {activePaper && hasPdf && !problem && (
        <Toolbar
          currentPage={currentPage}
          totalPages={totalPages}
          scale={scale}
          onScaleChange={setScale}
          onFitWidth={handleFitWidth}
          onGoToPage={handleGoToPage}
          searchQuery={searchQuery}
          searchIndex={searchIndex}
          searchTotal={searchTotal}
          onSearchChange={handleSearchChange}
          onSearchNext={handleSearchNext}
          onSearchPrev={handleSearchPrev}
          showSearch={showSearch}
          onToggleSearch={() => setShowSearch((s) => !s)}
          onOpenSearch={() => useUiStore.getState().openSearchOverlay("document")}
          level={activePaper.level}
          revisit={!!activePaper.revisit}
          focusMode={focusMode}
          onToggleFocus={toggleFocusMode}
          darkMode={pdfDarkMode}
          onToggleDark={() => useUiStore.getState().togglePdfDarkMode()}
          onPrint={handlePrint}
          onSave={async () => {
            if (!activePaper?.pdf_path || paperAnnotations.length === 0) return;
            try {
              const { readFile, writeFile } = await import("@tauri-apps/plugin-fs");
              const { save } = await import("@tauri-apps/plugin-dialog");
              const { exportAnnotationsToPdf } = await import("../../lib/pdfAnnotExport");

              // Standard /Highlight annotations — visible and editable in
              // Adobe Acrobat and other PDF viewers (memo text → /Contents).
              const bytes = await readFile(activePaper.pdf_path);
              const outBytes = await exportAnnotationsToPdf(bytes, paperAnnotations);
              const savePath = await save({
                defaultPath: activePaper.pdf_path.replace(/\.pdf$/i, "_annotated.pdf"),
                filters: [{ name: "PDF", extensions: ["pdf"] }],
              });
              if (savePath) {
                await writeFile(savePath, outBytes);
              }
            } catch (e) {
              const { message } = await import("@tauri-apps/plugin-dialog");
              await message(String(e), { title: "Save failed", kind: "error" });
            }
          }}
        />
      )}

      {activePaper && hasPdf && problem && <MissingPdf paper={activePaper} problem={problem} />}
      {activePaper && hasPdf && !problem && (
        <PdfCanvas
          key={`${activePaper.id}:${pdfReloadNonce}`}
          ref={pdfCanvasRef}
          filePath={activePaper.pdf_path}
          scale={scale}
          onDocLoaded={onDocLoaded}
          onPageChange={onPageChange}
          searchQuery={searchQuery}
          searchIndex={searchIndex}
          onSearchResults={onSearchResults}
          goToPage={goToPage}
          scrollToAnnotation={scrollToAnnotation}
          onContextMenu={handleContextMenu}
          onPageWidth={handlePageWidth}
          annotations={paperAnnotations}
          onMemoOpen={(id, sx, sy) => setEditingMemo({ id, x: sx, y: sy })}
          onAnnotationDelete={(id) => { if (activePaperId) deleteAnnotation(id, activePaperId); }}
          onInternalNavigate={(fromY) => setBackScrollTop(fromY)}
        />
      )}
      {activePaper && !hasPdf && (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <div className="text-[3.692rem] mb-4 opacity-20">📄</div>
            <div className="text-body text-text-secondary">
              No PDF attached to this paper
            </div>
            <button
              onClick={() => setImportOpen(true)}
              className="mt-3 px-4 py-1.5 rounded bg-accent text-bg-primary text-body font-medium hover:bg-accent/90 transition-colors"
            >
              Import PDF
            </button>
          </div>
        </div>
      )}

      <SmartPaste open={smartPasteOpen} onClose={() => { setSmartPasteOpen(false); setSmartPasteSeed(""); }} initialText={smartPasteSeed} />
      <ImportDialog
        open={importOpen}
        onClose={() => { setImportOpen(false); setDroppedFile(null); }}
        droppedFilePath={droppedFile}
      />
      {extractModal && (
        <ExtractMetaModal
          initialTitle={extractModal.title}
          onApply={async (title) => {
            await usePapersStore.getState().updatePaper(extractModal.paperId, { title });
            setExtractModal(null);
          }}
          onClose={() => setExtractModal(null)}
        />
      )}
      {contextMenu && (
        <ContextMenu
          state={contextMenu}
          onClose={() => setContextMenu(null)}
          onHighlight={handleHighlight}
          onAddMemo={handleAddMemo}
          onSendTo={handleSendTo}
          onCopy={() => {
            navigator.clipboard.writeText(contextMenu.selectedText);
            setContextMenu(null);
          }}
        />
      )}

      {/* Floating "Back to reading position" button — appears after clicking an internal link */}
      {backScrollTop !== null && (
        <div
          className="fixed z-[300] flex items-center gap-2 px-3 py-2 rounded-full shadow-xl cursor-pointer select-none"
          style={{
            bottom: "28px",
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(30, 36, 48, 0.92)",
            border: "1px solid rgba(88,166,255,0.5)",
            backdropFilter: "blur(6px)",
            animation: "fadeInUp 0.2s ease-out",
          }}
          onClick={() => {
            pdfCanvasRef.current?.scrollToY(backScrollTop);
            setBackScrollTop(null);
          }}
          title="Return to where you were reading"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-accent flex-shrink-0">
            <path d="M9 2L4 7l5 5" stroke="#58a6ff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <span className="text-small font-medium text-accent whitespace-nowrap">Back to reading</span>
          <button
            onClick={(e) => { e.stopPropagation(); setBackScrollTop(null); }}
            className="ml-1 text-text-tertiary hover:text-text-primary transition-colors leading-none text-body"
            title="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      {editingMemo && (() => {
        const memoAnn = paperAnnotations.find((a) => a.id === editingMemo.id);
        if (!memoAnn) return null;
        return (
          <MemoEditor
            annotation={memoAnn}
            initialX={Math.min(editingMemo.x, window.innerWidth - 260)}
            initialY={Math.min(editingMemo.y, window.innerHeight - 200)}
            onSave={(text) => {
              if (activePaperId) updateAnnotation(memoAnn.id, activePaperId, { memo_text: text });
            }}
            onDelete={() => {
              if (activePaperId) deleteAnnotation(memoAnn.id, activePaperId);
              setEditingMemo(null);
            }}
            onClose={() => setEditingMemo(null)}
          />
        );
      })()}
    </div>
  );
}

function ExtractMetaModal({
  initialTitle,
  onApply,
  onClose,
}: {
  initialTitle: string;
  onApply: (title: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (title.trim()) onApply(title.trim()); }
    if (e.key === "Escape") onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      <div
        className="bg-bg-secondary border border-border rounded-[12px] p-5 w-[500px] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-body font-semibold text-text-primary mb-1">Extract PDF Metadata</h3>
        <p className="text-small text-text-tertiary mb-3">
          Edit the extracted title if needed, then click Apply.
        </p>
        <textarea
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
          className="w-full bg-bg-tertiary border border-border rounded-[6px] px-3 py-2 text-body text-text-primary outline-none focus:border-accent/40 resize-none selectable"
        />
        <p className="text-caption text-text-tertiary mt-1 mb-4">Ctrl+Enter to apply</p>
        <div className="flex gap-2 justify-end">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded text-small text-text-secondary hover:text-text-primary transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => { if (title.trim()) onApply(title.trim()); }}
            disabled={!title.trim()}
            className="px-4 py-1.5 rounded bg-accent text-bg-primary text-small font-semibold hover:bg-accent/90 disabled:opacity-40 transition-colors"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
