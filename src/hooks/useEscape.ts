import { useEffect, useRef } from "react";

/**
 * One Escape press closes one thing: whatever opened last. Every dismissable
 * surface (Focus Mode, menus, dialogs, select mode) registers here instead of
 * listening on its own — separate listeners all fired on the same key, so
 * closing a memo also threw the reader out of Focus Mode.
 *
 * Inputs that use Escape themselves (inline rename, search box) call
 * preventDefault() and are never seen here.
 */
interface Layer {
  /** Return false to pass the key on to the layer below. */
  close: () => void | false;
  modal: boolean;
}
const layers: Layer[] = [];

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
  for (let i = layers.length - 1; i >= 0; i--) {
    if (layers[i].close() !== false) {
      e.preventDefault();
      return;
    }
  }
}

/** A dialog is open: app shortcuts must not act on what is behind it. */
export const isModalOpen = () => layers.some((l) => l.modal);

export function useEscape(active: boolean, close: Layer["close"], modal = false): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!active) return;
    const layer: Layer = { close: () => latest.current(), modal };
    if (layers.length === 0) document.addEventListener("keydown", onKeyDown);
    layers.push(layer);
    // Keys must not go on into a field behind the dialog (dialogs are `fixed`
    // overlays; one that focused its own field keeps it).
    const focused = document.activeElement;
    if (modal && focused instanceof HTMLElement && !focused.closest(".fixed")) focused.blur();
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      if (layers.length === 0) document.removeEventListener("keydown", onKeyDown);
    };
  }, [active, modal]);
}
