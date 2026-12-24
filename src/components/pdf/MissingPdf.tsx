import { useEffect, useRef, useState } from "react";
import { useFileStatusStore, type FileProblem } from "../../stores/fileStatus";
import { usePapersStore } from "../../stores/papers";
import { lostPapers, movedRoot, reconnect, samePath, searchMissing, syncFileLocations, verifyContent } from "../../lib/relocate";
import type { Paper } from "../../types";

const HEADLINE: Record<FileProblem, string> = {
  missing: "PDF not found",
  trashed: "This PDF is in the Recycle Bin",
  offline: "The drive with this PDF is not connected",
};
const HINT: Record<FileProblem, string> = {
  missing: "The file was moved, renamed or deleted. Your notes and highlights are safe.",
  trashed: "Restore it from the Recycle Bin, or choose another copy. Your notes and highlights are safe.",
  offline: "Connect the drive and try again. Your notes and highlights are safe.",
};

/** Let the user point at a paper's file; then look for the others around it. */
export async function locateManually(paper: Paper): Promise<void> {
  const { open, ask, message } = await import("@tauri-apps/plugin-dialog");
  const path = await open({
    title: `Locate the PDF of "${paper.title}"`,
    multiple: false,
    filters: [{ name: "PDF Files", extensions: ["pdf"] }],
  });
  if (typeof path !== "string") return;

  const other = usePapersStore.getState().papers.find((p) => p.id !== paper.id && samePath(p.pdf_path, path));
  const doubts = [
    (await verifyContent(paper, path)) === "mismatch" &&
      "This looks like a different document, so existing highlights may not line up with it.",
    other && `This file is already used by "${other.title}".`,
  ].filter(Boolean);
  if (doubts.length > 0) {
    const go = await ask(`${doubts.join("\n\n")}\n\nUse it for "${paper.title}" anyway?`, {
      title: "Locate PDF", kind: "warning",
    });
    if (!go) return;
  }
  try {
    await reconnect([{ id: paper.id, path }]);
  } catch (e) {
    await message(String(e), { title: "Locate PDF", kind: "error" });
    return;
  }
  const rest = lostPapers();
  if (rest.length === 0) return;
  await searchMissing(rest, [movedRoot(paper.pdf_path, path)]);
  const { proposals, openDialog } = useFileStatusStore.getState();
  if (rest.some((p) => proposals[p.id])) openDialog();
}

/** Shown in place of the pages when the paper's file isn't where it was. */
export function MissingPdf({ paper, problem }: { paper: Paper; problem: FileProblem }) {
  const proposal = useFileStatusStore((s) => s.proposals[paper.id]);
  const searching = useFileStatusStore((s) => s.searching);
  const openDialog = useFileStatusStore((s) => s.openDialog);
  const others = useFileStatusStore((s) =>
    Object.entries(s.problems).filter(([id, p]) => id !== paper.id && p !== "offline").length
  );
  const [error, setError] = useState<string | null>(null);

  // One search around the old location per visit; it covers all lost papers.
  const searchedFor = useRef<string | null>(null);
  useEffect(() => {
    if (problem === "offline" || searchedFor.current === paper.id) return;
    searchedFor.current = paper.id;
    const s = useFileStatusStore.getState();
    if (!s.proposals[paper.id] && !s.searching) searchMissing(lostPapers()).catch(console.error);
  }, [paper.id, problem]);

  const secondary = "px-3 py-1.5 rounded border border-border text-body text-text-secondary hover:text-text-primary hover:border-accent/40 transition-colors";
  const primary = "px-4 py-1.5 rounded bg-accent text-bg-primary text-body font-medium hover:bg-accent/90 transition-colors";

  return (
    <div className="flex-1 flex items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-lg">
        <div className="text-title font-semibold text-text-primary mb-1">{HEADLINE[problem]}</div>
        <p className="text-body text-text-secondary mb-3">{HINT[problem]}</p>
        <div className="text-caption text-text-tertiary mb-1">Last known location</div>
        <div className="text-small text-text-secondary font-mono break-all selectable mb-4">{paper.pdf_path}</div>

        {problem !== "offline" && proposal && (
          <div className="rounded border border-border bg-bg-secondary px-3 py-2 mb-4">
            <div className="text-caption text-text-tertiary mb-1">
              {proposal.verified ? "Found at" : "A file with the same name (contents could not be confirmed)"}
            </div>
            <div className="text-small text-text-primary font-mono break-all selectable">{proposal.path}</div>
          </div>
        )}
        {problem !== "offline" && !proposal && (
          <p className="text-small text-text-tertiary mb-4">
            {searching ? "Looking for it near its old location…" : "It was not found near its old location."}
          </p>
        )}
        {error && <p className="text-small text-text-secondary mb-3">{error}</p>}

        <div className="flex flex-wrap gap-2">
          {problem === "offline" ? (
            <button className={primary} onClick={() => syncFileLocations([paper.id]).catch(console.error)}>Try again</button>
          ) : proposal && (
            <button
              className={primary}
              onClick={() => reconnect([{ id: paper.id, path: proposal.path }]).catch((e) => setError(String(e)))}
            >
              Reconnect
            </button>
          )}
          <button className={secondary} onClick={() => locateManually(paper).catch((e) => setError(String(e)))}>
            Locate file…
          </button>
          {others > 0 && (
            <button className={secondary} onClick={openDialog}>
              {others} more missing PDF{others > 1 ? "s" : ""}…
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
