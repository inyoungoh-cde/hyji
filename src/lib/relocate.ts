import { invoke } from "@tauri-apps/api/core";
import { getDb } from "./db";
import { markDbDirty } from "./backup";
import { ensureLibraryIndexed, indexedPageText, movePaperIndex } from "./ftsSearch";
import { pdfiumPageText } from "./pdfium";
import { pdfiumAvailable, withPdfiumDoc } from "./pdfText";
import { moveScrollMemory } from "./scrollMemory";
import { usePapersStore } from "../stores/papers";
import { useProjectsStore } from "../stores/projects";
import { useFileStatusStore, type FileProblem, type RelinkProposal } from "../stores/fileStatus";
import type { Annotation, Paper } from "../types";

/**
 * Keeps papers attached to their PDFs when files or folders are renamed or
 * moved outside HYJI (3.6). Rust (`locate.rs`) reports facts; the policy is
 * here:
 *  - found through the file system's own id → it IS the file: the path is
 *    updated silently, with a one-line notice;
 *  - found by searching (same bytes / same name) → proposed, the user confirms.
 */

interface Identity {
  volume: string;
  fileId: string;
  size: number;
  mtime: number;
  fingerprint: string;
}

interface CheckItem {
  key: string;
  path: string;
  isDir: boolean;
  identity: Identity | null;
}

interface CheckResult {
  key: string;
  status: "ok" | "changed" | "moved" | FileProblem;
  path: string;
  identity: Identity | null;
  original: string | null;
}

interface IdentityRow {
  kind: "paper" | "project";
  owner_id: string;
  volume: string;
  file_id: string;
  size: number;
  mtime: number;
  fingerprint: string;
}

type Kind = IdentityRow["kind"];

export const samePath = (a: string, b: string) => normalizePath(a) === normalizePath(b);
export function normalizePath(p: string): string {
  return p.replace(/\//g, "\\").toLowerCase();
}

const checkFiles = (items: CheckItem[]) =>
  items.length ? invoke<CheckResult[]>("check_files", { items }) : Promise.resolve([]);

const toIdentity = (r: IdentityRow): Identity => ({
  volume: r.volume, fileId: r.file_id, size: r.size, mtime: r.mtime, fingerprint: r.fingerprint,
});

async function loadIdentities(): Promise<Map<string, Identity>> {
  const db = await getDb();
  const rows = await db.select<IdentityRow[]>("SELECT * FROM file_identity");
  return new Map(rows.map((r) => [`${r.kind}:${r.owner_id}`, toIdentity(r)]));
}

async function saveIdentity(kind: Kind, id: string, i: Identity): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT OR REPLACE INTO file_identity (kind, owner_id, volume, file_id, size, mtime, fingerprint)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [kind, id, i.volume, i.fileId, i.size, i.mtime, i.fingerprint]
  );
}

async function setPaperPath(paper: Paper, path: string): Promise<void> {
  const db = await getDb();
  await db.execute("UPDATE papers SET pdf_path = ? WHERE id = ?", [path, paper.id]);
  // Same document, so its search index stays valid — only the path moves.
  await movePaperIndex(paper.id, path);
  moveScrollMemory(paper.pdf_path, path);
}

// ── Is this file the paper we know? ──

const squash = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

function similarity(a: string, b: string): number {
  const grams = (s: string) => {
    const out = new Set<string>();
    for (let i = 0; i + 6 <= s.length; i++) out.add(s.slice(i, i + 6));
    return out;
  };
  const ga = grams(a);
  const gb = grams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let shared = 0;
  for (const g of ga) if (gb.has(g)) shared++;
  return shared / Math.min(ga.size, gb.size);
}

export type ContentVerdict = "match" | "mismatch" | "unknown";

/** Compares a file with what HYJI already knows about the paper: highlighted
 *  sentences on their pages, then the indexed first page, then the title. */
export async function verifyContent(paper: Paper, path: string): Promise<ContentVerdict> {
  if (!(await pdfiumAvailable())) return "unknown";
  const db = await getDb();
  const quotes = (
    await db.select<Pick<Annotation, "page" | "selected_text">[]>(
      "SELECT page, selected_text FROM annotations WHERE paper_id = ? AND length(selected_text) >= 20 LIMIT 8",
      [paper.id]
    )
  ).map((q) => ({ page: q.page, text: squash(q.selected_text) })).filter((q) => q.text.length >= 12);
  const indexed = squash(await indexedPageText(paper.id, 1));

  try {
    return await withPdfiumDoc(path, async (doc) => {
      const cache = new Map<number, string>();
      const page = async (n: number) => {
        if (n < 1 || n > doc.pages.length) return "";
        if (!cache.has(n)) cache.set(n, squash(await pdfiumPageText(doc.id, n - 1)));
        return cache.get(n) ?? "";
      };
      if (quotes.length > 0) {
        let hits = 0;
        // Similarity, not equality: older highlights went through pdf.js text.
        for (const q of quotes) {
          if (similarity(q.text, await page(q.page)) >= 0.8) hits++;
        }
        if (hits * 2 >= quotes.length) return "match";
        if (hits === 0 && quotes.length >= 2) return "mismatch";
      }
      const first = await page(1);
      if (indexed.length >= 200 && first.length >= 200) {
        const s = similarity(indexed, first);
        if (s >= 0.7) return "match";
        if (s < 0.3) return "mismatch";
      }
      const title = squash(paper.title);
      // Only the start: extracted titles often drag authors and affiliations
      // along, which PDFium orders differently.
      return title.length >= 12 && first.includes(title.slice(0, 48)) ? "match" : "unknown";
    });
  } catch {
    return "unknown";
  }
}

/** Two files' first pages say the same thing. */
async function sameDocument(a: string, b: string): Promise<boolean> {
  if (!(await pdfiumAvailable())) return true;
  const first = (p: string) => withPdfiumDoc(p, async (d) => squash(await pdfiumPageText(d.id, 0)));
  try {
    const [ta, tb] = [await first(a), await first(b)];
    // No text to compare (scans): leave the path alone.
    return ta.length < 50 || tb.length < 50 || similarity(ta, tb) >= 0.7;
  } catch {
    return true;
  }
}

// ── Sweep ──

let queue: Promise<unknown> = Promise.resolve();
/** Sweeps and relinks touch the same rows — one at a time. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/**
 * Check recorded locations and follow what moved. Cheap when nothing changed
 * (one stat per file), so it runs at launch, when the window regains focus and
 * before a paper opens. `paperIds` limits it to those papers.
 */
export function syncFileLocations(paperIds?: string[]): Promise<void> {
  return serial(() => sweep(paperIds));
}

async function sweep(paperIds?: string[]): Promise<void> {
  const db = await getDb();
  const identities = await loadIdentities();
  const papers = usePapersStore.getState().papers.filter(
    (p) => p.pdf_path && (!paperIds || paperIds.includes(p.id))
  );
  const folders = paperIds ? [] : useProjectsStore.getState().projects.filter((p) => p.folder_path);

  const [files, dirs] = await Promise.all([
    checkFiles(papers.map((p) => ({
      key: p.id, path: p.pdf_path, isDir: false, identity: identities.get(`paper:${p.id}`) ?? null,
    }))),
    checkFiles(folders.map((p) => ({
      key: p.id, path: p.folder_path, isDir: true, identity: identities.get(`project:${p.id}`) ?? null,
    }))),
  ]);

  const byId = new Map(papers.map((p) => [p.id, p]));
  const problems = { ...(paperIds ? useFileStatusStore.getState().problems : {}) };
  let moved = 0;
  for (const r of files) {
    const paper = byId.get(r.key);
    if (!paper) continue;
    delete problems[r.key];
    if (r.status === "missing" || r.status === "trashed" || r.status === "offline") {
      problems[r.key] = r.status;
    } else if (r.status === "moved") {
      await setPaperPath(paper, r.path);
      if (r.identity) await saveIdentity("paper", paper.id, r.identity);
      moved++;
    } else if (r.status === "changed" && r.identity) {
      // Our file lives on elsewhere and another one took its name. If both
      // are the same paper an editor saved a new copy here — stay with the
      // path. Otherwise follow the file.
      if (r.original && !(await sameDocument(r.original, paper.pdf_path))) {
        await setPaperPath(paper, r.original);
        const [now] = await checkFiles([{ key: paper.id, path: r.original, isDir: false, identity: null }]);
        if (now?.identity) await saveIdentity("paper", paper.id, now.identity);
        moved++;
      } else {
        await saveIdentity("paper", paper.id, r.identity);
      }
    }
  }

  let foldersMoved = false;
  for (const r of dirs) {
    if (r.status === "moved") {
      await db.execute("UPDATE projects SET folder_path = ? WHERE id = ?", [r.path, r.key]);
      foldersMoved = true;
    }
    if (r.identity) await saveIdentity("project", r.key, r.identity);
  }

  if (!paperIds) {
    await db.execute(
      `DELETE FROM file_identity WHERE (kind = 'paper' AND owner_id NOT IN (SELECT id FROM papers))
         OR (kind = 'project' AND owner_id NOT IN (SELECT id FROM projects))`
    );
  }
  useFileStatusStore.setState((s) => ({
    problems,
    proposals: Object.fromEntries(Object.entries(s.proposals).filter(([id]) => problems[id])),
    ...(moved > 0
      ? { notice: `${moved} PDF${moved > 1 ? "s were" : " was"} moved or renamed — location updated.` }
      : {}),
  }));
  if (moved > 0) await usePapersStore.getState().fetchPapers();
  if (foldersMoved) await useProjectsStore.getState().fetchProjects();
  if (moved > 0 || foldersMoved) markDbDirty();
}

// ── Search + reconnect ──

/** How many trailing path parts two paths share: of several candidates, the
 *  one in the same subfolder structure is the moved original. */
function sharedTail(a: string, b: string): number {
  const [x, y] = [normalizePath(a).split("\\").reverse(), normalizePath(b).split("\\").reverse()];
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
}

/** Look for the PDFs of `papers` under `roots` (empty = around their old
 *  locations) and store what was found as proposals. */
export async function searchMissing(papers: Paper[], roots: string[] = []): Promise<void> {
  if (papers.length === 0) return;
  const { setState } = useFileStatusStore;
  setState({ searching: true, truncated: false });
  try {
    const identities = await loadIdentities();
    const found = await invoke<{ matches: { key: string; path: string; exact: boolean }[]; truncated: boolean }>(
      "search_files",
      {
        roots,
        wants: papers.map((p) => {
          const i = identities.get(`paper:${p.id}`);
          return { key: p.id, path: p.pdf_path, size: i?.size ?? null, fingerprint: i?.fingerprint || null };
        }),
      }
    );
    const proposals: Record<string, RelinkProposal> = {};
    for (const paper of papers) {
      const candidates = found.matches
        .filter((m) => m.key === paper.id)
        .sort((a, b) =>
          Number(b.exact) - Number(a.exact) ||
          sharedTail(b.path, paper.pdf_path) - sharedTail(a.path, paper.pdf_path) ||
          a.path.length - b.path.length
        )
        .slice(0, 6);
      for (const c of candidates) {
        const verdict = c.exact ? "match" : await verifyContent(paper, c.path);
        if (verdict === "match") {
          proposals[paper.id] = { path: c.path, verified: true };
          break;
        }
        if (verdict === "unknown") proposals[paper.id] ??= { path: c.path, verified: false };
      }
    }
    setState((s) => ({ proposals: { ...s.proposals, ...proposals }, truncated: found.truncated }));
  } finally {
    setState({ searching: false });
  }
}

/** Point papers at their files' new locations. Notes and highlights belong to
 *  the paper record, so they come along untouched. */
export function reconnect(links: { id: string; path: string }[]): Promise<void> {
  return serial(async () => {
    const db = await getDb();
    const papers = usePapersStore.getState().papers;
    const pairs = links.flatMap((l) => {
      const paper = papers.find((p) => p.id === l.id);
      return paper ? [{ paper, path: l.path }] : [];
    });
    const now = await checkFiles(pairs.map(({ paper, path }) => ({ key: paper.id, path, isDir: false, identity: null })));
    const done = new Set<string>();
    for (const { paper, path } of pairs) {
      const identity = now.find((r) => r.key === paper.id)?.identity;
      if (!identity) continue; // vanished between search and click
      await setPaperPath(paper, path);
      await saveIdentity("paper", paper.id, identity);
      done.add(paper.id);
    }

    // A project's PDF folder that moved along with its papers.
    const lost = (await checkFiles(
      useProjectsStore.getState().projects.filter((p) => p.folder_path)
        .map((p) => ({ key: p.id, path: p.folder_path, isDir: true, identity: null }))
    )).filter((r) => r.status === "missing");
    let foldersMoved = false;
    for (const dir of lost) {
      for (const { paper, path } of pairs) {
        const under = normalizePath(paper.pdf_path).startsWith(`${normalizePath(dir.path).replace(/\\$/, "")}\\`);
        const rest = paper.pdf_path.slice(dir.path.replace(/[\\/]$/, "").length);
        if (!done.has(paper.id) || !under || !normalizePath(path).endsWith(normalizePath(rest))) continue;
        await db.execute("UPDATE projects SET folder_path = ? WHERE id = ?", [path.slice(0, -rest.length), dir.key]);
        foldersMoved = true;
        break;
      }
    }

    const without = <T,>(rec: Record<string, T>) =>
      Object.fromEntries(Object.entries(rec).filter(([id]) => !done.has(id)));
    useFileStatusStore.setState((s) => ({ problems: without(s.problems), proposals: without(s.proposals) }));
    await usePapersStore.getState().fetchPapers();
    if (foldersMoved) await useProjectsStore.getState().fetchProjects();
    if (done.size > 0) {
      markDbDirty();
      // Papers whose file was already gone when indexing was introduced.
      ensureLibraryIndexed(usePapersStore.getState().papers).catch(() => undefined);
    }
    if (done.size < links.length) throw new Error("Some files could not be read at their new location.");
  });
}

/** Papers whose PDF can't be found (an unplugged drive is not "lost"). */
export function lostPapers(): Paper[] {
  const { problems } = useFileStatusStore.getState();
  return usePapersStore.getState().papers.filter((p) => problems[p.id] && problems[p.id] !== "offline");
}

/** After the user pointed at one file: its folder tree probably holds the
 *  others that moved with it. Returns the top folder of the moved part. */
export function movedRoot(oldPath: string, newPath: string): string {
  const parts = newPath.split(/[\\/]/);
  const keep = parts.length - Math.max(1, sharedTail(oldPath, newPath));
  // Never a bare drive root from a single pick.
  return parts.slice(0, Math.max(keep, 2)).join("\\");
}

/**
 * A PDF is being opened or imported from `path`: is it the file of a paper
 * whose recorded location is stale? Reconnects and returns that paper, so a
 * renamed PDF opened from Explorer doesn't become a second entry.
 */
export async function reclaimPaper(path: string): Promise<Paper | null> {
  try {
    const papers = usePapersStore.getState().papers;
    const [now] = await checkFiles([{ key: "x", path, isDir: false, identity: null }]);
    if (!now?.identity) return null;
    const identities = await loadIdentities();
    const name = normalizePath(path).split("\\").pop();
    const suspects = papers.filter((p) => {
      if (!p.pdf_path) return false;
      const i = identities.get(`paper:${p.id}`);
      if (!i) return normalizePath(p.pdf_path).split("\\").pop() === name;
      return i.fingerprint === now.identity?.fingerprint ||
        (i.fileId !== "0" && i.fileId === now.identity?.fileId && i.volume === now.identity?.volume);
    });
    if (suspects.length === 0) return null;

    await syncFileLocations(suspects.map((p) => p.id));
    const fresh = usePapersStore.getState().papers.filter((p) => suspects.some((s) => s.id === p.id));
    const followed = fresh.find((p) => samePath(p.pdf_path, path));
    if (followed) return followed;

    const { problems } = useFileStatusStore.getState();
    for (const paper of fresh) {
      // Its own file is still in place: this one is a copy, a separate entry.
      if (problems[paper.id] !== "missing" && problems[paper.id] !== "trashed") continue;
      const exact = identities.get(`paper:${paper.id}`)?.fingerprint === now.identity.fingerprint;
      if (!exact && (await verifyContent(paper, path)) !== "match") continue;
      await reconnect([{ id: paper.id, path }]);
      return usePapersStore.getState().papers.find((p) => p.id === paper.id) ?? null;
    }
  } catch (e) {
    console.warn("[hyji relocate] lookup failed:", e);
  }
  return null;
}

/** Copy a PDF into `<folder>/pdfs`. A different PDF that already has the name
 *  is never overwritten ("paper (2).pdf"); the same file is reused. */
export async function copyIntoProject(source: string, folder?: string): Promise<string> {
  const { copyFile, exists, mkdir } = await import("@tauri-apps/plugin-fs");
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  const dir = await join(folder || (await appDataDir()), "pdfs");
  await mkdir(dir, { recursive: true });
  const name = source.split(/[/\\]/).pop() ?? "paper.pdf";
  const print = async (p: string) =>
    (await checkFiles([{ key: "x", path: p, isDir: false, identity: null }]))[0]?.identity?.fingerprint;
  const wanted = await print(source);
  for (let n = 1; ; n++) {
    const target = await join(dir, n === 1 ? name : name.replace(/(\.pdf)?$/i, ` (${n})$1`));
    if (samePath(source, target)) return target;
    if (await exists(target)) {
      if (wanted && (await print(target)) === wanted) return target;
      continue;
    }
    await copyFile(source, target);
    return target;
  }
}
