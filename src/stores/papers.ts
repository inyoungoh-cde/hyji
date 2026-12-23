import { create } from "zustand";
import type { Paper } from "../types";
import { getDb } from "../lib/db";
import { markDbDirty } from "../lib/backup";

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
  reorderPapers: (orderedIds: string[]) => Promise<void>;
  /** Move papers into a folder (null = Unassigned) and place them, in their
   *  current relative order, before `beforeId` — or last when it is null.
   *  Rewrites that folder's manual order (sort "Order"). */
  placePapers: (ids: string[], projectId: string | null, beforeId: string | null) => Promise<void>;
}

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

export const usePapersStore = create<PapersState>((set, get) => ({
  papers: [],
  loading: false,

  fetchPapers: async () => {
    set({ loading: true });
    const db = await getDb();
    const rows = await db.select<Paper[]>(
      "SELECT * FROM papers ORDER BY sort_order ASC, created_at DESC"
    );
    set({ papers: rows, loading: false });
  },

  createPaper: async (title, projectId = null, pdfPath = "", pdfStorage = "link") => {
    const db = await getDb();
    const maxRows = await db.select<[{ m: number | null }]>(
      "SELECT MAX(sort_order) as m FROM papers"
    );
    const nextOrder = (maxRows[0]?.m ?? -1) + 1;
    await db.execute(
      "INSERT INTO papers (title, project_id, sort_order, pdf_path, pdf_storage) VALUES (?, ?, ?, ?, ?)",
      [title, projectId, nextOrder, pdfPath, pdfStorage]
    );
    const rows = await db.select<Paper[]>(
      "SELECT * FROM papers ORDER BY created_at DESC LIMIT 1"
    );
    const paper = rows[0];
    await get().fetchPapers();
    markDbDirty();
    return paper;
  },

  updatePaper: async (id, fields) => {
    const db = await getDb();
    const setClauses: string[] = [];
    const values: unknown[] = [];

    for (const [key, value] of Object.entries(fields)) {
      if (key === "id" || key === "created_at") continue;
      setClauses.push(`${key} = ?`);
      values.push(value);
    }

    if (setClauses.length === 0) return;

    setClauses.push("updated_at = datetime('now')");
    values.push(id);

    await db.execute(
      `UPDATE papers SET ${setClauses.join(", ")} WHERE id = ?`,
      values
    );
    await get().fetchPapers();
    markDbDirty();
  },

  deletePaper: (id) => get().deletePapers([id]),

  deletePapers: async (ids) => {
    if (ids.length === 0) return;
    const db = await getDb();
    await db.execute(`DELETE FROM papers WHERE id IN (${placeholders(ids.length)})`, ids);
    // Full-text index rows aren't covered by FK cascades (virtual table)
    const { deletePaperIndex } = await import("../lib/ftsSearch");
    for (const id of ids) await deletePaperIndex(id).catch(() => undefined);
    await get().fetchPapers();
    markDbDirty();
  },

  movePapers: async (ids, projectId) => {
    if (ids.length === 0) return;
    const db = await getDb();
    await db.execute(
      `UPDATE papers SET project_id = ?, updated_at = datetime('now') WHERE id IN (${placeholders(ids.length)})`,
      [projectId, ...ids]
    );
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
    await db.execute(
      `UPDATE papers SET project_id = ?, updated_at = datetime('now') WHERE id IN (${placeholders(moved.length)})`,
      [projectId, ...moved]
    );
    await db.execute(
      `UPDATE papers SET sort_order = CASE id ${order.map(() => "WHEN ? THEN ?").join(" ")} END
       WHERE id IN (${placeholders(order.length)})`,
      [...order.flatMap((id, i) => [id, i]), ...order]
    );
    await get().fetchPapers();
    markDbDirty();
  },

  reorderPapers: async (orderedIds) => {
    const db = await getDb();
    for (let i = 0; i < orderedIds.length; i++) {
      await db.execute("UPDATE papers SET sort_order = ? WHERE id = ?", [
        i,
        orderedIds[i],
      ]);
    }
    await get().fetchPapers();
    markDbDirty();
  },
}));
