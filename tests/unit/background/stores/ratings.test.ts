import assert from "node:assert/strict";
import { test } from "node:test";
import { createContentTabs } from "../../../../src/background/content-tabs.ts";
import { createRouter } from "../../../../src/background/router.ts";
import { ratingRoutes } from "../../../../src/background/routes/ratings.ts";
import { createSenders } from "../../../../src/background/senders.ts";
import { createRatingsStore } from "../../../../src/background/stores/ratings.ts";
import { createClearGuard } from "../../../../src/core/clear-guard.ts";
import { RATINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY } from "../../../../src/shared/names.ts";
import { createFakeChrome, EXTENSION_ID, extensionUrl, senders } from "../../../helpers/chrome.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { memoryStorage } from "../../../helpers/memory-storage.ts";
import { SAMPLE_VIDEO_KEY as video } from "../../../helpers/sample-videos.ts";

const rate = { type: "ratings.set", req: { video, kind: "course", stars: 5 } } as const;

function setup() {
  const guard = createClearGuard();
  const storage = { ...memoryStorage() };
  const card = deferred();
  const checking = deferred();
  const state = { confirmed: true, reads: 0, valid: true };
  const enabled = async () => state.confirmed;
  const deps = {
    guard, storage, enabled, now: () => 1,
    sessions: { ratingContext: async () => null },
    videoIn: async () => {
      state.reads++;
      return state.valid ? video : null;
    },
  };
  const ratings = createRatingsStore(deps);
  const router = createRouter({
    clearEpoch: guard.epoch,
    routes: ratingRoutes({ ratings, messenger: { toPages: async () => {} } }),
    ports: {},
    senders: createSenders({ extensionId: EXTENSION_ID, extensionUrl, rules: createFakeChrome().siteRules }),
    enabled,
    cardEnabled: async () => { checking.resolve(); await card.promise; return true; },
    contentTabs: createContentTabs(),
    openPanel: async () => false,
    log: { warn() {}, error() {} },
  });
  return { router, guard, card, checking, state, storage, ratings };
}

test("推荐排序还在取本机清单时清空数据，不再返回上一份偏好", async () => {
  for (const scope of ["cache", "all", "ratings"] as const) {
    const { router, guard, storage } = setup();
    storage.data[TRIAGE_STORAGE_KEY] = { list: { fetchedAt: 1, count: 1, items: [{ videoKey: video, title: "公开课" }] } };
    storage.data[RATINGS_STORAGE_KEY] = [{ video: "a".repeat(64), channel: null, kind: "course", stars: 5 }];
    const hold = deferred();
    const started = deferred();
    const read = storage.get;
    storage.get = async (keys) => {
      const result = await read(keys);
      if (keys === TRIAGE_STORAGE_KEY) {
        started.resolve();
        await hold.promise;
      }
      return result;
    };
    const request = router.dispatch({ type: "ratings.triage", req: {} }, senders.triage());
    await started.promise;
    const clearing = scope === "ratings" ? router.dispatch({ type: "ratings.clear", req: {} }, senders.options()) : guard.clear(scope, () => storage.clear());
    await nextTurn();
    hold.resolve();
    await clearing;
    assert.deepEqual(await request, { ok: false, code: "LOCAL_DATA_CLEARED" }, scope);
  }
});

test("卡片打分等待开关时设置页清空，清空前收到的请求不能把评分再写回来", async () => {
  const { router, checking, card, storage } = setup();
  const earlier = router.dispatch(rate, senders.card());
  await checking.promise;
  assert.deepEqual(await router.dispatch({ type: "ratings.clear", req: {} }, senders.options()), { ok: true, value: {} });
  card.resolve();
  assert.deepEqual(await earlier, { ok: false, code: "LOCAL_DATA_CLEARED" });
  assert.equal(RATINGS_STORAGE_KEY in storage.data, false);
  assert.ok((await router.dispatch(rate, senders.card())).ok, "清空后可以重新打分");
});

test("全清已开始、启用确认尚未删除时来的评分排在清除之后，不再读地址或重建记录", async () => {
  const { router, checking, card, guard, storage, state } = setup();
  const deleting = deferred();
  const clearing = guard.clear("all", async () => {
    await deleting.promise;
    await storage.clear();
    state.confirmed = false;
  });
  const later = router.dispatch(rate, senders.card());
  await checking.promise;
  card.resolve();
  await nextTurn();
  deleting.resolve();
  await clearing;
  assert.deepEqual(await later, { ok: false, code: "NOT_ENABLED" });
  assert.equal(state.reads, 0);
  assert.equal(RATINGS_STORAGE_KEY in storage.data, false);
});

test("读写期间切换或失去视频权限，旧评分不显示也不更新", async () => {
  for (const req of [{ ...rate.req }, { video, kind: "course" }] as const) {
    const { guard, storage, state, ratings } = setup();
    const read = storage.get;
    storage.get = async (key) => {
      state.valid = false;
      return read(key);
    };
    assert.deepEqual(await ratings.forVideo(21, req, guard.epoch()), { ok: false, code: "VIDEO_CHANGED" });
    assert.equal(RATINGS_STORAGE_KEY in storage.data, false);
  }
});
