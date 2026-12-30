import { create } from "zustand";
import type { Annotation, NoteLink } from "../types";
import { getDb } from "../lib/db";
import { markDbDirty } from "../lib/backup";
import { enqueueWrite, newId } from "../lib/writeQueue";
import { useUiStore } from "./ui";

interface AnnotationsState {
  annotations: Annotation[];
  noteLinks: NoteLink[];
  fetchAnnotations: (paperId: string) => Promise<void>;
  createAnnotation: (ann: {
    paper_id: string;
    type: "highlight" | "memo";
    page: number;
    selected_text: string;
    color: string;
    rects_json?: string;
    memo_text?: string;
    style?: "fill" | "underline" | "strikeout";
  }) => Promise<Annotation>;
  updateAnnotation: (id: string, paperId: string, fields: Partial<Pick<Annotation, "memo_text" | "color">>) => Promise<void>;
  deleteAnnotation: (id: string, paperId: string) => Promise<void>;
  createNoteLink: (link: {
    paper_id: string;
    annotation_id: string;
    note_field: "summary" | "differentiation" | "questions";
    bullet_index: number;
  }) => Promise<void>;
  /** The editor's view of which bullet each link sits on. Links of this field
   *  that are not listed are removed. */
  syncNoteLinks: (paperId: string, field: NoteLink["note_field"], links: NoteLink[]) => Promise<void>;
}

let fetchSeq = 0;
let editCount = 0;

export const useAnnotationsStore = create<AnnotationsState>((set, get) => ({
  annotations: [],
  noteLinks: [],

  fetchAnnotations: async (paperId) => {
    if (useUiStore.getState().activePaperId !== paperId) return;
    const seq = ++fetchSeq;
    const db = await getDb();
    for (;;) {
      const before = editCount;
      const [annotations, noteLinks] = await enqueueWrite(() =>
        Promise.all([
          db.select<Annotation[]>(
            "SELECT * FROM annotations WHERE paper_id = ? ORDER BY page, created_at",
            [paperId]
          ),
          db.select<NoteLink[]>(
            "SELECT * FROM note_links WHERE paper_id = ? ORDER BY note_field, bullet_index",
            [paperId]
          ),
        ])
      );
      // A newer request, or another tab by now: this result would replace the
      // open paper's highlights with someone else's.
      if (seq !== fetchSeq || useUiStore.getState().activePaperId !== paperId) return;
      if (before !== editCount) continue; // links moved while reading
      set({ annotations, noteLinks });
      return;
    }
  },

  createAnnotation: async (ann) => {
    const db = await getDb();
    const id = newId();
    await enqueueWrite(() =>
      db.execute(
        `INSERT INTO annotations (id, paper_id, type, page, selected_text, color, rects_json, memo_text, style)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, ann.paper_id, ann.type, ann.page, ann.selected_text, ann.color, ann.rects_json ?? "[]", ann.memo_text ?? "", ann.style ?? "fill"]
      )
    );
    const rows = await db.select<Annotation[]>("SELECT * FROM annotations WHERE id = ?", [id]);
    await get().fetchAnnotations(ann.paper_id);
    markDbDirty();
    return rows[0];
  },

  updateAnnotation: async (id, paperId, fields) => {
    const db = await getDb();
    const sets: string[] = [];
    const vals: unknown[] = [];
    if (fields.memo_text !== undefined) { sets.push("memo_text = ?"); vals.push(fields.memo_text); }
    if (fields.color !== undefined) { sets.push("color = ?"); vals.push(fields.color); }
    if (sets.length === 0) return;
    vals.push(id);
    await enqueueWrite(() => db.execute(`UPDATE annotations SET ${sets.join(", ")} WHERE id = ?`, vals));
    await get().fetchAnnotations(paperId);
    markDbDirty();
  },

  deleteAnnotation: async (id, paperId) => {
    const db = await getDb();
    await enqueueWrite(() => db.execute("DELETE FROM annotations WHERE id = ?", [id]));
    await get().fetchAnnotations(paperId);
    markDbDirty();
  },

  createNoteLink: async (link) => {
    const db = await getDb();
    await enqueueWrite(() =>
      db.execute(
        `INSERT INTO note_links (id, paper_id, annotation_id, note_field, bullet_index)
         VALUES (?, ?, ?, ?, ?)`,
        [newId(), link.paper_id, link.annotation_id, link.note_field, link.bullet_index]
      )
    );
    await get().fetchAnnotations(link.paper_id);
    markDbDirty();
  },

  syncNoteLinks: async (paperId, field, links) => {
    editCount++;
    if (useUiStore.getState().activePaperId === paperId) {
      set((s) => ({ noteLinks: [...s.noteLinks.filter((l) => l.note_field !== field), ...links] }));
    }
    const db = await getDb();
    await enqueueWrite(async () => {
      const keep = links.map(() => "?").join(", ");
      await db.execute(
        `DELETE FROM note_links WHERE paper_id = ? AND note_field = ?${links.length ? ` AND id NOT IN (${keep})` : ""}`,
        [paperId, field, ...links.map((l) => l.id)]
      );
      // Re-inserts a link that undo brought back; skipped when its highlight
      // no longer exists.
      for (const l of links) {
        await db.execute(
          `INSERT INTO note_links (id, paper_id, annotation_id, note_field, bullet_index)
           SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM annotations WHERE id = ?)
           ON CONFLICT(id) DO UPDATE SET bullet_index = excluded.bullet_index`,
          [l.id, paperId, l.annotation_id, field, l.bullet_index, l.annotation_id]
        );
      }
    });
    markDbDirty();
  },
}));
