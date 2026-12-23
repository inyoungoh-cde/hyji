export interface MemoPeekProps {
  text: string;
  color: string;
  /** Union of the memo's marked text on the hovered page, client px. */
  anchor: { left: number; top: number; right: number; bottom: number };
  /** PDF dark mode: light card against the darkened page (as CitePreview). */
  inverted?: boolean;
}

const CARD_W = 340;
const GAP = 6;

/**
 * Hover card over a memo's marked text (3.5): the note is readable where it
 * was written instead of only behind the 📝 margin icon. Read-only; a click
 * on the marked text opens the editor.
 */
export function MemoPeek({ text, color, anchor, inverted = false }: MemoPeekProps) {
  const below = anchor.bottom + GAP + 120 < window.innerHeight;
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - CARD_W - 8));
  const pos: React.CSSProperties = below
    ? { left, top: anchor.bottom + GAP }
    : { left, bottom: window.innerHeight - anchor.top + GAP };
  const card = inverted
    ? "border-[#d0d7de] bg-[#f6f8fa] text-[#1f2328] shadow-[0_8px_24px_rgba(0,0,0,0.55)]"
    : "border-border bg-bg-secondary text-text-primary shadow-[0_8px_24px_rgba(0,0,0,0.45)]";
  const hint = inverted ? "text-[#6e7781]" : "text-text-tertiary";
  const empty = !text.trim();

  return (
    <div
      className={`fixed z-[60] pointer-events-none rounded-[10px] border ${card} px-3.5 py-2.5 animate-[hyji-fade-in_120ms_ease-out]`}
      style={{ ...pos, width: "max-content", minWidth: 160, maxWidth: `min(${CARD_W}px, calc(100vw - 16px))`, borderLeft: `3px solid ${color}` }}
      role="tooltip"
    >
      <div className={`text-body whitespace-pre-wrap break-words line-clamp-[8] ${empty ? hint + " italic" : ""}`}>
        {empty ? "Empty memo" : text}
      </div>
      <div className={`mt-1.5 text-caption ${hint}`}>Click to edit · right-click to delete</div>
    </div>
  );
}
