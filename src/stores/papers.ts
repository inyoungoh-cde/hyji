import { create } from "zustand";
import type { Paper } from "../types";
import { getDb } from "../lib/db";
import { markDbDirty } from "../lib/backup";
import { enqueueWrite, newId } from "../lib/writeQueue";

interface PapersState {
  papers: Paper[];
  loading: boolean;
  fetchPapers: (projectId?: string | null) => Promise<void>;
  createPaper: (title: string, projectId?: string | null, pdfPath?: string, pdfStorage?: "copy" | "link") => Promise<Paper>;
  updatePaper: (id: string, fields: Partial<Paper>) => Promise<void>;
  deletePaper: (id: string) => Promise<void>;
  /** Bulk variants: one statement + one refetch for a multi-selection. */
  deletePapers: (ids: string[]) => Promise<void>;
  movePapers: (ids: string[], projectId: string | null) => Promise<void>;
  /** Move papers into a folder (null = Unassigned) and place them, in their
   *  current relative order, before `beforeId` — or last when it is null.
   *  Rewrites that folder's manual order (sort "Order"). */
  placePapers: (ids: string[], projectId: string | null, beforeId: string | null) => Promise<void>;
}

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

// Edits applied to the store but not yet written, merged per paper, so fast
// typing costs one UPDATE per round trip instead of one per key.
const unsaved = new Map<string, Partial<Paper>>();
let editCount = 0;

export const usePapersStore = create<PapersState>((set, get) => ({
  papers: [],
  loading: false,

  fetchPapers: async () => {
    set({ loading: true });
    const db = await getDb();
    // Read after pending writes, and again if the user typed meanwhile — a
    // stale snapshot would put old text back into the field being edited.
    for (;;) {
      const before = editCount;
      const rows = await enqueueWrite(() =>
        db.select<Paper[]>("SELECT * FROM papers ORDER BY sort_order ASC, created_at DESC")
      );
      if (before !== editCount) continue;
      set({ papers: rows, loading: false });
      return;
    }
  },

  createPaper: async (title, projectId = null, pdfPath = "", pdfStorage = "link") => {
    const db = await getDb();
    const id = newId();
    await enqueueWrite(() =>
      db.execute(
        `INSERT INTO papers (id, title, project_id, sort_order, pdf_path, pdf_storage)
         VALUES (?, ?, ?, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM papers), ?, ?)`,
        [id, title, projectId, pdfPath, pdfStorage]
      )
    );
    await get().fetchPapers();
    markDbDirty();
    const paper = get().papers.find((p) => p.id === id);
    if (!paper) throw new Error("The paper could not be created.");
    return paper;
  },

  // The store changes synchronously (inputs are controlled by it: an async
  // round trip per key drops characters, moves the caret and breaks IME
  // composition); the DB write follows in order.
  updatePaper: async (id, fields) => {
    const changes = Object.fromEntries(
      Object.entries(fields).filter(([key]) => key !== "id" && key !== "created_at")
    ) as Partial<Paper>;
    // first_author feeds sorting, cite keys and the dashboard: keep it in step
    // when only the author list was edited.
    if (changes.authors !== undefined && changes.first_author === undefined) {
      changes.first_author = changes.authors.split(/\s+and\s+|[,;]/)[0].trim();
    }
    if (Object.keys(changes).length === 0) return;

    editCount++;
    set((s) => ({ papers: s.papers.map((p) => (p.id === id ? { ...p, ...changes } : p)) }));
    unsaved.set(id, { ...unsaved.get(id), ...changes });

    try {
      await enqueueWrite(async () => {
        const batch = unsaved.get(id);
        if (!batch) return; // written together with an earlier edit
        unsaved.delete(id);
        const db = await getDb();
        const keys = Object.keys(batch);
        await db.execute(
          `UPDATE papers SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ?`,
          [...Object.values(batch), id]
        );
      });
      markDbDirty();
    } catch (e) {
      await get().fetchPapers().catch(() => undefined); // show what is really stored
      throw e;
    }
  },

  deletePaper: (id) => get().deletePapers([id]),

  deletePapers: async (ids) => {
    if (ids.length === 0) return;
    const db = await getDb();
    await enqueueWrite(() => db.execute(`DELETE FROM papers WHERE id IN (${placeholders(ids.length)})`, ids));
    // Full-text index rows aren't covered by FK cascades (virtual table)
    const { deletePaperIndex } = await import("../lib/ftsSearch");
    for (const id of ids) await deletePaperIndex(id).catch(() => undefined);
    await get().fetchPapers();
    markDbDirty();
  },

  movePapers: async (ids, projectId) => {
    if (ids.length === 0) return;
    const db = await getDb();
    await enqueueWrite(() => db.execute(
      `UPDATE papers SET project_id = ?, updated_at = datetime('now') WHERE id IN (${placeholders(ids.length)})`,
      [projectId, ...ids]
    ));
    await get().fetchPapers();
    markDbDirty();
  },

  placePapers: async (ids, projectId, beforeId) => {
    if (ids.length === 0) return;
    const moving = new Set(ids);
    const { papers } = get();
    const order = papers
      .filter((p) => (p.project_id ?? null) === projectId && !moving.has(p.id))
      .map((p) => p.id);
    // Store order = sort_order ASC — the folder's manual order
    const moved = papers.filter((p) => moving.has(p.id)).map((p) => p.id);
    let at = beforeId ? order.indexOf(beforeId) : -1;
    if (at < 0) at = order.length;
    order.splice(at, 0, ...moved);
    const db = await getDb();
    await enqueueWrite(() => db.execute(
      `UPDATE papers SET project_id = ?, updated_at = datetime('now') WHERE id IN (${placeholders(moved.length)})`,
      [projectId, ...moved]
    ));
    await enqueueWrite(() => db.execute(
      `UPDATE papers SET sort_order = CASE id ${order.map(() => "WHEN ? THEN ?").join(" ")} END
       WHERE id IN (${placeholders(order.length)})`,
      [...order.flatMap((id, i) => [id, i]), ...order]
    ));
    await get().fetchPapers();
    markDbDirty();
  },
}));
