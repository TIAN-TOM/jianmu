// 只在恢复连接存活期间保留删除记录。断开后的新恢复可以再次导入相同 ID。
import type { ClearGuard, ClearEpoch } from "../../core/clear-guard.ts";

type Kind = "notes" | "qa";
type Changes = Record<Kind, Set<string>>;
const active = new WeakMap<ClearGuard, Map<ClearEpoch, Changes>>();

export function observeImport(guard: ClearGuard, since?: ClearEpoch) {
  const token = since ?? { all: 0, notes: 0, cache: 0 };
  const sessions = active.get(guard) ?? new Map<ClearEpoch, Changes>();
  active.set(guard, sessions);
  const removed = sessions.get(token) ?? { notes: new Set<string>(), qa: new Set<string>() };
  sessions.set(token, removed);
  return { removed, release: () => sessions.delete(token) };
}

export function deleted(guard: ClearGuard, kind: Kind, ids: readonly string[] = []) {
  for (const session of active.get(guard)?.values() ?? []) for (const id of ids) session[kind].add(id);
}
