// 粗筛的存储：读到的列表 30 天期限，过期按没读过；清除之后，之前开始的读取回来不写回、不把键重新建出来。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTriageStore } from "../../../../src/background/stores/triage.ts";
import { createClearGuard } from "../../../../src/core/clear-guard.ts";
import { STORAGE_KEY, TRIAGE_TTL_MS, withList, withOfficial, type TriageItem } from "../../../../src/core/triage/state.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { memoryStorage } from "../../../helpers/memory-storage.ts";

const items: readonly TriageItem[] = [{ videoKey: videoKey({ platform: "bilibili", videoId: "BV1Sample201", segment: 1 }), title: "一" }];

test("列表过了 30 天按没读过，官方总结一起不算", async () => {
  let clock = 1_000;
  const storage = memoryStorage();
  const store = createTriageStore({ storage, guard: createClearGuard(), now: () => clock });
  await store.update((current) => withList(current, { items, count: 1, fetchedAt: clock }), undefined);
  assert.equal((await store.read()).list?.items.length, 1);
  clock += TRIAGE_TTL_MS - 1;
  assert.equal((await store.read()).list?.items.length, 1);
  clock += 1;
  assert.equal((await store.read()).list, null);
});

test("清除缓存以后，之前开始的写入不写回，也不把键建出来", async () => {
  const storage = memoryStorage();
  const guard = createClearGuard();
  const store = createTriageStore({ storage, guard, now: () => 1 });
  const since = guard.epoch();
  await guard.clear("cache", async () => {});
  const written = await store.update((current) => withList(current, { items, count: 1, fetchedAt: 1 }), since);
  assert.equal(written, null);
  assert.equal(STORAGE_KEY in storage.data, false);
});

test("反复刷新列表不续期旧总结：按各自读到的时间满 30 天失效，读取本身不改存储", async () => {
  const first = items[0]!;
  const second = { videoKey: videoKey({ platform: "bilibili", videoId: "BV1Sample202", segment: 1 }), title: "二" };
  for (const legacy of [false, true]) {
    const zero = 1_800_000_000_000;
    let clock = zero;
    const storage = memoryStorage();
    const store = createTriageStore({ storage, guard: createClearGuard(), now: () => clock });
    const refresh = () => store.update((current) => withList(current, { items: [first, second], fetchedAt: clock }), undefined);
    await refresh();
    await store.update((current) => withOfficial(current, first.videoKey, {
      status: "ok", summary: "较早的总结", ...(legacy ? {} : { fetchedAt: clock }),
    }), undefined);
    clock += TRIAGE_TTL_MS / 2;
    await refresh();
    await store.update((current) => withOfficial(current, second.videoKey, { status: "ok", summary: "较新的总结", fetchedAt: clock }), undefined);
    clock = zero + TRIAGE_TTL_MS - 1;
    await refresh();
    assert.equal((await store.read()).official[first.videoKey]?.summary, "较早的总结");
    const disk = structuredClone(storage.data[STORAGE_KEY]);
    clock += 1;
    const current = await store.read();
    assert.equal(current.list?.items.length, 2);
    assert.equal(current.official[first.videoKey], undefined);
    assert.equal(current.official[second.videoKey]?.summary, "较新的总结");
    assert.deepEqual(storage.data[STORAGE_KEY], disk);
  }
});
