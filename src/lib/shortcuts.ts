/**
 * Keyboard shortcuts → menu ids. Keys and menu clicks take the same route
 * (App.tsx runAction), so they cannot behave differently.
 */
const CTRL: Record<string, string> = {
  p: "print-pdf",
  w: "close-tab",
  d: "pdf-dark-mode",
  l: "focus-mode",
  f: "find-pdf",
  n: "smart-paste",
  o: "import-pdf",
  h: "dashboard",
  g: "keyword-graph",
  b: "toggle-sidebar",
  j: "toggle-tracker",
  m: "expand-metadata",
  "=": "zoom-in",
  "+": "zoom-in",
  "-": "zoom-out",
  "0": "fit-width",
  "/": "shortcuts",
};
const CTRL_SHIFT: Record<string, string> = {
  f: "find-paper",
  s: "selection-mode",
  n: "new-project",
  "+": "zoom-in",
};

/** The letter on the key: independent of Caps Lock, and of an IME that
 *  reports "Process" or a Hangul letter instead of it. */
function keyOf(e: KeyboardEvent): string {
  const key = e.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  const letter = /^Key([A-Z])$/.exec(e.code);
  return letter ? letter[1].toLowerCase() : key;
}

export function shortcutAction(e: KeyboardEvent): string | null {
  if (!e.ctrlKey || e.altKey || e.metaKey) return null; // AltGr = Ctrl+Alt
  return (e.shiftKey ? CTRL_SHIFT : CTRL)[keyOf(e)] ?? null;
}

/** WebView2's own keys that would reload the app or open the browser's find bar. */
export function isBrowserKey(e: KeyboardEvent): boolean {
  return e.key === "F5" || e.key === "F3" || (e.ctrlKey && !e.altKey && keyOf(e) === "r");
}
