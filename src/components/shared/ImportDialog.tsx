import { useState, useEffect, useRef } from "react";
import { Modal } from "./Modal";
import { usePapersStore } from "../../stores/papers";
import { useProjectsStore } from "../../stores/projects";
import { resolveImportTarget, projectsInTreeOrder } from "../../lib/importTarget";
import { useUiStore } from "../../stores/ui";
import { extractPdfMeta } from "../../lib/pdfMeta";
import { copyIntoProject, reclaimPaper, samePath } from "../../lib/relocate";

interface ImportDialogProps {
  open: boolean;
  onClose: () => void;
  droppedFilePath: string | null;
  /** Dropped PDFs still waiting after this one. */
  remaining?: number;
}

export function ImportDialog({ open, onClose, droppedFilePath, remaining = 0 }: ImportDialogProps) {
  const [filePath, setFilePath] = useState("");
  const [storageMode, setStorageMode] = useState<"copy" | "link">("link");
  const [title, setTitle] = useState("");
  const [extracting, setExtracting] = useState(false);
  const createPaper = usePapersStore((s) => s.createPaper);
  const updatePaper = usePapersStore((s) => s.updatePaper);
  const activePaperId = useUiStore((s) => s.activePaperId);
  const setActivePaper = useUiStore((s) => s.setActivePaper);
  const selectedProjectId = useUiStore((s) => s.selectedProjectId);
  const papers = usePapersStore((s) => s.papers);
  const activePaper = papers.find((p) => p.id === activePaperId);
  const { projects } = useProjectsStore();

  // Target: the folder selected in the sidebar, else Preferences → Import
  // destination, else Unassigned (resolveImportTarget).
  const importPref = useUiStore((s) => s.importTargetProjectId);
  const [targetProjectId, setTargetProjectId] = useState<string | null>(() => resolveImportTarget(selectedProjectId));

  useEffect(() => {
    setTargetProjectId(resolveImportTarget(selectedProjectId));
  }, [selectedProjectId, importPref, open]);

  const targetProject = projects.find((p) => p.id === targetProjectId) ?? null;

  const extractingFor = useRef("");
  const applyFilePath = async (path: string) => {
    extractingFor.current = path;
    setFilePath(path);
    const filename = path.split(/[/\\]/).pop() ?? "";
    const fallback = filename.replace(/\.pdf$/i, "");
    setTitle(fallback);
    setExtracting(true);
    try {
      const { title: extracted } = await extractPdfMeta(path);
      // Another file may have been chosen while this one was read.
      if (extracted && extractingFor.current === path) setTitle(extracted);
    } catch {
      /* the file name stays as the title */
    } finally {
      if (extractingFor.current === path) setExtracting(false);
    }
  };

  useEffect(() => {
    if (droppedFilePath) applyFilePath(droppedFilePath);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [droppedFilePath]);

  const handleBrowse = async () => {
    try {
      const { open: openDialog } = await import("@tauri-apps/plugin-dialog");
      const selected = await openDialog({
        multiple: false,
        filters: [{ name: "PDF Files", extensions: ["pdf"] }],
      });
      if (selected) {
        await applyFilePath(selected as string);
      }
    } catch (err) {
      console.error("Dialog error:", err);
    }
  };

  /** Copies when asked to; a failed copy is linked, and said to be. */
  const store = async (): Promise<{ path: string; storage: "copy" | "link" }> => {
    if (storageMode === "copy") {
      try {
        return { path: await copyIntoProject(filePath, targetProject?.folder_path), storage: "copy" };
      } catch (err) {
        const { message } = await import("@tauri-apps/plugin-dialog");
        await message(`The PDF could not be copied (${String(err)}).\nIt is linked from its current location instead.`, { title: "Import PDF", kind: "warning" });
      }
    }
    return { path: filePath, storage: "link" };
  };

  const findByPdfPath = (path: string) =>
    usePapersStore.getState().papers.find((p) => p.pdf_path && samePath(p.pdf_path, path));

  const handleAttachToCurrent = async () => {
    if (!activePaper || !filePath) return;
    const { ask, message } = await import("@tauri-apps/plugin-dialog");
    const owner = findByPdfPath(filePath);
    if (owner && owner.id !== activePaper.id) {
      await message(`This PDF already belongs to "${owner.title}".`, { title: "Import PDF", kind: "info" });
      return;
    }
    if (activePaper.pdf_path && !samePath(activePaper.pdf_path, filePath)) {
      const ok = await ask(
        `"${activePaper.title}" already has a PDF. Replace it with this one?\n\nHighlights and memos stay at their old positions, which only fit the same document.`,
        { title: "Import PDF", kind: "warning" }
      );
      if (!ok) return;
    }
    const { path, storage } = await store();
    await updatePaper(activePaper.id, { pdf_path: path, pdf_storage: storage });
    setActivePaper(activePaper.id);
    handleClose();
  };

  const handleCreateNew = async () => {
    if (!filePath) return;

    // Already in the library? Activate the existing paper instead of creating
    // a duplicate row — notes/highlights would otherwise split across two records.
    const existing = findByPdfPath(filePath) ?? (await reclaimPaper(filePath));
    if (existing) {
      setActivePaper(existing.id);
      handleClose();
      return;
    }

    // Resolve final path first (copy if needed) so the paper record is created
    // with pdf_path already set. This ensures autoExtractForPapers sees the path
    // immediately and extracts from the PDF rather than falling back to the title.
    const { path: finalPath, storage } = await store();

    // The copy destination may also already be tracked (re-importing a file
    // that was previously copied into the project folder).
    const existingCopy = finalPath !== filePath ? findByPdfPath(finalPath) : undefined;
    if (existingCopy) {
      setActivePaper(existingCopy.id);
      handleClose();
      return;
    }

    const paper = await createPaper(title || "Untitled Paper", targetProjectId, finalPath, storage);
    setActivePaper(paper.id);
    handleClose();
  };

  const handleClose = () => {
    setFilePath("");
    setTitle("");
    setStorageMode("link");
    onClose();
  };

  const forNewPaper = <span className="normal-case font-normal tracking-normal"> — for a new paper</span>;

  return (
    <Modal open={open} onClose={handleClose} title={remaining > 0 ? `Import PDF (${remaining} more after this)` : "Import PDF"}>
      <div className="flex flex-col gap-3">
        {/* PDF file path */}
        <div>
          <label className="block text-caption font-bold uppercase tracking-wider text-text-tertiary mb-1">
            PDF File
          </label>
          <div className="flex gap-2">
            <input
              value={filePath}
              onChange={(e) => setFilePath(e.target.value)}
              placeholder="Path to PDF file..."
              className="flex-1 bg-bg-tertiary text-body text-text-primary rounded px-2 py-1.5 outline-none border border-transparent focus:border-accent/40 transition-colors selectable font-mono text-small"
            />
            <button
              onClick={handleBrowse}
              className="px-3 py-1.5 rounded bg-bg-tertiary text-body text-text-secondary hover:text-text-primary border border-border hover:border-accent/40 transition-colors"
            >
              Browse
            </button>
          </div>
        </div>

        {/* Title */}
          <div>
            <label className="block text-caption font-bold uppercase tracking-wider text-text-tertiary mb-1">
              Title{activePaper && forNewPaper}
              {extracting && (
                <span className="ml-2 text-accent normal-case font-normal tracking-normal">extracting…</span>
              )}
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Auto-detected from PDF…"
              className="w-full bg-bg-tertiary text-body text-text-primary rounded px-2 py-1.5 outline-none border border-transparent focus:border-accent/40 transition-colors selectable"
            />
          </div>

        {/* Storage mode */}
        <div>
          <label className="block text-caption font-bold uppercase tracking-wider text-text-tertiary mb-2">
            Storage
          </label>
          <div className="flex gap-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="storage"
                checked={storageMode === "link"}
                onChange={() => setStorageMode("link")}
                className="accent-[#58a6ff]"
              />
              <div>
                <div className="text-body text-text-primary">Link from current location</div>
                <div className="text-caption text-text-tertiary">Reference the original file</div>
              </div>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="storage"
                checked={storageMode === "copy"}
                onChange={() => setStorageMode("copy")}
                className="accent-[#58a6ff]"
              />
              <div>
                <div className="text-body text-text-primary">Copy into project</div>
                <div className="text-caption text-text-tertiary">
                  {targetProject?.folder_path
                    ? `→ ${targetProject.folder_path}/pdfs/`
                    : "→ App data folder/pdfs/"}
                </div>
              </div>
            </label>
          </div>
        </div>

        {/* Project */}
          <div>
            <label className="block text-caption font-bold uppercase tracking-wider text-text-tertiary mb-1">
              Project{activePaper && forNewPaper}
            </label>
            <select
              value={targetProjectId ?? ""}
              onChange={(e) => setTargetProjectId(e.target.value || null)}
              className="w-full bg-bg-tertiary text-body text-text-primary rounded px-2 py-1.5 outline-none border border-transparent focus:border-accent/40 transition-colors cursor-pointer"
            >
              <option value="">— Unassigned —</option>
              {projectsInTreeOrder(projects).map((proj) => (
                <option key={proj.id} value={proj.id}>
                  {`${"\u00a0\u00a0\u00a0".repeat(proj.depth)}${proj.depth ? "↳ " : ""}${proj.name}`}
                </option>
              ))}
            </select>
          </div>

        {/* Action buttons */}
        <div className="flex justify-end gap-2 mt-1">
          <button
            onClick={handleClose}
            className="px-4 py-1.5 rounded text-body text-text-secondary hover:text-text-primary transition-colors"
          >
            Cancel
          </button>
          {activePaper && (
            <button
              onClick={handleAttachToCurrent}
              disabled={!filePath}
              className="px-4 py-1.5 rounded border border-accent text-accent text-body font-medium hover:bg-accent/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Attach to "{activePaper.title.length > 20
                ? activePaper.title.slice(0, 20) + "…"
                : activePaper.title}"
            </button>
          )}
          <button
            onClick={handleCreateNew}
            disabled={!filePath}
            className="px-4 py-1.5 rounded bg-accent text-bg-primary text-body font-medium hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            Create New Paper
          </button>
        </div>
      </div>
    </Modal>
  );
}
