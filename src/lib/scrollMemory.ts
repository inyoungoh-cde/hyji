// Per-file scroll memory so switching viewer tabs returns to the position
// the user was reading. Session-scoped by design (not persisted).
export const scrollMemory = new Map<string, number>();

/** The file is the same one under a new path — keep its reading position. */
export function moveScrollMemory(from: string, to: string): void {
  const top = scrollMemory.get(from);
  if (top != null) scrollMemory.set(to, top);
}
