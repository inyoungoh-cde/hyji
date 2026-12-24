import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { useFileStatusStore } from "../../stores/fileStatus";
import { usePapersStore } from "../../stores/papers";
import { lostPapers, reconnect, searchMissing, syncFileLocations } from "../../lib/relocate";
import { locateManually } from "../pdf/MissingPdf";

/** Tools → Find Missing PDFs…: every paper whose file is gone, with the new
 *  location HYJI found for it, reconnected in one go. */
export function MissingPdfsDialog() {
  const { dialogOpen, closeDialog, problems, proposals, searching, truncated } = useFileStatusStore();
  const papers = usePapersStore((s) => s.papers);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [included, setIncluded] = useState<Set<string>>(new Set());
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dialogOpen) return;
    setSkipped(new Set());
    setIncluded(new Set());
    setError(null);
    setChecking(true);
    syncFileLocations()
      .then(() => {
        const s = useFileStatusStore.getState();
        const open = lostPapers().filter((p) => !s.proposals[p.id]);
        return s.searching ? undefined : searchMissing(open);
      })
      .catch((e) => setError(String(e)))
      .finally(() => setChecking(false));
  }, [dialogOpen]);

  const lost = papers.filter((p) => problems[p.id] && problems[p.id] !== "offline");
  const offline = papers.filter((p) => problems[p.id] === "offline").length;
  // Confirmed matches are on by default, name-only matches are opt-in.
  const isOn = (id: string) => {
    const p = proposals[id];
    return !!p && (p.verified ? !skipped.has(id) : included.has(id));
  };
  const chosen = lost.filter((p) => isOn(p.id));
  const busy = checking || searching;

  const toggle = (id: string) => {
    const update = proposals[id]?.verified ? setSkipped : setIncluded;
    update((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };

  const searchFolder = async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const dir = await open({ directory: true, multiple: false, title: "Search this folder for missing PDFs" });
    if (typeof dir === "string") await searchMissing(lost.filter((p) => !proposals[p.id]?.verified), [dir]);
  };

  return (
    <Modal open={dialogOpen} onClose={closeDialog} title="Find Missing PDFs">
      <p className="text-body text-text-secondary mb-3">
        {lost.length === 0
          ? busy ? "Checking PDF locations…" : "Every PDF is where HYJI expects it."
          : `${lost.length} PDF${lost.length > 1 ? "s are" : " is"} not at the recorded location. ${
              busy ? "Searching…" : `${lost.filter((p) => proposals[p.id]).length} found.`
            }`}
        {offline > 0 && ` ${offline} more on a drive that is not connected.`}
      </p>

      {lost.length > 0 && (
        <div className="max-h-[46vh] overflow-y-auto hyji-pdf-scroll border border-border rounded divide-y divide-border">
          {lost.map((p) => {
            const found = proposals[p.id];
            return (
              <div key={p.id} className="flex items-start gap-2 px-3 py-2">
                <input
                  type="checkbox"
                  className="mt-1 accent-[#58a6ff]"
                  aria-label={`Reconnect ${p.title}`}
                  checked={isOn(p.id)}
                  disabled={!found}
                  onChange={() => toggle(p.id)}
                />
                <div className="flex-1 min-w-0">
                  <div className="text-body text-text-primary truncate" title={p.title}>{p.title}</div>
                  <div className="text-caption text-text-tertiary break-all" title={`Was: ${p.pdf_path}`}>
                    {found
                      ? `${found.verified ? "" : "Same name only — "}${found.path}`
                      : problems[p.id] === "trashed" ? "In the Recycle Bin" : busy ? "…" : "Not found"}
                  </div>
                </div>
                {!found && !busy && (
                  <button
                    className="text-small text-accent hover:underline shrink-0"
                    onClick={() => locateManually(p).catch((e) => setError(String(e)))}
                  >
                    Locate…
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {truncated && !busy && (
        <p className="text-small text-text-tertiary mt-2">
          The search stopped early because there are many folders. Search a more specific folder to continue.
        </p>
      )}
      {error && <p className="text-small text-text-secondary mt-2 break-words">{error}</p>}

      <div className="flex justify-end gap-2 mt-4">
        {lost.length > 0 && (
          <button
            onClick={() => searchFolder().catch((e) => setError(String(e)))}
            disabled={busy}
            className="px-3 py-1.5 rounded border border-border text-body text-text-secondary hover:text-text-primary disabled:opacity-40 transition-colors"
          >
            Search a folder…
          </button>
        )}
        <button onClick={closeDialog} className="px-3 py-1.5 rounded text-body text-text-secondary hover:text-text-primary transition-colors">
          Close
        </button>
        {lost.length > 0 && (
          <button
            onClick={() =>
              reconnect(chosen.map((p) => ({ id: p.id, path: proposals[p.id].path }))).catch((e) => setError(String(e)))
            }
            disabled={busy || chosen.length === 0}
            className="px-4 py-1.5 rounded bg-accent text-bg-primary text-body font-medium hover:bg-accent/90 disabled:opacity-40 transition-colors"
          >
            Reconnect {chosen.length || ""}
          </button>
        )}
      </div>
    </Modal>
  );
}
