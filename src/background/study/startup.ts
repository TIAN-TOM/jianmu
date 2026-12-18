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
  return {
    first,
    async ready() {
      if (await first) return !(await study.pending());
      return recover(false).then(
        () => true,
        () => false,
      );
    },
  };
}
