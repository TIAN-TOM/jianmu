import { protectSettings } from "../../platform/protect-settings.ts";
import type { AppDeps } from "../app.ts";
import type { DataService } from "../services/data.ts";

// 每个后台实例只做一次。普通唤醒可以续清，只有 onStartup 才能推进旧副本复验。
export function startRecovery(deps: AppDeps, data: DataService) {
  const { study } = deps;
  if (!study || !data.recover) return;
  const recover = data.recover;
  const first = recover(false).then(
    async () => {
      const factory = deps.indexedDB();
      if (factory && "databases" in factory) {
        await protectSettings(deps.storage, deps.locks).catch(() => deps.log.warn("设置保护未完成", "Storage"));
      }
      return true;
    },
    () => false,
  );
  // 一个任务只在同一后台自动重试一次，后续由明确的重试或下次启动接手。
  // 持续受阻时只放行与清除目标无关的只读抢救，不能自动升级为全清。
  let attempted: string | undefined;
  let resuming: Promise<void> | undefined;
  return {
    first,
    async ready(action?: string) {
      try {
        await first;
        let task = await study.pending();
        if (!task) return true;
        if (action === "data.clear" || action === "data.protection") return true;
        if (task.task !== attempted && !data.busy() && !resuming) {
          attempted = task.task;
          resuming = recover(false)
            .catch(() => undefined)
            .finally(() => {
              resuming = undefined;
            });
        }
        await resuming;
        task = await study.pending();
        if (!task) return true;
        if (task.scope === "all") return false;
        return (
          action === "backup.export" ||
          action === "activation.get" ||
          action === "appearance.get" ||
          action === "build.id" ||
          (action === "notes.list" && task.scope !== "notes")
        );
      } catch {
        return false;
      }
    },
  };
}
