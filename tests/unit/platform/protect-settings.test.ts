import { test } from "node:test";
import assert from "node:assert/strict";
import { protectSettings } from "../../../src/platform/protect-settings.ts";
import { memoryStorage } from "../../helpers/memory-storage.ts";
import { CAPABILITY_STORAGE_KEY, IMAGE_PROBE_STORAGE_KEY, SETTINGS_STORAGE_KEY } from "../../../src/shared/names.ts";
import { cacheAddress } from "../../../src/core/ai/cache-address.ts";

test("地址加密失败不阻止缓存键独立改名，旧设置原件和缓存时间仍保留", async () => {
  const url = "https://gateway.example.test/private-test-path";
  const settings = { presetId: "custom", aiBaseUrl: url };
  const local = memoryStorage({
    [SETTINGS_STORAGE_KEY]: settings,
    [CAPABILITY_STORAGE_KEY]: { [url]: { fetchedAt: 14 } },
    [IMAGE_PROBE_STORAGE_KEY]: { [url + "|model"]: { at: 22 } },
  });
  await assert.rejects(
    protectSettings(
      {
        local,
        session: memoryStorage(),
        endpoint: {
          protect: async () => {
            throw Error("blocked");
          },
          restore: async (raw) => raw,
        },
      },
      { exclusive: (_, fn) => Promise.resolve(fn()), shared: (_, fn) => Promise.resolve(fn()) },
    ),
  );
  assert.deepEqual(local.data[CAPABILITY_STORAGE_KEY], { [await cacheAddress(url)]: { fetchedAt: 14 } });
  assert.deepEqual(local.data[IMAGE_PROBE_STORAGE_KEY], { [await cacheAddress(url + "|model")]: { at: 22 } });
  assert.deepEqual(local.data[SETTINGS_STORAGE_KEY], settings);
});
