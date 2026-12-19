import { createSerialQueue } from "../../core/concurrency.ts";
import { clearance, type Scope, type ClearIntent } from "./clear.ts";
import { type ObjectStoreDriver } from "../../platform/idb.ts";
import { request, studyDatabase } from "../../platform/study-db.ts";
import { isQuotaError, readItem, type StorageArea } from "../../platform/storage.ts";
import {
  DATABASE_NAME,
  RATINGS_STORAGE_KEY,
  STORE_NAMES,
  STUDY_CLEAR,
  STUDY_MARKER,
  STUDY_TABLES,
  TRIAGE_STORAGE_KEY,
  type StoreName,
} from "../../shared/names.ts";
import { catalogFor, kinds, type Catalog } from "./catalog.ts";
import { ensure, type Kind, type Row } from "./cipher.ts";
import { migrate } from "./migration.ts";

export interface PageQuery {
  id?: string;
  video?: string;
  after?: [number, string];
  second?: number;
}
export interface PageRows<T> {
  rows: T[];
  after?: [number, string];
  skipped: number;
  incomplete?: boolean;
}
export interface StudyDriver<T> extends ObjectStoreDriver<T> {
  page(query: PageQuery): Promise<PageRows<T>>;
}
const pauseMigration = false; // Repair build sets this to true. Reads and explicit clears still work.

export function createStudy(factory: IDBFactory, local: StorageArea) {
  const db = studyDatabase(factory);
  const queue = createSerialQueue();
  let catalog: Catalog | undefined;
  let startup = 0;
  let failure = "";
  let pinned = false;
  let checkedRatings: Catalog | undefined;
  let revision = 0;
  let generation = 0;
  let scheduled = false;
  let job: ReturnType<typeof migrate> | undefined;
  const created = Date.now();
  let sorted: { video?: string; rev: number; entries: { key: string; rank: number }[] } | undefined;
  const legacyNotes = new Map<string, Row>();
  const journal = clearance(db, local, factory);
  const pending = journal.pending;
  function invalidate() {
    generation++;
    pinned = false;
    catalog = undefined;
    checkedRatings = undefined;
    job = undefined;
    legacyNotes.clear();
    sorted = undefined;
    db.close();
  }
  function fault(error: unknown) {
    failure = isQuotaError(error) ? "quota" : error instanceof Error && error.message === "Blocked" ? "blocked" : "protected";
  }
  async function open(clearing = false, rescue?: StoreName) {
    const task = await pending();
    if (!clearing && task) ensure(rescue && task.scope !== "all" && task.scope !== rescue);
    if (catalog && !catalog.readOnly && !pinned && (await readItem(local, STUDY_MARKER)) !== catalog.keys.group) {
      pinned = true;
      failure = "protected";
    }
    // 分项删除已在数据库提交而旧本机键仍待删除。仅忽略任务指定的旧键，
    // 保留所有其他来源核对，避免把待清除的旧值重新当成迁移原件。
    const excluded =
      task?.stage === "external"
        ? task.scope === "cache"
          ? TRIAGE_STORAGE_KEY
          : task.scope === "ratings"
            ? RATINGS_STORAGE_KEY
            : undefined
        : undefined;
    if (!catalog) {
      try {
        catalog = await catalogFor(db, local, !journal.conflict() && !task, excluded);
      } catch {
        db.close();
        catalog = await catalogFor(db, local, !journal.conflict() && !task, excluded);
      }
    }
    if (journal.conflict()) {
      pinned = true;
      failure = "unconfirmed";
    }
    if (!pinned && catalog !== checkedRatings && !clearing && !task && !catalog.damaged.has(RATINGS_STORAGE_KEY)) {
      try {
        await catalog.retireRatings();
        checkedRatings = catalog;
      } catch (e) {
        fault(e);
      }
    }
    if (catalog.readOnly) failure = "quota";
    if (catalog.damaged.size) failure = "damaged";
    return catalog;
  }
  function schedule() {
    if (scheduled || pauseMigration || failure || (catalog?.state.phase === "waiting" && startup <= catalog.state.waitingAt)) return;
    scheduled = true;
    setTimeout(
      () =>
        void queue(async () => {
          scheduled = false;
          if (failure || (await pending())) return;
          const c = await open();
          if (failure || pinned || c.damaged.size || (await readItem(local, STUDY_CLEAR)) !== undefined) return;
          if (!job) {
            const g = generation;
            job = migrate(c, startup, () => g === generation);
          }
          if ((await job.next()).done) job = undefined;
          else schedule();
        }).catch(fault),
      12,
    );
  }
  function use<T>(run: (c: Catalog) => Promise<T>, rescue?: StoreName) {
    return queue(async () => {
      try {
        const c = await open(false, rescue);
        if (c.state.phase !== "ready" && !job) schedule();
        return await run(c);
      } catch (error) {
        fault(error);
        throw error;
      }
    });
  }
  const ids = (c: Catalog, k: Kind) => [...new Set([...c.index(k).keys(), ...c.old.get(k)!])];
  function commit(c: Catalog, kind: Kind, put: readonly unknown[], remove: string[]) {
    ensure(!pinned);
    return c.change(kind, put, remove).then(() => {
      revision++;
      if (kind === "notes") for (const key of remove) legacyNotes.delete(key);
    });
  }
  // The legacy byVideo index avoids touching other videos during an upgrade.
  async function videoIds(c: Catalog, k: StoreName, v: string, at?: number) {
    const meta = c.index(k);
    const found = c.related(k, v, at);
    if (c.old.get(k)!.size) {
      const old = await db.tx(
        [k],
        false,
        (t) =>
          new Promise<IDBValidKey[]>((resolve, reject) => {
            const r = t(k).index("byVideo").getAllKeys(v);
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
          }),
      );
      for (const key of old) if (typeof key === "string" && !meta.has(key)) found.push(key);
    }
    return found;
  }
  async function ordered(c: Catalog, q: PageQuery) {
    if (q.second === undefined && sorted && sorted.video === q.video && sorted.rev === revision) return sorted.entries;
    const meta = c.index("notes");
    const keys = q.video ? await videoIds(c, "notes", q.video, q.second) : ids(c, "notes");
    const unseen = keys.filter((id) => !meta.has(id) && !legacyNotes.has(id));
    for (let i = 0; i < unseen.length; i += 100) {
      const rows = await c.originals("notes", unseen.slice(i, i + 100));
      rows.forEach((r, j) => legacyNotes.set(unseen[i + j]!, { atSec: r?.atSec, updatedAt: r?.updatedAt ?? r?.createdAt }));
    }
    const order = keys
      .map((key) => {
        const e = meta.get(key);
        const time = Number(q.video ? (e?.second ?? legacyNotes.get(key)?.atSec) : (e?.time ?? legacyNotes.get(key)?.updatedAt));
        return { key, rank: (q.video ? 1 : -1) * (Number.isFinite(time) ? time : 0) };
      })
      .filter((e) => q.second === undefined || q.second === e.rank)
      .sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    if (q.second === undefined) sorted = { video: q.video, rev: revision, entries: order };
    return order;
  }
  async function page<T>(c: Catalog, q: PageQuery): Promise<PageRows<T>> {
    if (q.id !== undefined) {
      const rows = await c.read("notes", [q.id]);
      return { rows: rows.filter((row) => !q.video || row.video === q.video) as T[], skipped: 0 };
    }
    if (c.damaged.has("notes")) ensure(q.second === undefined);
    const order = await ordered(c, q);
    let start = 0,
      end = order.length;
    if (q.after)
      while (start < end) {
        const mid = (start + end) >>> 1;
        const { key, rank } = order[mid]!;
        if (rank > q.after[0] || (rank === q.after[0] && key > q.after[1])) end = mid;
        else start = mid + 1;
      }
    const slice = order.slice(start, start + 50);
    const last = slice.at(-1);
    const rows = await c.read(
      "notes",
      slice.map((x) => x.key),
      q.second === undefined,
    );
    return {
      rows: rows as T[],
      skipped: slice.length - rows.length,
      incomplete: c.damaged.has("notes"),
      ...(last && order.length > start + 50 ? { after: [last.rank, last.key] as [number, string] } : {}),
    };
  }
  function driver<T>(k: StoreName): StudyDriver<T> {
    async function list(c: Catalog, index?: string, key?: string) {
      ensure(!c.damaged.has(k));
      const keys = index === "byVideo" && key ? await videoIds(c, k, key) : ids(c, k);
      const rows: Row[] = [];
      for (let i = 0; i < keys.length; i += 64) rows.push(...(await c.read(k, keys.slice(i, i + 64))));
      if (index === "byCreated") rows.sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
      return rows as T[];
    }
    return {
      get: (key) => use(async (c) => (await c.read(k, [String(key)]))[0] as T | undefined),
      getAll: () => use((c) => list(c)),
      getAllByIndex: (index, key) => use((c) => list(c, index, key === undefined ? undefined : String(key))),
      keysByIndex: () =>
        use(async (c) => {
          const times = new Map([...c.index(k)].map(([id, e]) => [id, e.time!]));
          for (const key of c.old.get(k)!) if (!times.has(key)) times.set(key, Number((await c.read(k, [key]))[0]?.timestamp));
          return [...times.keys()].sort((a, b) => times.get(a)! - times.get(b)!);
        }),
      clear: () => use((c) => commit(c, k, [], ids(c, k))),
      close: () => db.close(),
      write: ({ put = [], remove = [] } = {}) =>
        put.length || remove.length ? use((c) => commit(c, k, put, remove.map(String))) : Promise.resolve(),
      page: (q) => use((c) => page<T>(c, q), q.second === undefined ? "notes" : undefined),
    };
  }
  async function clear(
    scope: Scope,
    finish: (ticket?: import("../../platform/clear-settings.ts").SettingsTicket) => Promise<void>,
    resume?: ClearIntent,
  ) {
    await queue(async () => {
      let current: Catalog | undefined;
      if (scope !== "all" && resume?.stage !== "external") {
        if (resume && catalog && (pinned || catalog.damaged.size)) await reopen(true);
        current = await open(true);
        ensure(!pinned && !current.damaged.size);
        await current.checkKeys();
      }
      const task = await journal.begin(scope, resume);
      revision++;
      await journal.erase(task, current);
      invalidate();
      await journal.complete(finish);
      failure = "";
      if (scope !== "all") schedule();
    });
  }
  // 只有候选密钥和目录都验过且没有降低可读范围，才释放旧的内存现场。
  async function reopen(recovering = false) {
    if (!recovering && (await pending())) return;
    const previous = catalog;
    generation++;
    job = undefined;
    failure = "";
    db.close();
    if (!previous) return;
    try {
      const candidate = await catalogFor(db, local, false);
      ensure(candidate.keys.group === previous.keys.group && candidate.state.revision === previous.state.revision);
      if ([...candidate.damaged].some((k) => !previous.damaged.has(k))) {
        pinned = true;
        failure = "damaged";
        return;
      }
      catalog = candidate;
      checkedRatings = undefined;
      pinned = false;
      sorted = undefined;
      legacyNotes.clear();
    } catch (error) {
      pinned = true;
      fault(error);
    }
  }
  const area: StorageArea = {
    get: (key) =>
      use(async (c) => {
        ensure(key === RATINGS_STORAGE_KEY || key === TRIAGE_STORAGE_KEY);
        return { [key]: (await c.read(key, [key]))[0] };
      }),
    set: (entries) =>
      use(async (c) => {
        const key = Object.keys(entries)[0];
        ensure(key === RATINGS_STORAGE_KEY || key === TRIAGE_STORAGE_KEY);
        await commit(c, key, [entries[key]], []);
        if (key === RATINGS_STORAGE_KEY) {
          checkedRatings = undefined;
          await c.retireRatings(entries[key]);
          checkedRatings = c;
        }
      }),
    async remove(key) {
      ensure(key === RATINGS_STORAGE_KEY);
      await clear("ratings", async () => {});
    },
  };
  return {
    driver,
    area,
    clear,
    async pending() {
      // 清除还在执行时也能读到意图。等它收尾后再判断是否要续做。
      // 只有外部恢复检查排队，队列内部仍直接读意图，避免等自己。
      if (!(await journal.pending())) return;
      return queue(journal.pending);
    },
    revision: () => revision,
    async autoReadable(video: string) {
      try {
        return await use(async (c) => {
          if (c.missing || c.damaged.size || pinned) return false;
          for (const kind of ["cache", "imports"] as const) await c.read(kind, [video]);
          return true;
        });
      } catch {
        return false;
      }
    },
    async scan(kind: StoreName, keys?: string[], partial = false, legacy = false) {
      const task = await pending();
      if (task) {
        ensure(partial && task.scope !== "all");
        if (task.scope === kind) return [];
      }
      if (legacy) {
        ensure(partial);
        return db.tx([kind], false, async (t) =>
          keys ? Promise.all(keys.map((id) => request(t(kind).get(id)))) : (request(t(kind).getAllKeys()) as Promise<string[]>),
        );
      }
      return use(
        async (c) => {
          if (!partial) ensure(!c.damaged.has(kind));
          return keys ? c.read(kind, keys, partial) : ids(c, kind);
        },
        partial ? kind : undefined,
      );
    },
    incomplete: (kind: StoreName) => journal.excludes(kind) || catalog?.damaged.has(kind) === true,
    async wake(browser = false) {
      if (browser) startup = created;
      await queue(async () => {
        if (browser && catalog) await reopen();
        if (await pending()) return;
        if (
          !catalog &&
          !(await readItem(local, STUDY_MARKER)) &&
          !(await readItem(local, RATINGS_STORAGE_KEY)) &&
          !(await readItem(local, TRIAGE_STORAGE_KEY))
        ) {
          if (!factory?.databases || !(await factory.databases()).some((info) => info.name === DATABASE_NAME)) return;
          // A successful clear leaves empty tables behind. A status read must not recreate the keys.
          const names = [...STORE_NAMES, ...STUDY_TABLES];
          if (
            !(await db.tx(names, false, async (t) => {
              for (const name of names) if (await request(t(name).count())) return true;
              return false;
            }))
          )
            return;
        }
        const c = await open();
        if (c.state.phase !== "ready") schedule();
      }).catch(fault);
    },
    async status(retry = false) {
      if (retry) await queue(reopen);
      const task = await pending();
      if (task) return task.scope === "all" ? "clearing" : "rescue";
      if (journal.conflict() || (await readItem(local, STUDY_CLEAR)) !== undefined) return "unconfirmed";
      await this.wake();
      // Reopening the directory alone cannot validate a previously damaged payload.
      // Yield between batches, and never initialise a new vault if a clear intervenes.
      const current = catalog;
      if (retry && current && !failure) {
        for (const kind of kinds) {
          const keys = ids(current, kind);
          const limit = kind === "notes" ? 50 : 1;
          for (let i = 0; i < keys.length; i += limit) {
            if (current !== catalog || failure) return "protected";
            await queue(async () => {
              if (current === catalog && !(await pending())) await current.read(kind, keys.slice(i, i + limit), true);
            }).catch(fault);
          }
        }
      }
      return catalog?.missing || catalog?.errors.size ? "damaged" : failure || catalog?.state.phase || "ready";
    },
  };
}
export type Study = ReturnType<typeof createStudy>;
