/**
 * Serializes writes to the library DB. tauri-plugin-sql hands every execute()
 * to a pooled connection, so two un-awaited UPDATEs (two keystrokes) can land
 * in the wrong order and leave the older text in the DB.
 */
let tail: Promise<unknown> = Promise.resolve();

export function enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn);
  tail = run.catch(() => undefined);
  return run;
}

/** Resolves once everything queued so far is in the DB. */
export function writesSettled(): Promise<void> {
  return enqueueWrite(async () => undefined);
}

/** Same shape as the schema's lower(hex(randomblob(8))). Generated here so a
 *  create returns exactly its own row — "latest by created_at" is ambiguous
 *  within one second. */
export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
}
