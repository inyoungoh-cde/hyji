/**
 * A place in a document, independent of zoom: the page at the top of the
 * viewport and how far (in PDF points) its top edge is scrolled past.
 */
export interface ReadingPosition {
  page: number;
  y: number;
}

// Per-file memory so switching viewer tabs returns to the position the user
// was reading, whatever the zoom is by then. Session-scoped by design.
export const scrollMemory = new Map<string, ReadingPosition>();

/** The file is the same one under a new path — keep its reading position. */
export function moveScrollMemory(from: string, to: string): void {
  const pos = scrollMemory.get(from);
  if (pos) scrollMemory.set(to, pos);
}
