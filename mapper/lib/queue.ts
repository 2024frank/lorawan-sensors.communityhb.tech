// Positions wait here (IndexedDB) until the server has them, so a phone that
// loses its connection, or a page that reloads, does not lose part of a walk.
import { api, ApiError, type Fix } from "./api";
type Row = Fix & { walk: string };
let opening: Promise<IDBDatabase> | null = null;
function open() {
  return opening ??= new Promise((ok, no) => {
    const r = indexedDB.open("signal-mapper", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("track", { keyPath: ["walk", "t"] });
    r.onsuccess = () => ok(r.result); r.onerror = () => { opening = null; no(r.error); };
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction("track", mode), r = fn(t.objectStore("track"));
    t.oncomplete = () => ok(r ? r.result : undefined); t.onerror = t.onabort = () => no(t.error);
  });
}
export const add = (walk: string, f: Fix) => tx("readwrite", s => s.put({ ...f, walk }));
export const waiting = async () => await tx<number>("readonly", s => s.count()) ?? 0;

let busy: Promise<void> | null = null;
/** Sends everything that is waiting. Leaves it in place if the server can't be reached. */
export function flush(): Promise<void> {
  return busy ??= (async () => {
    for (;;) {
      const rows = await tx<Row[]>("readonly", s => s.getAll(undefined, 400)) ?? [];
      if (!rows.length) return;
      const walk = rows[0].walk, batch = rows.filter(r => r.walk === walk);
      try { await api.track(walk, batch.map(({ walk: _w, ...f }) => f)); }
      catch (e) {
        // Keep them when offline, signed out or the server is unwell. Drop them
        // only when the walk was deleted or belongs to someone else.
        if (!(e instanceof ApiError) || ![403, 404].includes(e.status)) throw e;
      }
      await tx("readwrite", s => { batch.forEach(r => s.delete([r.walk, r.t])); });
    }
  })().finally(() => { busy = null; });
}
