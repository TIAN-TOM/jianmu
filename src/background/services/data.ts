// 设置页「资料」一节：导出、导入备份，清除本机数据。
// 导出只读本机的四个仓储（笔记、概览、问答、译文和整理后的字幕），不发平台和模型请求，确认启用之前也能用；
// 导入分段进来（单条消息有大小上限），每段在对应仓储的写入队列里读本机的再合并，清除闸门的代数从连上那一刻算起；
// 清除在闸门里按范围删仓库和存储键，删完广播；单独删笔记时只刷新笔记。
// 这三样从开始到完全结束（成功失败都算）都记作忙：文件换了要重新加载时等它们做完，不留清了一半、导了一半的数据，也不关掉发起的页面。
import { buildBackup, type Backup } from "../../core/backup/format.ts";
import { mergeNotes, mergeOverviews, mergeQa, mergeTranslations, type MergeResult } from "../../core/backup/merge.ts";
import { intact, importable } from "../../core/backup/integrity.ts";
import { splitBackup, type BackupPart } from "../../core/backup/parts.ts";
import { RECORD_KINDS, checkNote, checkOverview, checkQa, checkTranslation, keepValid, type RecordKind } from "../../core/backup/records.ts";
import type { ClearEpoch, ClearGuard, ClearScope } from "../../core/clear-guard.ts";
import { withTimeout, type WaitTimers } from "../../core/concurrency.ts";
import { fail, ok, type Result } from "../../core/errors.ts";
import type { ExtensionStorage } from "../../platform/storage.ts";
import type { SettingsStore } from "../../platform/settings-store.ts";
import type { Broadcast } from "../../shared/messages.ts";
import type { StoreName } from "../../shared/names.ts";
import { clearTargets } from "../../shared/storage-plan.ts";
import { observeImport } from "../stores/import-guard.ts";
import type { NoteStore } from "../stores/notes.ts";
import type { OverviewStore } from "../stores/overviews.ts";
import type { QaStore } from "../stores/qa.ts";
import type { TranslationStore } from "../stores/translations.ts";
import type { TaskRunner } from "../tasks.ts";

// 清除全部数据前查已开的视频页最多等这么久，等不到就只靠设置变化时按登记的编号通知。
export const OPEN_PAGES_WAIT_MS = 2000;

export interface DataServiceDeps {
  readonly notes: Pick<NoteStore, "all" | "update">;
  readonly overviews: Pick<OverviewStore, "all" | "update">;
  readonly qa: Pick<QaStore, "all" | "commit">;
  readonly translations: Pick<TranslationStore, "all" | "update">;
  readonly guard: ClearGuard;
  readonly tasks: Pick<TaskRunner, "cancelAll">;
  readonly settings: Pick<SettingsStore, "clearAll">;
  readonly storage: ExtensionStorage;
  /** 忘掉取字幕服务内存里记着的字幕、官方总结和轻量读取，在途读取不再给之后的调用合并。 */
  readonly forgetMemory: (scope: ClearScope) => void;
  /** 清空一个数据库仓库。 */
  readonly study?: import("../study/store.ts").Study;
  readonly clearStore: (name: StoreName) => Promise<void>;
  readonly broadcast: (message: Broadcast) => void;
  /**
   * 清除全部数据之前、启用还算数时查出已开的视频页，清完叫它们撤下。后台重启过以后，内存里登记的标签页是空的，
   * 只靠设置变化时按登记的编号通知会漏掉一直没出声的页面。启用不算数时它只给登记过的。
   */
  readonly openPages?: () => Promise<readonly number[]>;
  readonly toTabs?: (tabIds: readonly number[], message: { readonly type: "activation.changed"; readonly confirmed: false }) => Promise<void>;
  readonly now: () => number;
  /** 查已开的页面等多久用。 */
  readonly timers: WaitTimers;
}

/** 合并完的一段：新增和更新的主键，核对时跳过的条数。 */
export interface MergedPart {
  readonly added: string[];
  readonly updated: string[];
  readonly omittedSegments?: number;
  readonly skipped: number;
}

/** 一次导入：各段按顺序交进来；结束时（不管是不是导完）有改动就广播一次。打开到关上都算忙。 */
export interface ImportSession {
  readonly merge: (kind: RecordKind, records: readonly unknown[]) => Promise<Result<MergedPart>>;
  readonly close: () => void;
}

/** 一次导出：读出整份备份，页面收完断开时关上。打开到关上都算忙。 */
export interface ExportSession {
  readonly read: () => Promise<Backup>;
  stream?: (
    partial: boolean,
    head: (counts: Record<RecordKind, number>, date: string) => void,
    post: (part: BackupPart) => void,
    legacy: boolean,
  ) => Promise<{ skipped: number; unknownCount: boolean }>;
  readonly close: () => void;
}

export interface DataService {
  recover?: (browser: boolean) => Promise<void>;
  protection?: (retry?: boolean) => Promise<string>;
  readonly openExport: () => ExportSession;
  readonly openImport: (since?: ClearEpoch) => ImportSession;
  readonly clear: (scope: ClearScope) => Promise<void>;
  /** 有导出、导入或清除没做完。 */
  readonly busy: () => boolean;
}

/** 清除时停下任务的原因。 */
const CLEARING = Object.freeze({ code: "LOCAL_DATA_CLEARED" });

const mergedPart = <T>(merged: MergeResult<T>, skipped: number): MergedPart => ({
  added: merged.addedKeys,
  updated: merged.updatedKeys,
  skipped: skipped+(merged.protectedCount??0),
});

export function createDataService(deps: DataServiceDeps): DataService {
  const { notes, overviews, qa, guard } = deps;
  let active = 0;

  /** 记一次忙，回一个放开的函数；放开多次只算一次。 */
  function hold(): () => void {
    active += 1;
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      active -= 1;
    };
  }

  function openExport(): ExportSession {
    const release = hold();
    const study = deps.study;
    let closed = false;
    return {
      stream: study
        ? async (partial, head, post, legacy) => {
            const revision = study.revision();
            const counts = { notes: 0, qa: 0, translations: 0, overviews: 0 };
            const ids = new Map<RecordKind, string[]>();
            for (const kind of RECORD_KINDS) {
              const list = (await study.scan(kind, undefined, partial, legacy)) as string[];
              counts[kind] = list.length;
              ids.set(kind, list);
            }
            head(counts, new Date(deps.now()).toISOString());
            let skipped = 0;
            for (const [kind, list] of ids) {
              const size = kind === "notes" ? 100 : kind === "translations" ? 1 : 16;
              for (let i = 0; i < list.length; i += size) {
                if (closed || revision !== study.revision()) throw new Error("Changed");
                const keys = list.slice(i, i + size);
                const rows = (await study.scan(kind, keys, partial, legacy)).filter((row) => intact(kind, row));
                const batch = buildBackup({ [kind]: rows }, deps.now());
                skipped += keys.length - batch[kind].length;
                if (skipped && !partial) throw new Error("Incomplete");
                for (const part of splitBackup(batch)) post(part);
              }
            }
            if (revision !== study.revision()) throw new Error("Changed");
            return { skipped, unknownCount: legacy || RECORD_KINDS.some((kind) => study.incomplete(kind)) };
          }
        : undefined,
      async read() {
        const [noteList, overviewList, qaList, translationList] = await Promise.all([
          notes.all(),
          overviews.all(),
          qa.all(),
          deps.translations.all(),
        ]);
        return buildBackup({ notes: noteList, overviews: overviewList, qa: qaList, translations: translationList }, deps.now());
      },
      close: () => {
        closed = true;
        release();
      },
    };
  }

  function openImport(since = guard.epoch()): ImportSession {
    const release = hold();
    const observed = observeImport(guard, since);
    const omitted=new Map<string,Set<string>>();
    let changed = false;

    // 记录在页面已经核对过，这里再过一遍：后台只认自己核对过的记录。
    async function mergeKind(kind: RecordKind, records: readonly unknown[]): Promise<MergedPart | null> {
      switch (kind) {
        case "notes": {
          const valid = keepValid(records, (row) => (importable(kind, row) ? checkNote(row) : null));
          return notes.update(
            (current) => {
              const kept = valid.kept.filter((row) => !observed.removed.notes.has(row.id));
              const merged = mergeNotes(current, kept);
              return { put: merged.changed, result: mergedPart(merged, records.length - kept.length) };
            },
            { since, ids: valid.kept.map((n) => n.id) },
          );
        }
        case "overviews": {
          const valid = keepValid(records, (row) => (importable(kind, row) ? checkOverview(row) : null));
          return overviews.update(
            (current) => {
              const merged = mergeOverviews(current, valid.kept);
              return { put: merged.changed, result: mergedPart(merged, valid.skipped) };
            },
            { since },
          );
        }
        case "qa": {
          // 问答记下以后不改，只补本机没有的；两次读写之间别处新增的问答 id 不会和备份里的撞上。
          const valid = keepValid(records, (row) => (importable(kind, row) ? checkQa(row) : null));
          const merged = mergeQa(await qa.all(), valid.kept);
          const blocked = new Set<string>();
          const accept = (id: string) => {
            if (!observed.removed.qa.has(id)) return true;
            blocked.add(id);
            return false;
          };
          if (!(await qa.commit({ put: merged.changed, accept }, { since }))) return null;
          const result = mergedPart(merged, valid.skipped + blocked.size);
          return { ...result, added: result.added.filter((id) => !blocked.has(id)) };
        }
        case "translations": {
          const valid = keepValid(records, (row) => (importable(kind, row) ? checkTranslation(row) : null));
          // 译文合并只按主键对本机的记录，只读这一段里的几条：大备份每段都读整个仓库太慢。
          return deps.translations.update(
            (current) => {
              const merged = mergeTranslations(current, valid.kept, deps.now(),omitted);
              return { put: merged.changed, result: {...mergedPart(merged, valid.skipped),...(merged.omittedSegments?{omittedSegments:merged.omittedSegments}:{})} };
            },
            { since, ids: valid.kept.map((record) => record.id) },
          );
        }
      }
    }

    return {
      async merge(kind, records) {
        const part = await mergeKind(kind, records);
        if (part === null) return fail("LOCAL_DATA_CLEARED");
        if (part.added.length || part.updated.length) changed = true;
        return ok(part);
      },
      close() {
        observed.release();
        release();
        if (!changed) return;
        changed = false;
        deps.broadcast({ type: "notes.changed" });
      },
    };
  }

  async function clear(scope: ClearScope, resume?: import("../study/clear.ts").ClearIntent): Promise<void> {
    const release = hold();
    let pages: readonly number[] = [];
    try {
      // 在跑的生成先停下：它们回来写的那一下也会被闸门拦住，停下是为了不再花钱。
      if (scope !== "notes") deps.tasks.cancelAll(CLEARING);
      const targets = clearTargets(scope);
      await guard.clear(scope, async () => {
        if (scope !== "notes") deps.forgetMemory(scope);
        // 清完启用就失效了，那时不能再按地址查标签页：代数已经递增，趁设置还没清查好。查不到、查太久都不拦着清除。
        if (scope === "all" && deps.openPages)
          pages = await withTimeout(
            deps.timers,
            deps.openPages().catch(() => []),
            OPEN_PAGES_WAIT_MS,
            [],
          );
        const finish = async (ticket?: import("../../platform/clear-settings.ts").SettingsTicket) => {
          if (scope === "all") {
            await deps.settings.clearAll(ticket);
          } else if (scope === "cache") {
            await deps.storage.local.remove([...targets.local]);
            await deps.storage.session.remove([...targets.session]);
          }
        };
        if (deps.study) await deps.study.clear(scope, finish, resume);
        else {
          await Promise.all(targets.stores.map((name) => deps.clearStore(name)));
          await finish();
        }
      });
      deps.broadcast(scope === "notes" ? { type: "notes.changed", deleted: true } : { type: "data.cleared", scope });
    } finally {
      // 清到一半出错也通知：确认可能已经删了，这时不通知，那些页面就再也找不到了；启用其实还算数的页面再问一次会照常开着。
      // 不等页面回话，设置页的回执不让哪个没反应的标签页拖住。
      if (pages.length > 0) void deps.toTabs?.(pages, { type: "activation.changed", confirmed: false }).catch(() => undefined);
      release();
    }
  }

  async function resumeClear() {
    const study = deps.study;
    if (!study) return;
    const task = await study.pending();
    if (!task) return;
    if (task.scope === "ratings") await study.clear(task.scope, async () => {}, task);
    else await clear(task.scope, task);
  }
  let recovering: Promise<void> | undefined;
  function resume() {
    return (recovering ??= resumeClear().finally(() => {
      recovering = undefined;
    }));
  }
  return {
    async recover(browser) {
      await resume();
      if (browser) await deps.study?.wake(true);
    },
    protection: async (retry) => {
      if (!deps.study) return "ready";
      if (retry) await resume().catch(()=>undefined);
      return deps.study.status(retry);
    },
    openExport,
    openImport,
    clear,
    busy: () => active > 0,
  };
}
