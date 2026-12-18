import { DATABASE_NAME, STUDY_TABLES } from "../shared/names.ts";
import { UPGRADE_STEPS, type IdbDatabase, type IdbTransaction, type UpgradeStep } from "./idb.ts";

// The legacy driver remains a v1 reader for fixtures. Production only opens this schema.
export const STUDY_STEPS: readonly UpgradeStep[] = [
  ...UPGRADE_STEPS,
  (db) => {
    for (const name of STUDY_TABLES) db.createObjectStore(name, { keyPath: "id" });
  },
];

export function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function studyDatabase(factory: IDBFactory) {
  let connection: Promise<IDBDatabase> | undefined;
  function close() {
    void connection?.then(
      (db) => db.close(),
      () => {},
    );
    connection = undefined;
  }
  function open(): Promise<IDBDatabase> {
    if (connection) return connection;
    const pending = new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(DATABASE_NAME, STUDY_STEPS.length);
      function forget() {
        if (connection === pending) connection = undefined;
      }
      r.onblocked = () => {
        forget();
        reject(new Error("Blocked"));
      };
      r.onerror = () => {
        forget();
        reject(r.error);
      };
      r.onupgradeneeded = (e) => {
        if (connection !== pending) return r.transaction!.abort();
        for (const step of STUDY_STEPS.slice(e.oldVersion)) step(r.result as IdbDatabase, r.transaction as IdbTransaction);
      };
      r.onsuccess = () => {
        const db = r.result;
        if (connection !== pending) return db.close();
        db.onclose = forget;
        db.onversionchange = () => {
          db.close();
          forget();
        };
        resolve(db);
      };
    });
    connection = pending;
    return pending;
  }
  // Only await requests from this transaction inside run. Crypto and storage.local must stay outside.
  async function tx<T>(names: readonly string[], write: boolean, run: (table: (name: string) => IDBObjectStore) => Promise<T>): Promise<T> {
    let t: IDBTransaction;
    try {
      t = (await open()).transaction([...names], write ? "readwrite" : "readonly", { durability: write ? "strict" : "default" });
    } catch (e) {
      close();
      throw e;
    }
    const end = new Promise<void>((resolve, reject) => {
      t.oncomplete = () => resolve();
      t.onabort = () => reject(t.error ?? new Error("Aborted"));
    });
    try {
      const result = await run((name) => t.objectStore(name));
      await end;
      return result;
    } catch (e) {
      try {
        t.abort();
      } catch {}
      await end.catch(() => {});
      throw e;
    }
  }
  return { close, tx };
}
