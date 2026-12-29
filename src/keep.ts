// Keeps the work on this device, in IndexedDB: signing in leaves the page, and a phone closes pages at will.

let open: Promise<IDBDatabase> | undefined;
const db = () =>
  (open ??= new Promise((ok, fail) => {
    const r = indexedDB.open("instract", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("work");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  }));
async function run<T>(mode: IDBTransactionMode, what: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const tx = (await db()).transaction("work", mode);
  const r = what(tx.objectStore("work"));
  return new Promise((ok, fail) => {
    tx.oncomplete = () => ok(r.result);
    tx.onabort = () => fail(tx.error);
  });
}
/** False: there is no room, or the browser refuses. The work goes on without it. */
export const keep = (key: string, value: unknown) => run("readwrite", (s) => s.put(value, key)).then(() => true, () => false);
export const kept = <T>(key: string) => run("readonly", (s) => s.get(key) as IDBRequest<T | undefined>).catch(() => undefined);
export const forget = () => run("readwrite", (s) => s.clear()).catch(() => {});
