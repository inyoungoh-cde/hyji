import { useRef, useState, useCallback, useEffect } from "react";

/** Farthest a paper row travels sideways while being swiped (px). */
export const SWIPE_MAX = 112;

export type DragItem = { kind: "paper" | "project"; id: string };

/** Where a drop would land, as shown on a row: a line above/below it, or the
 *  row itself highlighted ("into" a folder / Unassigned / top level). */
export type DropZone = "before" | "after" | "into";
export interface DropHint {
  kind: "paper" | "project" | "unassigned" | "top";
  id: string | null;
  zone: DropZone;
}

/** A horizontal swipe in progress: dx < 0 = left (delete), dx > 0 = right. */
export interface PaperSwipe {
  paperId: string;
  dx: number;
}

const EDGE = 28;      // px from the list's top/bottom edge where auto-scroll starts
const SCROLL_STEP = 10;

// One mousedown, two gestures (3.5 generalises the 2.7 paper drag to folders):
// mostly vertical → pick the row up and drop it before/after/into another
// row; mostly horizontal on a paper → swipe it (delete / revisit shortcut).
export function useTreeDrag(opts: {
  onDrop: (item: DragItem, hint: DropHint) => void;
  onSwipeEnd: (paperId: string, dx: number) => void;
  scrollRef: React.RefObject<HTMLElement | null>;
}) {
  const [dragging, setDragging] = useState<DragItem | null>(null);
  const [hint, setHintState] = useState<DropHint | null>(null);
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number } | null>(null);
  const [swipe, setSwipe] = useState<PaperSwipe | null>(null);

  const modeRef = useRef<"none" | "drag" | "swipe">("none");
  const draggingRef = useRef<DragItem | null>(null);
  const hintRef = useRef<DropHint | null>(null);
  const startX = useRef(0);
  const startY = useRef(0);
  const pointerY = useRef(0);
  const gestureRef = useRef(false);
  const scrollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const clampDx = (dx: number) => Math.max(-SWIPE_MAX, Math.min(SWIPE_MAX, dx));

  const stopAutoScroll = () => {
    if (scrollTimer.current) clearInterval(scrollTimer.current);
    scrollTimer.current = null;
  };
  useEffect(() => stopAutoScroll, []);

  const onItemMouseDown = useCallback((e: React.MouseEvent, item: DragItem) => {
    if (e.button !== 0) return;
    e.stopPropagation();

    modeRef.current = "none";
    hintRef.current = null;
    startX.current = e.clientX;
    startY.current = e.clientY;
    gestureRef.current = false;

    const onMouseMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX.current;
      const dy = ev.clientY - startY.current;
      pointerY.current = ev.clientY;
      if (modeRef.current === "none") {
        if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        modeRef.current = item.kind === "paper" && Math.abs(dx) > Math.abs(dy) ? "swipe" : "drag";
        gestureRef.current = true;
        document.body.style.userSelect = "none";
        if (modeRef.current === "drag") {
          draggingRef.current = item;
          setDragging(item);
          document.body.style.cursor = "grabbing";
          scrollTimer.current = setInterval(() => {
            const el = optsRef.current.scrollRef.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            const y = pointerY.current;
            if (y < r.top + EDGE && y > r.top - 40) el.scrollTop -= SCROLL_STEP;
            else if (y > r.bottom - EDGE && y < r.bottom + 40) el.scrollTop += SCROLL_STEP;
          }, 16);
        } else {
          document.body.style.cursor = "ew-resize";
        }
      }
      if (modeRef.current === "drag") {
        setGhostPos({ x: ev.clientX + 14, y: ev.clientY + 4 });
      } else {
        setSwipe({ paperId: item.id, dx: clampDx(dx) });
      }
    };

    const onMouseUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      stopAutoScroll();

      const mode = modeRef.current;
      const target = hintRef.current;
      modeRef.current = "none";
      hintRef.current = null;
      draggingRef.current = null;
      setDragging(null);
      setHintState(null);
      setGhostPos(null);
      setSwipe(null);

      if (mode === "drag" && target) {
        optsRef.current.onDrop(item, target);
      } else if (mode === "swipe") {
        optsRef.current.onSwipeEnd(item.id, clampDx(ev.clientX - startX.current));
      }
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  }, []);

  /** Rows report the drop they would receive while the pointer is over them
   *  (null = not a valid target). Ignored unless a drag is in progress. */
  const setHint = useCallback((next: DropHint | null) => {
    if (modeRef.current !== "drag") return;
    const cur = hintRef.current;
    if (cur === next || (cur && next && cur.kind === next.kind && cur.id === next.id && cur.zone === next.zone)) return;
    hintRef.current = next;
    setHintState(next);
  }, []);

  /** True once after a drag/swipe gesture — the click the browser fires
   *  right after it must not count as "open / select this row". */
  const consumeGestureClick = useCallback(() => {
    const g = gestureRef.current;
    gestureRef.current = false;
    return g;
  }, []);

  return { dragging, draggingRef, hint, ghostPos, swipe, onItemMouseDown, setHint, consumeGestureClick };
}
