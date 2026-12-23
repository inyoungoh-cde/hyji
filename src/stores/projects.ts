import { create } from "zustand";
import type { Project } from "../types";
import { getDb } from "../lib/db";
import { markDbDirty } from "../lib/backup";

interface ProjectsState {
  projects: Project[];
  loading: boolean;
  fetchProjects: () => Promise<void>;
  createProject: (name: string, parentId?: string | null) => Promise<Project>;
  renameProject: (id: string, name: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  reorderProjects: (orderedIds: string[]) => Promise<void>;
  /** Re-parent a folder (null = top level) and put it at `index` among its
   *  new siblings. Refused when the target is the folder or a descendant. */
  moveProject: (id: string, parentId: string | null, index: number) => Promise<void>;
  setProjectFolder: (id: string, folderPath: string) => Promise<void>;
}

export const useProjectsStore = create<ProjectsState>((set, get) => ({
  projects: [],
  loading: false,

  fetchProjects: async () => {
    set({ loading: true });
    const db = await getDb();
    const rows = await db.select<Project[]>(
      "SELECT * FROM projects ORDER BY sort_order, name"
    );
    set({ projects: rows, loading: false });
  },

  createProject: async (name, parentId = null) => {
    const db = await getDb();
    await db.execute(
      "INSERT INTO projects (name, parent_id) VALUES (?, ?)",
      [name, parentId]
    );
    // Get the last inserted project
    const rows = await db.select<Project[]>(
      "SELECT * FROM projects ORDER BY created_at DESC LIMIT 1"
    );
    const project = rows[0];
    await get().fetchProjects();
    markDbDirty();
    return project;
  },

  renameProject: async (id, name) => {
    const db = await getDb();
    await db.execute(
      "UPDATE projects SET name = ?, updated_at = datetime('now') WHERE id = ?",
      [name, id]
    );
    await get().fetchProjects();
    markDbDirty();
  },

  deleteProject: async (id) => {
    const db = await getDb();
    const parentId = get().projects.find((p) => p.id === id)?.parent_id ?? null;
    // Contents move up one level (3.5): papers and subfolders of the deleted
    // folder go to its parent — appended after what the parent already
    // holds, keeping their relative order. A top-level folder's papers go to
    // Unassigned and its subfolders become top-level folders.
    await db.execute(
      `UPDATE papers SET project_id = ?, updated_at = datetime('now'),
         sort_order = sort_order + (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM papers)
       WHERE project_id = ?`,
      [parentId, id]
    );
    await db.execute(
      `UPDATE projects SET parent_id = ?, updated_at = datetime('now'),
         sort_order = sort_order + (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM projects)
       WHERE parent_id = ?`,
      [parentId, id]
    );
    await db.execute("DELETE FROM projects WHERE id = ?", [id]);
    const { useUiStore } = await import("./ui");
    const ui = useUiStore.getState();
    if (ui.importTargetProjectId === id) ui.setImportTargetProjectId(parentId);
    await get().fetchProjects();
    const { usePapersStore } = await import("./papers");
    await usePapersStore.getState().fetchPapers();
    markDbDirty();
  },

  reorderProjects: async (orderedIds) => {
    const db = await getDb();
    for (let i = 0; i < orderedIds.length; i++) {
      await db.execute("UPDATE projects SET sort_order = ? WHERE id = ?", [
        i,
        orderedIds[i],
      ]);
    }
    await get().fetchProjects();
    markDbDirty();
  },

  moveProject: async (id, parentId, index) => {
    const { projects } = get();
    // Walk up from the target: reaching `id` means a cycle.
    for (let cur: string | null = parentId; cur; cur = projects.find((p) => p.id === cur)?.parent_id ?? null) {
      if (cur === id) return;
    }
    const siblings = projects
      .filter((p) => (p.parent_id ?? null) === parentId && p.id !== id)
      .map((p) => p.id);
    siblings.splice(Math.max(0, Math.min(index, siblings.length)), 0, id);
    const db = await getDb();
    await db.execute(
      "UPDATE projects SET parent_id = ?, updated_at = datetime('now') WHERE id = ?",
      [parentId, id]
    );
    await db.execute(
      `UPDATE projects SET sort_order = CASE id ${siblings.map(() => "WHEN ? THEN ?").join(" ")} END
       WHERE id IN (${siblings.map(() => "?").join(", ")})`,
      [...siblings.flatMap((sid, i) => [sid, i]), ...siblings]
    );
    await get().fetchProjects();
    markDbDirty();
  },

  setProjectFolder: async (id, folderPath) => {
    const db = await getDb();
    await db.execute(
      "UPDATE projects SET folder_path = ?, updated_at = datetime('now') WHERE id = ?",
      [folderPath, id]
    );
    await get().fetchProjects();
    markDbDirty();
  },
}));
