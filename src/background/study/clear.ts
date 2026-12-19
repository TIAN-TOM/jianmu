// 清除意图与资料版本在同一数据库。旧版 storage.local 里的范围字符串没有删除权限。
import { settingsTicket, matchesSettings, type SettingsTicket } from "../../platform/clear-settings.ts";
import type { ClearScope } from "../../core/clear-guard.ts";
import { request, type studyDatabase } from "../../platform/study-db.ts";
import { isQuotaError, readItem, type StorageArea } from "../../platform/storage.ts";
import {
  STORE_NAMES,
  STUDY_TABLES,
  STUDY_MARKER,
  STUDY_CLEAR,
  TRIAGE_STORAGE_KEY,
  RATINGS_STORAGE_KEY,
  DATABASE_NAME,
} from "../../shared/names.ts";
import { ensure, token, localKind, type Kind } from "./cipher.ts";
import { sign, type Catalog, type State } from "./catalog.ts";

export type Scope = ClearScope | "ratings";
type Db = ReturnType<typeof studyDatabase>;
type Table = (name: string) => IDBObjectStore;
const names = [...STORE_NAMES, ...STUDY_TABLES];
const fresh = () => crypto.randomUUID();
interface Intent {
  id: "clear";
  task: string;
  scope: Scope;
  stage: "database" | "external";
  group: string | null;
  revision: string | null;
  marker: string | null;
  settings?: SettingsTicket;
}
const same = (a: Intent, b: Intent) => JSON.stringify(a) === JSON.stringify(b);

class Mismatch extends Error {}
function match(ok: unknown): asserts ok {
  if (!ok) throw new Mismatch("Mismatched clear");
}
async function read(t: Table) {
  const store = t("studyState");
  const task: Intent | undefined = await request(store.get("clear"));
  const fence = await request(store.get("clear-epoch"));
  if (!task && !fence) return;
  match(task && fence && task.task && same(task, fence.intent));
  match(["notes", "cache", "all", "ratings"].includes(task.scope));
  match(task.stage === "database" || task.stage === "external");
  const state: State | undefined = await request(store.get("state"));
  match((state?.group ?? null) === task.group && (state?.revision ?? null) === task.revision);
  if (task.stage === "external" && task.scope === "all") {
    for (const name of names) if (name !== "studyState") match((await request(t(name).count())) === 0);
  }
  return task;
}
function persist(store: IDBObjectStore, intent: Intent) {
  store.put(intent);
  store.put({ id: "clear-epoch", intent });
}

export function clearance(db: Db, local: StorageArea, factory: IDBFactory) {
  let checked = false;
  let conflict = false;
  async function validate(task: Intent) {
    const marker = (await readItem(local, STUDY_MARKER)) ?? null;
    match(marker === task.marker || (task.scope === "all" && task.stage === "external" && marker === null));
    if (task.scope === "all") match(task.settings && (await matchesSettings(local, task.settings, task.stage === "external")));
  }
  let active: Intent | undefined;
  async function pending() {
    if (!checked) {
      if (factory?.databases && (await factory.databases()).some((info) => info.name === DATABASE_NAME && (info.version ?? 0) >= 2)) {
        try {
          const found = await db.tx(names, false, read);
          if (found) await validate(found);
          active = found;
        } catch (e) {
          if (!(e instanceof Mismatch)) throw e;
          conflict = true;
          active = undefined;
        }
      }
      checked = true;
    }
    return active;
  }
  async function begin(scope: Scope, resume?: Intent) {
    const marker = ((await readItem(local, STUDY_MARKER)) ?? null) as string | null;
    if (resume) await validate(resume);
    const settings = scope === "all" ? await settingsTicket(local) : undefined;
    // 若单独写入意图就配额不足，全清可在同一个事务内腾出空间并持久化
    // 外部收尾凭据。任一步失败整个事务回滚，不会先清掉数据再尝试登记。
    const save = async (combined: boolean) =>
      db.tx(names, true, async (t) => {
        const found = conflict && !resume && scope === "all" ? undefined : await read(t);
        if (resume) {
          match(found && same(resume, found) && scope === found.scope);
          match(marker === found.marker || (found.stage === "external" && scope === "all" && marker === null));
          return found;
        }
        // 只允许一次新的全清确认接管受阻的分项任务。自动续做必须精确匹配。
        ensure(!found || (scope === "all" && found.scope !== "all"));
        const store = t("studyState");
        const state: State | undefined = await request(store.get("state"));
        const task: Intent = {
          id: "clear",
          scope,
          task: fresh(),
          stage: "database",
          marker,
          settings,
          group: state?.group ?? null,
          revision: state?.revision ?? null,
        };
        if (combined) {
          for (const name of names) t(name).clear();
          task.stage = "external";
          task.group = null;
          task.revision = null;
        }
        persist(store, task);
        return task;
      });
    try {
      active = await save(false);
    } catch (error) {
      if (resume || scope !== "all" || !isQuotaError(error)) throw error;
      match(settings && (await matchesSettings(local, settings, false)));
      active = await save(true);
    }
    conflict = false;
    checked = true;
    return active;
  }
  async function erase(task: Intent, c?: Catalog) {
    if (task.stage === "external") return;
    const targets: Kind[] =
      task.scope === "cache" ? ["cache", TRIAGE_STORAGE_KEY] : task.scope === "ratings" ? [RATINGS_STORAGE_KEY] : ["notes"];
    let next: State | undefined;
    if (task.scope !== "all") {
      ensure(c && c.state.revision === task.revision);
      await c.checkKeys();
      const state = c.state;
      next = { ...state, revision: fresh(), shards: { ...state.shards }, local: { ...state.local }, remaining: { ...state.remaining } };
      for (const k of targets) {
        for (const page of Object.keys(next.shards)) if (page.startsWith(k + ".")) delete next.shards[page];
        if (localKind(k)) next.local[k] = "absent";
        else next.remaining[k] = await token(c.keys, "legacy-keys", k, []);
      }
      await sign(c.keys, next);
    }
    const outside: Intent = { ...task, stage: "external", group: next?.group ?? null, revision: next?.revision ?? null };
    await db.tx(names, true, async (t) => {
      const found = await read(t);
      match(found && same(found, task));
      if (task.scope === "all") {
        for (const name of names) t(name).clear();
      } else {
        ensure(c && next);
        for (const k of targets) {
          if (!localKind(k)) t(k).clear();
          for (const entry of c.index(k).values()) t("studyRows").delete(entry.id);
          for (const page of Object.keys(c.state.shards)) if (page.startsWith(k + ".")) t("studyIndex").delete(page);
        }
        t("studyState").put(next);
      }
      persist(t("studyState"), outside);
    });
    active = outside;
  }
  async function complete(finish: (ticket?: SettingsTicket) => Promise<void>) {
    const task = active;
    ensure(task?.stage === "external");
    await validate(task);
    const remove: string[] = [STUDY_CLEAR];
    if (task.scope === "all") remove.push(STUDY_MARKER, TRIAGE_STORAGE_KEY, RATINGS_STORAGE_KEY);
    if (task.scope === "cache") remove.push(TRIAGE_STORAGE_KEY);
    if (task.scope === "ratings") remove.push(RATINGS_STORAGE_KEY);
    await finish(task.settings);
    await local.remove(remove);
    for (const key of remove) ensure((await readItem(local, key)) === undefined);
    await db.tx(names, true, async (t) => {
      const found = await read(t);
      match(found && same(found, task));
      t("studyState").delete("clear");
      t("studyState").delete("clear-epoch");
    });
    active = undefined;
  }
  function isolate(error: unknown): never {
    if (error instanceof Mismatch) {
      active = undefined;
      conflict = true;
      checked = true;
    }
    throw error;
  }
  return {
    pending,
    begin: (...args: Parameters<typeof begin>) => begin(...args).catch(isolate),
    erase: (...args: Parameters<typeof erase>) => erase(...args).catch(isolate),
    complete: (...args: Parameters<typeof complete>) => complete(...args).catch(isolate),
    conflict: () => conflict,
    excludes: (kind: string) => active?.scope === kind,
  };
}
export type ClearIntent = Intent;
