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
    if (isRecord(settings) && settings.presetId === "custom" && settings.aiBaseUrl && !settings.protectedEndpoint) {
      const { aiApiKey: _oldKey, aiApiKeyOrigin: _origin, ...rest } = settings;
      changes[SETTINGS_STORAGE_KEY] = await endpoint.protect(rest);
    }
    if (Object.keys(changes).length) await local.set(changes);
  });
}
