import { useState, useRef, useMemo, Fragment } from "react";
import { usePapersStore } from "../../stores/papers";
import { useProjectsStore } from "../../stores/projects";
import { useUiStore } from "../../stores/ui";
import { useLibraryStore } from "../../stores/library";
import type { Paper, Project } from "../../types";
import { LEVEL_COLOR, REVISIT_COLOR } from "../../lib/level";
import { LevelBadge, RevisitBadge } from "../shared/LevelBadge";

interface DashboardProps {
  onImportPdf: () => void;
  onSmartPaste: () => void;
}

export function Dashboard({ onImportPdf, onSmartPaste }: DashboardProps) {
  const papers = usePapersStore((s) => s.papers);
  const { projects, createProject } = useProjectsStore();
  const setActivePaper = useUiStore((s) => s.setActivePaper);
  const setSelectedProject = useUiStore((s) => s.setSelectedProject);

  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);


  // Stats
  const noted = papers.filter((p) => p.level === "Noted").length;
  const relevant = papers.filter((p) => p.level === "Relevant").length;
  const core = papers.filter((p) => p.level === "Core").length;
  const revisit = papers.filter((p) => !!p.revisit).length;

  // Recent papers: sort by date_read desc, top 6
  const recentPapers = [...papers]
    .sort((a, b) => b.date_read.localeCompare(a.date_read))
    .slice(0, 6);

  const handleNewProjectClick = () => {
    setCreatingProject(true);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleCreateProject = async () => {
    const name = newProjectName.trim();
    if (!name) { setCreatingProject(false); return; }
    await createProject(name);
    setNewProjectName("");
    setCreatingProject(false);
  };

  const handleProjectKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleCreateProject();
    if (e.key === "Escape") { e.preventDefault(); setCreatingProject(false); setNewProjectName(""); }
  };

  const handleProjectClick = (projectId: string) => {
    setSelectedProject(projectId);
    // The folder's papers are listed in the sidebar — make sure they show.
    const ui = useUiStore.getState();
    if (!ui.sidebarVisible) ui.toggleSidebar();
    useLibraryStore.getState().setCollapsed((prev) => {
      const next = new Set(prev);
      for (let id: string | null = projectId; id; id = projects.find((p) => p.id === id)?.parent_id ?? null) next.delete(id);
      return next;
    });
  };

  // Papers per folder: `own` = directly inside, `total` = including every
  // subfolder. The row shows `total` (what a folder holds); the tooltip
  // breaks it down for folders that have subfolders.
  const folderCounts = useMemo(() => {
    const own = new Map<string, number>();
    for (const p of papers) {
      if (p.project_id) own.set(p.project_id, (own.get(p.project_id) ?? 0) + 1);
    }
    const total = new Map<string, number>();
    const sum = (id: string, seen: Set<string>): number => {
      if (total.has(id)) return total.get(id)!;
      if (seen.has(id)) return 0; // defensive: a cycle in parent_id
      seen.add(id);
      let n = own.get(id) ?? 0;
      for (const c of projects) if (c.parent_id === id) n += sum(c.id, seen);
      total.set(id, n);
      return n;
    };
    for (const pr of projects) sum(pr.id, new Set());
    return { own, total };
  }, [papers, projects]);

  return (
    <div className="h-full overflow-y-auto bg-bg-primary">
      <div className="max-w-2xl mx-auto px-10 py-12">

        {/* Title */}
        <h1 className="text-subtitle font-semibold text-text-primary mb-8">
          HYJI — Highlight Your Journey of Insights
        </h1>

        {/* Quick actions */}
        <div className="flex gap-3 mb-10 flex-wrap">
          <QuickAction icon="📄" label="Import PDF" onClick={onImportPdf} />
          <QuickAction icon="📋" label="Smart Paste" onClick={onSmartPaste} />
          {creatingProject ? (
            <div className="flex items-center gap-2 px-4 py-3 rounded-[10px] border border-accent/50 bg-bg-tertiary">
              <span className="text-title">📁</span>
              <input
                ref={inputRef}
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={handleProjectKeyDown}
                onBlur={handleCreateProject}
                placeholder="Project name…"
                className="bg-transparent text-small text-text-primary outline-none w-28 placeholder:text-text-tertiary selectable"
              />
            </div>
          ) : (
            <QuickAction icon="📁" label="New Project" onClick={handleNewProjectClick} />
          )}
        </div>

        {/* Stats */}
        {papers.length > 0 && (
          <section className="mb-10">
            <SectionHeader>Overview</SectionHeader>
            <div className="grid grid-cols-5 gap-2 mt-3">
              <StatCard label="Total" value={papers.length} />
              <StatCard label="★ Noted" value={noted} accent={LEVEL_COLOR.Noted} />
              <StatCard label="★★ Relevant" value={relevant} accent={LEVEL_COLOR.Relevant} />
              <StatCard label="★★★ Core" value={core} accent={LEVEL_COLOR.Core} />
              <StatCard label="⚑ Revisit" value={revisit} accent={REVISIT_COLOR} />
            </div>
          </section>
        )}

        {/* Recent papers */}
        {recentPapers.length > 0 && (
          <section className="mb-10">
            <SectionHeader>Recent Papers</SectionHeader>
            <div className="flex flex-col gap-1.5 mt-3">
              {recentPapers.map((paper) => (
                <RecentPaperCard
                  key={paper.id}
                  paper={paper}
                  onClick={() => setActivePaper(paper.id)}
                />
              ))}
            </div>
          </section>
        )}

        {/* Projects — the same folder hierarchy as the sidebar / "Move to"
            menu: each level indented under a guide line (3.3). */}
        {projects.length > 0 && (
          <section className="mb-10">
            <SectionHeader>Projects</SectionHeader>
            <div className="mt-3 rounded-[10px] border border-border bg-bg-secondary py-1.5">
              <ProjectTreeLevel
                projects={projects}
                parentId={null}
                depth={0}
                counts={folderCounts}
                onPick={handleProjectClick}
              />
            </div>
          </section>
        )}

        {/* Getting Started — shown only when no papers exist yet */}
        {papers.length === 0 && (
          <section className="mb-10">
            <SectionHeader>Getting Started</SectionHeader>
            <div className="grid grid-cols-3 gap-3 mt-3">
              <StartStep
                num={1}
                icon="📁"
                title="Create a project"
                description="Organize papers by topic or reading list. Optional — you can import without a project."
                actionLabel="New Project"
                onAction={handleNewProjectClick}
              />
              <StartStep
                num={2}
                icon="📄"
                title="Import a PDF"
                description="Drag a PDF onto the window, or press Ctrl+O to browse. Metadata is extracted automatically."
                actionLabel="Import PDF"
                onAction={onImportPdf}
              />
              <StartStep
                num={3}
                icon="📋"
                title="Paste BibTeX / arXiv ID"
                description="Have a citation or arXiv ID? Press Ctrl+N to parse it and pre-fill all fields."
                actionLabel="Smart Paste"
                onAction={onSmartPaste}
              />
            </div>
            <div className="mt-5 px-4 py-3 rounded-[8px] bg-bg-secondary border border-border">
              <p className="text-small text-text-tertiary leading-relaxed">
                <span className="text-text-secondary font-medium">Keyboard shortcuts: </span>
                <span className="font-mono text-accent">Ctrl+O</span> Import PDF &nbsp;·&nbsp;
                <span className="font-mono text-accent">Ctrl+N</span> Smart Paste &nbsp;·&nbsp;
                <span className="font-mono text-accent">Ctrl+F</span> Find in PDF &nbsp;·&nbsp;
                <span className="font-mono text-accent">Ctrl+B</span> Toggle sidebar &nbsp;·&nbsp;
                <span className="font-mono text-accent">Ctrl+J</span> Toggle tracker
              </p>
            </div>
          </section>
        )}

      </div>
    </div>
  );
}

function ProjectTreeLevel({
  projects,
  parentId,
  depth,
  counts,
  onPick,
}: {
  projects: Project[];
  parentId: string | null;
  depth: number;
  counts: { own: Map<string, number>; total: Map<string, number> };
  onPick: (projectId: string) => void;
}) {
  const children = projects
    .filter((p) => p.parent_id === parentId)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
  if (children.length === 0) return null;
  return (
    <div className={depth > 0 ? "ml-[22px] border-l border-border/70" : ""}>
      {children.map((p) => {
        const own = counts.own.get(p.id) ?? 0;
        const total = counts.total.get(p.id) ?? 0;
        const hasChildren = projects.some((c) => c.parent_id === p.id);
        return (
          <Fragment key={p.id}>
            <button
              onClick={() => onPick(p.id)}
              className="w-full text-left pr-4 py-1 flex items-center gap-2 text-small text-text-secondary hover:text-text-primary hover:bg-bg-tertiary transition-colors"
              style={{ paddingLeft: depth === 0 ? 14 : 10 }}
              title={
                hasChildren
                  ? `${total} paper${total === 1 ? "" : "s"} including subfolders (${own} directly in this folder)`
                  : `${own} paper${own === 1 ? "" : "s"}`
              }
            >
              <span className="text-section flex-shrink-0">📁</span>
              <span className="truncate flex-1 min-w-0">{p.name}</span>
              {total > 0 && (
                <span className="text-caption text-text-tertiary flex-shrink-0 tabular-nums">{total}</span>
              )}
            </button>
            <ProjectTreeLevel
              projects={projects}
              parentId={p.id}
              depth={depth + 1}
              counts={counts}
              onPick={onPick}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-small font-bold uppercase tracking-wider text-text-tertiary">
      {children}
    </div>
  );
}

function QuickAction({
  icon,
  label,
  onClick,
}: {
  icon: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col items-center gap-1.5 px-5 py-3 rounded-[10px] border border-border bg-bg-secondary hover:border-accent/40 hover:bg-bg-tertiary transition-colors duration-150 text-text-secondary hover:text-text-primary"
    >
      <span className="text-subtitle">{icon}</span>
      <span className="text-small font-medium">{label}</span>
    </button>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 px-3 py-3 rounded-[8px] bg-bg-secondary border border-border">
      <span
        className="text-subtitle font-semibold leading-none"
        style={{ color: accent ?? "var(--text-primary)" }}
      >
        {value}
      </span>
      <span className="text-caption text-text-tertiary font-medium">{label}</span>
    </div>
  );
}

function StartStep({
  num,
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  num: number;
  icon: string;
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 px-4 py-4 rounded-[10px] border border-border bg-bg-secondary">
      <div className="flex items-center gap-2">
        <span className="text-caption font-bold text-text-tertiary bg-bg-tertiary rounded-full w-5 h-5 flex items-center justify-center shrink-0">
          {num}
        </span>
        <span className="text-title">{icon}</span>
        <span className="text-body font-semibold text-text-primary">{title}</span>
      </div>
      <p className="text-small text-text-tertiary leading-relaxed">{description}</p>
      <button
        onClick={onAction}
        className="mt-auto self-start text-small font-medium text-accent hover:opacity-80 transition-opacity"
      >
        {actionLabel} →
      </button>
    </div>
  );
}

function RecentPaperCard({
  paper,
  onClick,
}: {
  paper: Paper;
  onClick: () => void;
}) {
  const author = paper.first_author || paper.authors.split(",")[0]?.trim() || "";
  const meta = [author, paper.year, paper.venue].filter(Boolean).join(" · ");

  return (
    <button
      onClick={onClick}
      className="flex items-start gap-3 px-3 py-2.5 rounded-[8px] border border-transparent hover:bg-bg-secondary hover:border-border transition-colors text-left w-full group"
    >
      <div className="flex-1 min-w-0">
        <div className="text-body font-medium text-text-primary truncate group-hover:text-accent transition-colors">
          {paper.title}
        </div>
        {meta && (
          <div className="text-small text-text-tertiary mt-0.5 truncate">{meta}</div>
        )}
      </div>
      <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
        {!!paper.revisit && <RevisitBadge compact />}
        <LevelBadge level={paper.level} />
        <span className="text-caption text-text-tertiary">{paper.date_read}</span>
      </div>
    </button>
  );
}
