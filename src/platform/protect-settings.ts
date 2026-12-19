import { privateKeys } from "../core/ai/cache-address.ts";
import { isRecord } from "../shared/guards.ts";
import { CAPABILITY_STORAGE_KEY, IMAGE_PROBE_STORAGE_KEY, SETTINGS_LOCK_NAME, SETTINGS_STORAGE_KEY } from "../shared/names.ts";
import type { Locks } from "./locks.ts";
import type { ExtensionStorage } from "./storage.ts";

// 旧地址只在成功加密和读回后替换。刷新能力缓存的索引而不重新探测或消耗额度。
export async function protectSettings(storage: ExtensionStorage, locks: Locks) {
  const { local, endpoint } = storage;
  if (!endpoint) return;
  await locks.exclusive(SETTINGS_LOCK_NAME, async () => {
    const cacheKeys = [CAPABILITY_STORAGE_KEY, IMAGE_PROBE_STORAGE_KEY];
    const stored = await local.get([SETTINGS_STORAGE_KEY, ...cacheKeys]);
    const settings = stored[SETTINGS_STORAGE_KEY];
    const changes: Record<string, unknown> = {};
    for (const key of cacheKeys) {
      const items = stored[key];
      if (isRecord(items) && Object.keys(items).some((k) => !/^[a-f0-9]{64}$/.test(k))) changes[key] = await privateKeys(items);
    }
    // 地址密钥仓不可用也要移除缓存键中的路径。两个操作互不依赖。
    let cacheFailed = false;
    if (Object.keys(changes).length)
      try {
        await local.set(changes);
      } catch {
        cacheFailed = true;
      }
    if (isRecord(settings) && settings.presetId === "custom" && settings.aiBaseUrl && !settings.protectedEndpoint) {
      const { aiApiKey: _oldKey, aiApiKeyOrigin: _origin, ...rest } = settings;
      await local.set({ [SETTINGS_STORAGE_KEY]: await endpoint.protect(rest) });
    }
    if (cacheFailed) throw new Error("Cache migration incomplete");
  });
}
