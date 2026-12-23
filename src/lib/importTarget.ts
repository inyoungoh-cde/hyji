import { useProjectsStore } from "../stores/projects";
import { useUiStore } from "../stores/ui";

/**
 * Folder a newly imported paper lands in (3.5): the folder selected in the
 * sidebar if any, else Preferences → Import destination, else Unassigned.
 * A preference pointing at a deleted folder resolves to Unassigned.
 */
export function resolveImportTarget(selectedProjectId: string | null = useUiStore.getState().selectedProjectId): string | null {
  const projects = useProjectsStore.getState().projects;
  if (selectedProjectId && projects.some((p) => p.id === selectedProjectId)) return selectedProjectId;
  const pref = useUiStore.getState().importTargetProjectId;
  return pref && projects.some((p) => p.id === pref) ? pref : null;
}

/** "Parent › Child › Folder" — for selectors that list folders flat. */
export function projectPath(id: string): string {
  const projects = useProjectsStore.getState().projects;
  const names: string[] = [];
  let cur = projects.find((p) => p.id === id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    names.unshift(cur.name);
    cur = cur.parent_id ? projects.find((p) => p.id === cur!.parent_id) : undefined;
  }
  return names.join(" › ");
}

/** Folders in sidebar order (parent before children), with nesting depth. */
export function projectsInTreeOrder(projects = useProjectsStore.getState().projects): Array<{ id: string; name: string; depth: number }> {
  const out: Array<{ id: string; name: string; depth: number }> = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const p of projects) {
      if ((p.parent_id ?? null) !== parentId) continue;
      out.push({ id: p.id, name: p.name, depth });
      walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
