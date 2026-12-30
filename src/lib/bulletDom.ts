import type { NoteLink } from "../types";

/**
 * DOM model of the bullet editor: the container holds one
 * `<div data-bullet="main|sub">` per bullet with nothing but its text inside.
 * The dot and the 🔗 × controls are CSS pseudo-elements (globals.css), so the
 * caret can never land in them and they can never be typed over.
 */
export interface Bullet {
  sub: boolean;
  text: string;
  links: NoteLink[];
}

/** Caret position: which bullet, how many characters in. */
export interface Pos {
  row: number;
  offset: number;
}

export interface Snapshot {
  bullets: Bullet[];
  start: Pos;
  end: Pos;
}

const rowLinks = new WeakMap<HTMLElement, NoteLink[]>();

export const linksOf = (row: HTMLElement): NoteLink[] => rowLinks.get(row) ?? [];

function setLinks(row: HTMLElement, links: NoteLink[]) {
  rowLinks.set(row, links);
  row.toggleAttribute("data-linked", links.length > 0);
}

function setText(row: HTMLElement, text: string) {
  // An empty block needs a <br> to have a line for the caret to stand on.
  row.replaceChildren(text ? document.createTextNode(text) : document.createElement("br"));
}

export function makeRow(b: Bullet): HTMLDivElement {
  const row = document.createElement("div");
  row.dataset.bullet = b.sub ? "sub" : "main";
  setText(row, b.text);
  setLinks(row, b.links);
  return row;
}

export const rowsOf = (el: HTMLElement) => Array.from(el.children) as HTMLElement[];

const textOf = (row: HTMLElement) => (row.textContent ?? "").replace(/\u00A0/g, " ");

export const readBullets = (el: HTMLElement): Bullet[] =>
  rowsOf(el).map((row) => ({ sub: row.dataset.bullet === "sub", text: textOf(row), links: linksOf(row) }));

export function writeBullets(el: HTMLElement, bullets: Bullet[]) {
  el.replaceChildren(...bullets.map(makeRow));
  markEmpty(el);
}

export function markEmpty(el: HTMLElement) {
  el.toggleAttribute("data-empty", el.children.length <= 1 && !el.textContent);
}

// ── Stored text: one line per bullet, two leading spaces = sub-bullet ──

export function parseValue(value: string, links: NoteLink[]): Bullet[] {
  return value
    .split("\n")
    .map((line, i) => ({
      sub: line.startsWith("  "),
      text: line.trim(),
      links: links.filter((l) => Number(l.bullet_index) === i),
    }))
    .filter((b) => b.text);
}

/** Empty bullets are not stored, so a link's index always counts real lines. */
export function serialize(bullets: Bullet[]): { value: string; links: NoteLink[] } {
  const kept = bullets.filter((b) => b.text.trim());
  return {
    value: kept.map((b) => (b.sub ? "  " : "") + b.text.trim()).join("\n"),
    links: kept.flatMap((b, i) => b.links.map((l) => ({ ...l, bullet_index: i }))),
  };
}

/** Pasted text → bullets: any list marker becomes ours, indentation → sub. */
export function parsePasted(text: string): Bullet[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => ({
      sub: /^(\t| {2,}|\s*[◦○▪])/.test(line),
      text: line.replace(/^\s*[•◦○▪‣]\s*/, "").replace(/\s+/g, " "),
      links: [],
    }));
}

// ── Caret ──

function toPos(el: HTMLElement, node: Node, offset: number): Pos {
  const rows = rowsOf(el);
  if (node === el) {
    const last = rows.length - 1;
    return offset <= last ? { row: offset, offset: 0 } : { row: Math.max(0, last), offset: last < 0 ? 0 : textOf(rows[last]).length };
  }
  const row = rows.findIndex((r) => r.contains(node));
  if (row < 0) return { row: 0, offset: 0 };
  const range = document.createRange();
  range.setStart(rows[row], 0);
  range.setEnd(node, offset);
  return { row, offset: range.toString().length };
}

export function getSelection(el: HTMLElement): { start: Pos; end: Pos } | null {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
  return { start: toPos(el, r.startContainer, r.startOffset), end: toPos(el, r.endContainer, r.endOffset) };
}

function toDom(el: HTMLElement, pos: Pos): [Node, number] {
  const rows = rowsOf(el);
  const row = rows[Math.min(pos.row, rows.length - 1)];
  if (!row) return [el, 0];
  let left = pos.offset;
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  while (walker.nextNode()) {
    last = walker.currentNode as Text;
    if (left <= last.length) return [last, left];
    left -= last.length;
  }
  return last ? [last, last.length] : [row, 0];
}

export function setSelection(el: HTMLElement, start: Pos, end: Pos = start) {
  const range = document.createRange();
  range.setStart(...toDom(el, start));
  range.setEnd(...toDom(el, end));
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  rowsOf(el)[end.row]?.scrollIntoView({ block: "nearest" });
}

export const samePos = (a: Pos, b: Pos) => a.row === b.row && a.offset === b.offset;

// ── Edits (pure) — each returns the new bullets and where the caret goes ──

export interface Edit {
  bullets: Bullet[];
  caret: Pos;
}

/** Remove start..end. Bullets joined by it become one, keeping both's links. */
export function removeRange(bullets: Bullet[], start: Pos, end: Pos): Edit {
  if (samePos(start, end)) return { bullets, caret: start };
  const first = bullets[start.row];
  const last = bullets[end.row];
  if (!first || !last) return { bullets, caret: start };
  const joined: Bullet = {
    sub: first.sub,
    text: first.text.slice(0, start.offset) + last.text.slice(end.offset),
    links: first === last ? first.links : [
      ...first.links,
      // A bullet selected to its very end is gone, and its link with it.
      ...(end.offset < last.text.length ? last.links : []),
    ],
  };
  return { bullets: [...bullets.slice(0, start.row), joined, ...bullets.slice(end.row + 1)], caret: start };
}

/** Enter / Shift+Enter: the text after the caret moves into the new bullet. */
export function splitAt(bullets: Bullet[], at: Pos, sub: boolean): Edit {
  const cur = bullets[at.row] ?? { sub: false, text: "", links: [] };
  const head = cur.text.slice(0, at.offset);
  const tail = cur.text.slice(at.offset).trimStart();
  // The link belongs to the sentence sent from the PDF: it stays with the
  // first part, unless the whole text moves down.
  const moves = !head.trim() && !!tail;
  return {
    bullets: [
      ...bullets.slice(0, at.row),
      { ...cur, text: head, links: moves ? [] : cur.links },
      { sub, text: tail, links: moves ? cur.links : [] },
      ...bullets.slice(at.row + 1),
    ],
    caret: { row: at.row + 1, offset: 0 },
  };
}

export function insertLines(bullets: Bullet[], at: Pos, lines: Bullet[]): Edit {
  if (lines.length === 0) return { bullets, caret: at };
  const cur = bullets[at.row] ?? { sub: false, text: "", links: [] };
  const head = cur.text.slice(0, at.offset);
  const tail = cur.text.slice(at.offset);
  const [first, ...rest] = lines;
  const out: Bullet[] = [
    { sub: cur.text ? cur.sub : cur.sub || first.sub, text: head + first.text, links: cur.links },
    ...rest,
  ];
  const last = out[out.length - 1];
  const caret = { row: at.row + out.length - 1, offset: last.text.length };
  out[out.length - 1] = { ...last, text: last.text + tail };
  return { bullets: [...bullets.slice(0, at.row), ...out, ...bullets.slice(at.row + 1)], caret };
}
