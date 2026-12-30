import { useEffect, useRef } from "react";
import type { NoteLink } from "../../types";
import {
  getSelection, insertLines, linksOf, markEmpty, parsePasted, parseValue, readBullets, removeRange,
  rowsOf, samePos, serialize, setSelection, splitAt, writeBullets,
  type Bullet, type Edit, type Pos, type Snapshot,
} from "../../lib/bulletDom";

interface BulletEditorProps {
  value: string;
  placeholder: string;
  noteLinks: NoteLink[];
  onChange: (value: string) => void;
  /** Links whose bullet moved, merged or disappeared (bullet_index updated). */
  onLinksChange: (links: NoteLink[]) => void;
  onLinkClick: (link: NoteLink) => void;
}

/** Menu Edit → Undo / Redo reach the focused editor through this event. */
export const EDITOR_HISTORY_EVENT = "hyji:editor-history";

const LINK_ZONE = 34; // px at the right edge of a linked bullet: 🔗 then ×
const DELETE_ZONE = 15;
const EMPTY: Bullet = { sub: false, text: "", links: [] };

const linkKey = (links: NoteLink[]) => links.map((l) => `${l.id}@${l.bullet_index}`).sort().join();

/**
 * Bullet list editor. Typing inside one bullet is left to the browser (IME
 * included); everything that changes the list — Enter, joining bullets, paste,
 * edits across bullets, undo — is computed on the model in lib/bulletDom.ts.
 */
export function BulletEditor(props: BulletEditorProps) {
  const { value, noteLinks, placeholder } = props;
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  // What this editor last reported; a prop that differs came from elsewhere.
  const reported = useRef({ value, links: "" });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const undo: Snapshot[] = [];
    const redo: Snapshot[] = [];
    let typingAt = 0; // time of the last keystroke in the current undo step
    let composing = false;
    let breakAfterComposition: "main" | "sub" | null = null;

    const report = () => {
      markEmpty(el);
      const { value: next, links } = serialize(readBullets(el));
      const key = linkKey(links);
      const before = reported.current;
      reported.current = { value: next, links: key };
      if (next !== before.value) latest.current.onChange(next);
      if (key !== before.links) latest.current.onLinksChange(links);
    };

    const snapshot = (): Snapshot => {
      const at = getSelection(el) ?? { start: { row: 0, offset: 0 }, end: { row: 0, offset: 0 } };
      return { bullets: readBullets(el), ...at };
    };
    const remember = (typing = false) => {
      const now = Date.now();
      if (!typing || now - typingAt > 800) {
        undo.push(snapshot());
        if (undo.length > 200) undo.shift();
      }
      typingAt = typing ? now : 0;
      redo.length = 0;
    };
    const travel = (from: Snapshot[], to: Snapshot[]) => {
      const s = from.pop();
      if (!s) return;
      to.push(snapshot());
      typingAt = 0;
      writeBullets(el, s.bullets);
      setSelection(el, s.start, s.end);
      report();
    };
    const history = (dir: "undo" | "redo") => (dir === "undo" ? travel(undo, redo) : travel(redo, undo));

    const apply = (edit: Edit) => {
      writeBullets(el, edit.bullets.length ? edit.bullets : [EMPTY]);
      setSelection(el, edit.caret);
      report();
    };
    /** Drop the selected text, then edit at the caret that is left. */
    const editAtCaret = (fn: (bullets: Bullet[], at: Pos) => Edit) => {
      const sel = getSelection(el);
      if (!sel) return;
      remember();
      const cleared = removeRange(readBullets(el), sel.start, sel.end);
      apply(fn(cleared.bullets, cleared.caret));
    };
    const breakLine = (kind: "main" | "sub") => editAtCaret((b, at) => splitAt(b, at, kind === "sub"));

    const onBeforeInput = (e: InputEvent) => {
      const type = e.inputType;
      if (type === "historyUndo" || type === "historyRedo") {
        e.preventDefault();
        history(type === "historyUndo" ? "undo" : "redo");
        return;
      }
      if (type.startsWith("format") || type === "insertFromDrop" || type === "deleteByDrag") {
        e.preventDefault();
        return;
      }
      if (type === "insertParagraph" || type === "insertLineBreak") {
        e.preventDefault();
        const kind = type === "insertLineBreak" ? "sub" : "main";
        // Enter that also ends a Korean syllable: let the syllable land first.
        if (composing) breakAfterComposition = kind;
        else breakLine(kind);
        return;
      }
      if (type === "insertFromPaste") {
        e.preventDefault(); // handled in onPaste
        return;
      }

      const sel = getSelection(el);
      if (!sel) return;
      const { start, end } = sel;
      if (start.row !== end.row) {
        // Left alone, the browser would merge the blocks its own way.
        if (type.startsWith("delete")) {
          e.preventDefault();
          editAtCaret((bullets, caret) => ({ bullets, caret }));
        } else if (type === "insertText" || type === "insertReplacementText") {
          e.preventDefault();
          const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
          editAtCaret((b, at) => insertLines(b, at, [{ ...EMPTY, text }]));
        }
        return;
      }
      if (type.startsWith("delete") && samePos(start, end)) {
        const bullets = readBullets(el);
        const back = type.endsWith("Backward");
        if (back && start.offset === 0) {
          e.preventDefault();
          if (start.row > 0) {
            remember();
            apply(joinWithPrevious(bullets, start.row));
          } else if (bullets[0]?.sub) {
            remember();
            apply({ bullets: [{ ...bullets[0], sub: false }, ...bullets.slice(1)], caret: start });
          }
          return;
        }
        if (type.endsWith("Forward") && start.offset >= (bullets[start.row]?.text.length ?? 0)) {
          e.preventDefault();
          if (start.row < bullets.length - 1) {
            remember();
            apply(joinWithPrevious(bullets, start.row + 1));
          }
          return;
        }
      }
      if (!composing) remember(true);
    };

    const onInput = () => {
      // Emptying the editor can remove the last block; typing needs one.
      const rows = rowsOf(el);
      if (rows.length === 0 || rows.some((r) => !r.dataset.bullet) || el.childNodes.length !== rows.length) {
        if (!composing) {
          const text = el.textContent ?? "";
          const caret = getSelection(el)?.start;
          const bullets = rows.length && rows.every((r) => r.dataset.bullet) ? readBullets(el) : [{ ...EMPTY, text }];
          writeBullets(el, bullets);
          setSelection(el, caret ?? { row: 0, offset: text.length });
        }
      }
      if (composing) markEmpty(el);
      else report();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.ctrlKey && !e.altKey && (key === "z" || key === "y")) {
        e.preventDefault();
        if (!composing) history(key === "y" || e.shiftKey ? "redo" : "undo");
        return;
      }
      // 229 = the IME is about to compose. A composition can't be redirected,
      // so a selection across bullets is removed before it starts.
      if (e.keyCode === 229 && !composing) {
        const sel = getSelection(el);
        if (sel && sel.start.row !== sel.end.row) editAtCaret((bullets, caret) => ({ bullets, caret }));
      }
    };

    const onCompositionStart = () => {
      remember(true);
      composing = true;
    };
    const onCompositionEnd = () => {
      composing = false;
      typingAt = Date.now();
      onInput();
      if (breakAfterComposition) {
        const kind = breakAfterComposition;
        breakAfterComposition = null;
        breakLine(kind);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault();
      const text = (e.clipboardData?.getData("text/plain") ?? "").replace(/\s+$/, "");
      if (!text) return;
      const lines = parsePasted(text).filter((b) => b.text.trim());
      editAtCaret((b, at) => insertLines(b, at, lines));
    };
    const onCopy = (e: ClipboardEvent) => {
      const sel = getSelection(el);
      if (!sel || samePos(sel.start, sel.end)) return;
      e.preventDefault();
      const text = readBullets(el)
        .slice(sel.start.row, sel.end.row + 1)
        .map((b, i, all) => {
          const to = i === all.length - 1 ? sel.end.offset : b.text.length;
          const from = i === 0 ? sel.start.offset : 0;
          return (b.sub && all.length > 1 ? "  " : "") + b.text.slice(from, to);
        })
        .join("\r\n");
      e.clipboardData?.setData("text/plain", text);
      if (e.type === "cut") editAtCaret((bullets, caret) => ({ bullets, caret }));
    };

    const zoneAt = (e: MouseEvent): { row: HTMLElement; del: boolean } | null => {
      const row = (e.target as HTMLElement).closest?.<HTMLElement>("[data-linked]");
      if (!row || !el.contains(row)) return null;
      const fromRight = row.getBoundingClientRect().right - e.clientX;
      return fromRight <= LINK_ZONE ? { row, del: fromRight <= DELETE_ZONE } : null;
    };
    const onMouseMove = (e: MouseEvent) => {
      const zone = zoneAt(e);
      el.style.cursor = zone ? "pointer" : "";
      el.title = zone ? (zone.del ? "Remove this linked bullet" : "Go to annotation in PDF") : "";
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const zone = zoneAt(e);
      if (!zone) return;
      e.preventDefault(); // no caret, no focus change
      if (zone.del) {
        remember();
        const bullets = readBullets(el);
        bullets.splice(rowsOf(el).indexOf(zone.row), 1);
        writeBullets(el, bullets);
        report();
      } else {
        const [link] = linksOf(zone.row);
        if (link) latest.current.onLinkClick(link);
      }
    };

    const onFocus = () => {
      if (el.children.length > 0) return;
      writeBullets(el, [EMPTY]);
      setSelection(el, { row: 0, offset: 0 });
    };
    const onBlur = () => {
      // Bullets left empty are not stored, so don't keep showing them.
      const bullets = readBullets(el);
      if (bullets.some((b) => !b.text.trim())) writeBullets(el, bullets.filter((b) => b.text.trim()));
    };
    const onHistory = (e: Event) => history((e as CustomEvent<"undo" | "redo">).detail);
    const block = (e: Event) => e.preventDefault();

    const listeners: Array<[string, EventListener]> = [
      ["beforeinput", onBeforeInput as EventListener],
      ["input", onInput],
      ["keydown", onKeyDown as EventListener],
      ["compositionstart", onCompositionStart],
      ["compositionend", onCompositionEnd],
      ["paste", onPaste as EventListener],
      ["copy", onCopy as EventListener],
      ["cut", onCopy as EventListener],
      ["mousemove", onMouseMove as EventListener],
      ["mousedown", onMouseDown as EventListener],
      ["focus", onFocus],
      ["blur", onBlur],
      ["dragstart", block],
      [EDITOR_HISTORY_EVENT, onHistory],
    ];
    for (const [type, fn] of listeners) el.addEventListener(type, fn);
    return () => { for (const [type, fn] of listeners) el.removeEventListener(type, fn); };
  }, []);

  // Changes from outside ("Send to…", another paper's data, a restore).
  const links = linkKey(noteLinks);
  const drawn = useRef(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (drawn.current && value === reported.current.value && links === reported.current.links) return;
    drawn.current = true;
    reported.current = { value, links };
    const focused = document.activeElement === el;
    const at = focused ? getSelection(el) : null;
    writeBullets(el, parseValue(value, noteLinks));
    if (focused && el.children.length === 0) writeBullets(el, [EMPTY]);
    if (at) setSelection(el, at.start, at.end);
    // `links` stands in for noteLinks, whose array is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, links]);

  return (
    <div
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={placeholder}
      className="hyji-bullets min-h-[60px] rounded-[8px] px-3 py-2 outline-none border border-transparent focus:border-accent/20 transition-colors selectable text-body text-text-primary bg-bg-tertiary"
    />
  );
}

/** Backspace at a bullet's start / Delete at the previous one's end. */
function joinWithPrevious(bullets: Bullet[], row: number): Edit {
  const prev = bullets[row - 1];
  const cur = bullets[row];
  // Joining into an empty bullet just removes the empty one.
  const joined: Bullet = prev.text
    ? { sub: prev.sub, text: prev.text + cur.text, links: [...prev.links, ...(cur.text ? cur.links : [])] }
    : { ...cur, sub: prev.sub, links: [...prev.links, ...cur.links] };
  return {
    bullets: [...bullets.slice(0, row - 1), joined, ...bullets.slice(row + 1)],
    caret: { row: row - 1, offset: prev.text.length },
  };
}
