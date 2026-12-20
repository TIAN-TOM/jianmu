// 批次服务：稍后再看粗筛的读列表、两步批次，和本窗口全部生成的清点、逐个生成、全部停止、单条重来、重开接上。
// 任务运行器、概览和写结论服务、概览仓储是真的（测试架子），站点读取和字幕是替身，计时器手动推进。
import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_WAIT_MS } from "../../../../src/background/services/auto-generate.ts";
import { createBatchService, type BatchListener } from "../../../../src/background/services/batch/index.ts";
import { titleOfTab } from "../../../../src/background/services/batch/window.ts";
import { youtubeRules } from "../../../../src/sites/youtube/url.ts";
import type { TranscriptService } from "../../../../src/background/services/transcript/index.ts";
import { createTriageStore } from "../../../../src/background/stores/triage.ts";
import { fail, ok } from "../../../../src/core/errors.ts";
import type { FrozenGen } from "../../../../src/core/tasks.ts";
import { STORAGE_KEY } from "../../../../src/core/triage/state.ts";
import { videoKey, type VideoKey, type VideoRef } from "../../../../src/core/video-ref.ts";
import type { BatchOut, WindowEntryStatus } from "../../../../src/shared/messages/batch.ts";
import type { TranscriptReply } from "../../../../src/shared/messages/transcript.ts";
import { bilibiliRules } from "../../../../src/sites/bilibili/url.ts";
import type { OfficialSummary, SiteResult, WatchLaterItem } from "../../../../src/sites/types.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { failed, fakeSiteService, sampleInfo, type FakeSiteService } from "../../../helpers/fake-site-service.ts";
import { memoryStorage } from "../../../helpers/memory-storage.ts";
import { ANALYSIS_GEN, hang, overviewHarness, VERDICT_GEN, verdictReply, type OverviewHarness, type Respond } from "../../../helpers/overview-service.ts";
import { until } from "../../../helpers/wait-until.ts";

const ids = ["BV1Sample101", "BV1Sample102", "BV1Sample103", "BV1Sample104"] as const;
const refOf = (id: string, segment = 1): VideoRef => ({ platform: "bilibili", videoId: id, segment });
const keyOf = (id: string, segment = 1): VideoKey => videoKey(refOf(id, segment));

const confirmed = (step: "official" | "verdict") => ({ type: "triage.start", step, videos: ids.map((id) => keyOf(id)) } as const);

/** 列表项的观看进度：一个别处不会出现的秒数，看它有没有进写结论的材料和请求。 */
const PROGRESS = 4321;

function listItem(id: string, extra: Partial<WatchLaterItem> = {}): WatchLaterItem {
  return {
    videoKey: keyOf(id),
    title: `稍后再看 ${id}`,
    ownerName: "样例作者",
    channel: { platform: "bilibili", channelId: "3003" },
    mediaVersion: `${id}-m1`,
    duration: 300,
    progress: PROGRESS,
    finished: true,
    pageCount: 1,
    available: true,
    cover: "",
    description: "样例简介",
    addedAt: 1,
    paidChecked: true,
    ...extra,
  };
}

const officialOk = (): SiteResult<OfficialSummary> => ({ ok: true, value: { status: "ok", summary: "官方摘要", outline: [], cues: [] } });

interface Options {
  readonly site?: FakeSiteService;
  readonly respond?: Respond;
  /** 本窗口全部生成读字幕：按视频回失败码，没写的读成功。 */
  readonly ensureFails?: Readonly<Record<string, string>>;
  readonly tabs?: readonly { readonly url: string; readonly title: string }[];
  readonly verdictConcurrency?: number;
  /** 取定配置前先等它：测试在这段等待里点停止。 */
  readonly freezeGate?: Promise<void>;
  readonly cacheGate?: Promise<void>;
  /** 登记任务前先等它：测试在登记还没回来时停下这一轮。 */
  readonly registerGate?: Promise<void>;
  /** 交了页面读取（能代开文字稿面板的构建）：YouTube 这样回；不给时没有页面读取。 */
  readonly pageRead?: (ref: VideoRef) => TranscriptReply | { readonly later: "ad" | "video-changed" | "no-page" };
  /** 只看本机的读取：为真时本机有这个视频的字幕；不给时本机什么都没有。 */
  readonly cached?: (ref: VideoRef) => boolean;
  /** 速览是否把需要核对的媒体版本交给了本机缓存。 */
  readonly cachedSummary?: (ref: VideoRef, expectedMediaVersion: string | undefined) => TranscriptReply;
}

/** 一句话的字幕：概览一块就做完。 */
function transcriptView(ref: VideoRef) {
  return {
    video: videoKey(ref),
    info: { title: "测试视频", author: "UP 主", description: "简介", durationSec: 600 },
    transcript: {
      ref: { video: videoKey(ref), kind: "human" as const, lang: "zh-CN", fingerprint: `fp-${ref.videoId}` },
      trackId: "zh-CN",
      label: "中文",
      cues: [],
      segments: [{ id: "s0", start: 0, text: "正常内容。", texts: ["正常内容。"] }],
    },
    tracks: [],
    chapters: [],
    fromCache: true,
  };
}

function setup(options: Options = {}) {
  const site = options.site ?? fakeSiteService();
  const ensured: VideoKey[] = [];
  const cacheReads: VideoKey[] = [];
  // 本机字幕缓存里什么都没有：写结论只能用粗筛存的官方总结。
  const transcript: Pick<TranscriptService, "ensure" | "get"> = {
    async ensure(ref) {
      ensured.push(videoKey(ref));
      const code = options.ensureFails?.[ref.videoId];
      if (code) return fail(code as never);
      return ok({ view: transcriptView(ref), generation: 0 });
    },
    async get(ref, { mode, expectedMediaVersion }): Promise<TranscriptReply> {
      cacheReads.push(videoKey(ref));
      if (options.cacheGate) await options.cacheGate;
      if (mode === "cache-only" && options.cachedSummary) return options.cachedSummary(ref, expectedMediaVersion);
      return mode === "local" && options.cached?.(ref) ? ok(transcriptView(ref)) : fail("NOT_CACHED");
    },
  };
  const harness: OverviewHarness = overviewHarness({ transcript, ...(options.respond ? { respond: options.respond } : {}) });
  const storage = memoryStorage();
  /** 写结论时交给结论服务的取材料函数。 */
  const materials: ((ref: VideoRef) => Promise<TranscriptReply>)[] = [];
  const timers = harness.timers;
  const gens: Record<string, FrozenGen> = { analysis: ANALYSIS_GEN, verdict: VERDICT_GEN };
  let ready = true;
  let idCount = 0;
  const tabs = options.tabs ?? [];
  /** 经页面读的：视频和标签页。 */
  const pageReads: (readonly [VideoKey, number])[] = [];
  const pageRead = options.pageRead;
  const pageTranscript = pageRead
    ? {
        duration: async () => null,
        async read(ref: VideoRef, tabId: number) {
          pageReads.push([videoKey(ref), tabId]);
          return pageRead(ref);
        },
      }
    : null;
  const service = createBatchService({
    triage: createTriageStore({ storage, guard: harness.guard, now: timers.now }),
    sites: { service: (platform) => (platform === "bilibili" ? site.service : undefined), ctx: (_platform, { signal }) => ({ fetch, signal, backoff: { admit: async () => ({ ok: true }), trip: async () => {}, clear: async () => {} } }) },
    rules: [bilibiliRules, youtubeRules],
    windowTabs: async () => tabs.map((tab, index) => ({ tabId: index + 1, ...tab })),
    transcript,
    pageTranscript,
    overviews: harness.store,
    overview: harness.service,
    tasks: {
      ...harness.tasks,
      async register(...args: Parameters<typeof harness.tasks.register>) {
        await options.registerGate;
        return harness.tasks.register(...args);
      },
    },
    verdict: {
      fromOfficial(taskId, video, verdictOptions) {
        if (verdictOptions?.read) materials.push(verdictOptions.read);
        return harness.verdict.fromOfficial(taskId, video, verdictOptions);
      },
    },
    ai: {
      configCheck: async () => ({ ready, errors: [] }),
      async freeze(feature) {
        await options.freezeGate;
        return gens[feature] ?? ANALYSIS_GEN;
      },
    },
    guard: harness.guard,
    keepAlive: { hold: () => () => {}, during: async (_ms, work) => work() },
    timers,
    ...(options.verdictConcurrency ? { concurrency: options.verdictConcurrency } : {}),
    newId: () => `run-${(idCount += 1)}`,
    log: { warn() {}, error() {} },
  });
  const page = (id: string) => {
    const events: BatchOut[] = [];
    const listener: BatchListener = { id, post: (event) => void events.push(structuredClone(event)) };
    return { listener, events, last: <T extends BatchOut["type"]>(type: T) => events.filter((event): event is Extract<BatchOut, { type: T }> => event.type === type).at(-1) };
  };
  return { site, harness, service, storage, timers, ensured, cacheReads, materials, page, pageReads, setReady: (value: boolean) => void (ready = value) };
}

/** 等到间隔计时器排上，再让它到点。 */
async function tick(timers: OverviewHarness["timers"]): Promise<void> {
  assert.ok(await until(() => timers.due(1000) > 0), "应该排上 1 秒的间隔");
  timers.fire(1000);
}

// 粗筛

test("读列表：只读一次稍后再看，只收第 1 P，存进本机；之后读状态不再问平台", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 3, dropped: 1, items: [listItem(ids[0]), listItem(ids[1]), { ...listItem(ids[2]), videoKey: keyOf(ids[2], 2) }] } }),
  });
  const { service, storage, page } = setup({ site });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const done = tab.last("triage.done");
  assert.equal(done?.step, "list");
  assert.equal(done?.dropped, 2);
  assert.deepEqual(done?.state?.list?.items.map((item) => item.videoKey), [keyOf(ids[0]), keyOf(ids[1])]);
  assert.ok(storage.data[STORAGE_KEY]);
  const state = await service.state();
  assert.equal(state.list?.items.length, 2);
  assert.equal(site.count("readWatchLater"), 1);
});

test("刷新时拿到坏列表保留本机列表和总结，确认列表真空后才更新为空", async () => {
  const item = listItem(ids[0]);
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    officialSummary: officialOk,
  });
  const { service, storage, page } = setup({ site });
  const tab = page("p1");
  const refresh = () => service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await refresh();
  await service.handle(confirmed("official"), tab.listener);
  const before = structuredClone(storage.data[STORAGE_KEY]);
  for (const bad of [
    { total: 1, dropped: 0, items: [] },
    { total: 0, dropped: 1, items: [] },
    { total: 1, dropped: 0, items: [{ ...item, videoKey: keyOf(ids[0], 2) }] },
  ]) {
    site.script.watchLater = () => ({ ok: true, value: bad });
    await refresh();
    assert.equal(tab.last("triage.done")?.failure?.code, "MALFORMED");
    assert.deepEqual(storage.data[STORAGE_KEY], before);
  }
  site.script.watchLater = () => ({ ok: true, value: { total: 0, dropped: 0, items: [] } });
  await refresh();
  const state = await service.state();
  assert.deepEqual(state.list?.items, []);
  assert.deepEqual(state.official, {});
});

test("正在问上个版本的官方总结时列表改版：旧的成功和失败都不能覆盖新版本", async () => {
  for (const late of [officialOk(), failed("UNPLAYABLE"), failed("NETWORK")]) {
    const hold = deferred();
    const item = listItem(ids[0]);
    const site = fakeSiteService({
      watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
      officialSummary: async () => (await hold.promise, late),
    });
    const { service, storage, page } = setup({ site });
    const tab = page("p1");
    await service.handle({ type: "triage.start", step: "list" }, tab.listener);
    const pending = service.handle(confirmed("official"), tab.listener);
    assert.ok(await until(() => site.count("readOfficialSummary") === 1));
    const state = storage.data[STORAGE_KEY] as { list: { items: WatchLaterItem[] } };
    state.list.items = [{ ...item, mediaVersion: "新版本" }];
    const fresh = structuredClone(state);
    hold.resolve();
    await pending;
    assert.deepEqual(storage.data[STORAGE_KEY], fresh);
    const done = tab.last("triage.done");
    assert.equal(done?.stop, "stopped");
    assert.equal(done?.failure, undefined, "仍有新列表，不应误报清空");
    assert.deepEqual(done?.state?.list?.items.map((entry) => entry.mediaVersion), ["新版本"]);
  }
});

test("两个步骤都只用同一媒体版本的缓存，不能拿上一个版本的总结生成新结论", async () => {
  const item = listItem(ids[0], { mediaVersion: "新版" });
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    officialSummary: officialOk,
  });
  const versions: (string | undefined)[] = [];
  const { service, page, harness } = setup({
    site, respond: () => verdictReply(),
    cachedSummary: (ref, version) => {
      versions.push(version);
      if (version === item.mediaVersion) return fail("NOT_CACHED");
      return ok({ ...transcriptView(ref), official: { status: "ok", summary: "旧版摘要", outline: [], fingerprint: "old" } });
    },
  });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  assert.equal(site.count("readOfficialSummary"), 1);
  assert.equal((await service.state()).official[item.videoKey]?.summary, "官方摘要");
  await service.handle(confirmed("verdict"), tab.listener);
  assert.deepEqual(versions, ["新版", "新版"]);
  assert.equal(harness.verdictAsks().length, 1);
  assert.ok(!JSON.stringify(harness.verdictAsks()).includes("旧版摘要"));
});

test("列表没有可靠的付费结论：即便有缓存，平台说付费也必须停下", async () => {
  const item = listItem(ids[0], { paidChecked: false });
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    videoInfo: () => failed("UNPLAYABLE"),
  });
  const { service, page } = setup({
    site,
    cachedSummary: (ref) => ok({ ...transcriptView(ref), official: { status: "ok", summary: "旧版摘要", outline: [], fingerprint: "old" } }),
  });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  assert.equal(site.count("readVideoInfo"), 1);
  assert.equal(site.count("readOfficialSummary"), 0);
  const state = await service.state();
  assert.equal(state.list?.items[0]?.available, false);
  assert.equal(state.official[item.videoKey], undefined);
});

test("已确认免费且媒体版本一致：复用本机总结，不再读视频信息或另问平台", async () => {
  const item = listItem(ids[0]);
  const site = fakeSiteService({ watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }) });
  const { service, page } = setup({
    site,
    cachedSummary: (ref, version) => {
      assert.equal(version, item.mediaVersion);
      return ok({ ...transcriptView(ref), official: { status: "ok", summary: "同版的本机摘要", outline: [], fingerprint: "same" } });
    },
  });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  assert.equal(site.count("readVideoInfo"), 0);
  assert.equal(site.count("readOfficialSummary"), 0);
  assert.equal((await service.state()).official[item.videoKey]?.summary, "同版的本机摘要");
});

test("等待缓存或核对视频时列表已换版本：不继续替旧条目问平台", async () => {
  for (const point of ["cache", "info"] as const) {
    const hold = deferred();
    const item = listItem(ids[0], { paidChecked: false });
    const site = fakeSiteService({
      watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
      videoInfo: async (ref) => {
        if (point === "info") await hold.promise;
        return { ok: true, value: sampleInfo(ref) };
      },
      officialSummary: officialOk,
    });
    const { service, storage, page, cacheReads } = setup({ site, ...(point === "cache" ? { cacheGate: hold.promise } : {}) });
    const tab = page("p1");
    await service.handle({ type: "triage.start", step: "list" }, tab.listener);
    const pending = service.handle(confirmed("official"), tab.listener);
    assert.ok(await until(() => point === "cache" ? cacheReads.length === 1 : site.count("readVideoInfo") === 1));
    const state = storage.data[STORAGE_KEY] as { list: { items: WatchLaterItem[] } };
    state.list.items = [{ ...item, mediaVersion: "新版本" }];
    hold.resolve();
    await pending;
    assert.equal(site.count("readVideoInfo"), point === "cache" ? 0 : 1);
    assert.equal(site.count("readOfficialSummary"), 0);
  }
});

test("速览和字幕缓存的总结指纹冲突：写结论沿用刚才列表上展示的那份", async () => {
  const item = listItem(ids[0]);
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    officialSummary: officialOk,
  });
  let reads = 0;
  const { service, page, harness } = setup({
    site, respond: () => verdictReply(),
    cachedSummary: (ref) => (++reads === 1 ? fail("NOT_CACHED") : ok({
      ...transcriptView(ref), official: { status: "ok", summary: "冲突的另一份", outline: [], fingerprint: "different" },
    })),
  });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  await service.handle(confirmed("verdict"), tab.listener);
  assert.equal(harness.verdictAsks().length, 1);
  const submitted = JSON.stringify(harness.verdictAsks()[0]?.request);
  assert.ok(submitted.includes("官方摘要"));
  assert.ok(!submitted.includes("冲突的另一份"));
});

test("订阅读取进度只跟着正在跑的那一步，任务空闲时不读列表也不问平台", async () => {
  const wait = deferred();
  const site = fakeSiteService({
    watchLater: async () => {
      await wait.promise;
      return { ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0])] } };
    },
  });
  const { service, harness, page } = setup({ site });
  const original = page("p1");
  const other = page("p2");
  const reading = service.handle({ type: "triage.start", step: "list" }, original.listener);
  await service.handle({ type: "triage.watch", step: "list" }, other.listener);
  assert.equal(other.last("triage.started")?.joined, true);
  wait.resolve();
  await reading;
  assert.equal(other.last("triage.done")?.done, 1);
  for (const step of ["list", "official", "verdict"] as const) {
    const late = page("late");
    await service.handle({ type: "triage.watch", step }, late.listener);
    assert.deepEqual(late.events, [{ type: "triage.idle" }]);
  }
  assert.equal(site.calls.length, 1);
  assert.equal(harness.verdictAsks().length, 0);
});

test("确认范围锁定到视频：另一页更换或扩大列表，不擅自问平台或多发模型请求", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 2, dropped: 0, items: [listItem(ids[0]), listItem(ids[1])] } }),
    officialSummary: officialOk,
  });
  const { service, harness, timers, page } = setup({ site, respond: () => verdictReply() });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const stale = [keyOf(ids[0]), keyOf(ids[2])];
  const rejected = service.handle({ type: "triage.start", step: "official", videos: stale }, tab.listener);
  await nextTurn();
  assert.equal(site.count("readOfficialSummary"), 0);
  await rejected;
  assert.equal(tab.last("triage.refused")?.failure.code, "TRIAGE_LIST_CHANGED");

  const official = service.handle({ type: "triage.start", step: "official", videos: [keyOf(ids[0]), keyOf(ids[1])] }, tab.listener);
  await tick(timers);
  await official;
  for (const videos of [stale, [keyOf(ids[1])]]) {
    const other = page("p2");
    await service.handle({ type: "triage.start", step: "verdict", videos }, other.listener);
    assert.equal(harness.verdictAsks().length, 0);
    assert.equal(other.last("triage.refused")?.failure.code, "TRIAGE_LIST_CHANGED");
  }
});

test("另一页中途接上，第一步完成会补齐订阅前取完的官方总结", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 2, dropped: 0, items: [listItem(ids[0]), listItem(ids[1])] } }),
    officialSummary: officialOk,
  });
  const { service, timers, page } = setup({ site });
  const first = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, first.listener);
  const running = service.handle({ type: "triage.start", step: "official", videos: [keyOf(ids[0]), keyOf(ids[1])] }, first.listener);
  assert.ok(await until(() => first.last("triage.item")?.done === 1));
  const other = page("p2");
  await service.handle({ type: "triage.watch", step: "official" }, other.listener);
  await tick(timers);
  await running;
  assert.equal(Object.keys(other.last("triage.done")?.state?.official ?? {}).length, 2);
  assert.equal(site.count("readOfficialSummary"), 2);
});

test("查缓存或视频信息时清除数据，旧回复不再引发下一次平台读取", async () => {
  for (const point of ["cache", "info"] as const) {
    const hold = deferred();
    const site = fakeSiteService({
      watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0], { paidChecked: false })] } }),
      videoInfo: async (ref) => {
        if (point === "info") await hold.promise;
        return { ok: true, value: sampleInfo(ref) };
      },
      officialSummary: officialOk,
    });
    const { service, harness, page, cacheReads, storage } = setup({ site, ...(point === "cache" ? { cacheGate: hold.promise } : {}) });
    const tab = page("p1");
    await service.handle({ type: "triage.start", step: "list" }, tab.listener);
    const running = service.handle({ type: "triage.start", step: "official", videos: [keyOf(ids[0])] }, tab.listener);
    assert.ok(await until(() => point === "cache" ? cacheReads.length === 1 : site.count("readVideoInfo") === 1));
    await harness.guard.clear(point === "cache" ? "cache" : "all", () => storage.remove(STORAGE_KEY));
    hold.resolve();
    await running;
    assert.equal(site.count("readVideoInfo"), point === "cache" ? 0 : 1, point);
    assert.equal(site.count("readOfficialSummary"), 0, point);
    assert.equal(storage.data[STORAGE_KEY], undefined);
    assert.equal(tab.last("triage.done")?.failure?.code, "TRIAGE_LIST_CLEARED");
  }
});

test("第一步：逐个取官方总结，两项之间隔 1 秒；已有定论的不再问；观看进度不进请求", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 3, dropped: 0, items: [listItem(ids[0]), listItem(ids[1]), listItem(ids[2], { paidChecked: false })] } }),
    officialSummary: officialOk,
  });
  const { service, timers, page } = setup({ site });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const running = service.handle(confirmed("official"), tab.listener);
  assert.ok(await until(() => site.count("readOfficialSummary") === 1));
  assert.equal(site.count("readVideoInfo"), 0, "列表里确认过付费状态、带媒体版本的，不再读视频信息");
  await tick(timers);
  assert.ok(await until(() => site.count("readOfficialSummary") === 2));
  await tick(timers);
  await running;
  assert.equal(site.count("readOfficialSummary"), 3);
  assert.equal(site.count("readVideoInfo"), 1, "没确认过付费状态的先读一次视频信息");
  assert.equal(tab.last("triage.done")?.done, 3);
  const state = await service.state();
  assert.equal(state.official[keyOf(ids[0])]?.status, "ok");
  assert.ok(state.official[keyOf(ids[0])]?.fingerprint);

  // 再点一次：都有定论了，不发请求。
  await service.handle(confirmed("official"), tab.listener);
  assert.equal(site.count("readOfficialSummary"), 3);
  assert.equal(tab.last("triage.started")?.total, 0);
});

test("第一步：被平台限流就整批停下，后面的不读", async () => {
  let calls = 0;
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 3, dropped: 0, items: ids.slice(0, 3).map((id) => listItem(id)) } }),
    officialSummary: () => ((calls += 1) === 2 ? failed("RATE_LIMITED") : officialOk()),
  });
  const { service, timers, page } = setup({ site });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const running = service.handle(confirmed("official"), tab.listener);
  await tick(timers);
  await running;
  assert.equal(site.count("readOfficialSummary"), 2);
  assert.equal(tab.last("triage.done")?.stop, "rate-limited");
});

test("第一步：点停止不再开始新的，正在读的读完存下", async () => {
  let release: (value: SiteResult<never>) => void = () => {};
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 2, dropped: 0, items: [listItem(ids[0]), listItem(ids[1])] } }),
    officialSummary: () => new Promise((resolve) => void (release = resolve as never)),
  });
  const { service, page } = setup({ site });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const running = service.handle(confirmed("official"), tab.listener);
  assert.ok(await until(() => site.count("readOfficialSummary") === 1));
  await service.handle({ type: "triage.stop" }, tab.listener);
  release(officialOk() as never);
  await running;
  assert.equal(site.count("readOfficialSummary"), 1);
  assert.equal(tab.last("triage.done")?.stop, "stopped");
  assert.equal((await service.state()).official[keyOf(ids[0])]?.status, "ok");
});

test("重开粗筛读到旧判断时按星数显示，本机原记录保留旧值", async () => {
  const item = listItem(ids[0]);
  const site = fakeSiteService({ watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }) });
  const { service, harness, page } = setup({ site });
  const old = { summary: "讲了一件事", verdict: "看概览就够", reason: "要点在概览里" };
  await harness.store.save({ videoKey: item.videoKey, analysis: { verdict: old } });
  await service.handle({ type: "triage.start", step: "list" }, page("p1").listener);
  assert.deepEqual((await service.state()).verdicts[item.videoKey], { ...old, verdict: 2 });
  assert.deepEqual((await harness.store.find(item.videoKey))?.analysis.verdict, old);
});

test("第二步：只发模型请求，不向平台读；结论跟着概览存下", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 2, dropped: 0, items: [listItem(ids[0]), listItem(ids[1])] } }),
    officialSummary: officialOk,
  });
  const { service, harness, timers, page, ensured, materials } = setup({ site, respond: (ask) => (ask.isVerdict ? verdictReply("讲了一件事", 1) : undefined) });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const first = service.handle(confirmed("official"), tab.listener);
  await tick(timers);
  await first;
  const before = site.calls.length;
  await service.handle(confirmed("verdict"), tab.listener);
  assert.equal(site.calls.length, before, "写结论不向平台读");
  assert.deepEqual(ensured, [], "写结论不取字幕");
  assert.equal(harness.verdictAsks().length, 2);
  // 观看进度不进写结论的材料，也不进发给模型的请求：列表项的进度是 PROGRESS 秒、标成看完了。
  assert.equal(materials.length, 2);
  for (const read of materials) {
    const material = JSON.stringify(await read(refOf(ids[0])));
    assert.doesNotMatch(material, /progress|finished/, "材料里没有观看进度的字段");
    assert.ok(!material.includes(String(PROGRESS)), "材料里没有观看进度的值");
  }
  assert.ok(!harness.verdictAsks().some((ask) => JSON.stringify(ask.request).includes(String(PROGRESS))), "发给模型的请求里没有观看进度");
  const state = await service.state();
  assert.equal(state.verdicts[keyOf(ids[0])]?.verdict, 1);
  assert.equal(tab.last("triage.done")?.done, 2);
});

/** 取完官方总结以后把存下的提纲换成给定的，再走第二步，交回写结论拿到的材料和发给模型的请求。 */
async function verdictWithStoredOutline(outline: unknown, summary = "官方摘要") {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0])] } }),
    officialSummary: officialOk,
  });
  const { service, harness, storage, page, materials } = setup({ site, respond: (ask) => (ask.isVerdict ? verdictReply("讲了一件事", 1) : undefined) });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  const stored = storage.data[STORAGE_KEY] as { official: Record<string, Record<string, unknown>> };
  const record = stored.official[keyOf(ids[0])];
  assert.ok(record?.fingerprint, "官方总结存下了，带着指纹");
  Object.assign(record, { outline, summary });
  await service.handle(confirmed("verdict"), tab.listener);
  assert.equal(materials.length, 1);
  return { reply: await materials[0]!(refOf(ids[0])), asks: harness.verdictAsks() };
}

test("第二步：粗筛存的提纲读回时先核对，形状不对的段丢掉，不进写结论的材料", async () => {
  const good = { title: "样例好段", timestamp: 10, points: [{ timestamp: 12, content: "样例好要点" }] };
  const bad = [
    null,
    "样例散字",
    { title: 7, timestamp: 1, points: [] },
    { title: "样例坏起点", timestamp: "30", points: [] },
    { title: "样例缺要点", timestamp: null },
    { title: "样例坏要点", timestamp: null, points: [{ content: "缺起点" }] },
  ];
  const { reply, asks } = await verdictWithStoredOutline([bad[0], good, ...bad.slice(1)]);
  assert.equal(reply.ok, false);
  assert.deepEqual(reply.ok ? null : reply.official?.outline, [good]);
  assert.equal(asks.length, 1);
  const request = JSON.stringify(asks[0]!.request);
  assert.ok(request.includes("样例好段"), "合法的段进了请求");
  for (const title of ["样例坏起点", "样例缺要点", "样例坏要点"]) assert.ok(!request.includes(title), `${title}没进请求`);
});

test("第二步：粗筛存的提纲全不合法、摘要也空着时，按没有官方总结处理，不发模型请求", async () => {
  const { reply, asks } = await verdictWithStoredOutline([{ title: "样例缺要点", timestamp: null }, null], "");
  assert.equal(reply.ok ? null : reply.code, "NO_OFFICIAL_SUMMARY");
  assert.equal(asks.length, 0);
});

test("第二步：页面都关了撤掉还在排队的；已经发出的那次照常收尾、存下，收尾前再点回正在收尾，之后不重发", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 3, dropped: 0, items: ids.slice(0, 3).map((id) => listItem(id)) } }),
    officialSummary: officialOk,
  });
  const releases: (() => void)[] = [];
  const respond: Respond = (ask) =>
    ask.isVerdict ? new Promise((resolve) => void releases.push(() => resolve(verdictReply()))) : undefined;
  const { service, harness, timers, page } = setup({ site, respond, verdictConcurrency: 1 });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  const first = service.handle(confirmed("official"), tab.listener);
  await tick(timers);
  await tick(timers);
  await first;

  const writing = service.handle(confirmed("verdict"), tab.listener);
  assert.ok(await until(() => harness.verdictAsks().length === 1));
  service.leave("p1");

  const again = page("p2");
  await service.handle(confirmed("verdict"), again.listener);
  assert.equal(again.last("triage.refused")?.failure.code, "BATCH_RUNNING", "在途的那次收尾前不另开一轮");
  for (const release of releases.splice(0)) release();
  await writing;
  assert.equal(harness.verdictAsks().length, 1, "排队的没发出去");
  assert.equal(Object.keys((await service.state()).verdicts).length, 1, "在途的那次照常存下");

  const delayed = page("late");
  await service.handle({ type: "triage.watch", step: "verdict" }, delayed.listener);
  assert.deepEqual(delayed.events, [{ type: "triage.idle" }], "收到旧状态的新页面不会重启已经停下的任务");
  assert.equal(harness.verdictAsks().length, 1);
  const second = service.handle(confirmed("verdict"), again.listener);
  for (let round = 0; round < 2; round += 1) {
    assert.ok(await until(() => releases.length === 1));
    for (const release of releases.splice(0)) release();
  }
  await second;
  assert.equal(harness.verdictAsks().length, 3, "三个视频各写一次，已经写好的不重发");
  assert.equal(Object.keys((await service.state()).verdicts).length, 3);
});

test("第二步：登记还没回来时停下这一轮，回来以后撤掉刚建的任务，不发模型请求、不存结论", async () => {
  const { promise: registerGate, resolve: release } = deferred();
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0])] } }),
    officialSummary: officialOk,
  });
  const { service, harness, page } = setup({ site, registerGate, respond: (ask) => (ask.isVerdict ? verdictReply() : undefined) });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  const writing = service.handle(confirmed("verdict"), tab.listener);
  assert.ok(await until(() => tab.last("triage.started")?.step === "verdict"));
  await service.handle({ type: "triage.stop" }, tab.listener);
  release();
  await writing;
  assert.equal(harness.verdictAsks().length, 0, "没有发模型请求");
  assert.equal(harness.tasks.list().length, 0, "刚建的任务撤掉了");
  assert.deepEqual((await service.state()).verdicts, {}, "没有存下结论");
  assert.equal(tab.last("triage.done")?.stop, "stopped");
});

test("第二步：登记还没回来时最后一个页面走了，同样不发模型请求", async () => {
  const { promise: registerGate, resolve: release } = deferred();
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0])] } }),
    officialSummary: officialOk,
  });
  const { service, harness, page } = setup({ site, registerGate, respond: (ask) => (ask.isVerdict ? verdictReply() : undefined) });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  const writing = service.handle(confirmed("verdict"), tab.listener);
  assert.ok(await until(() => tab.last("triage.started")?.step === "verdict"));
  service.leave("p1");
  release();
  await writing;
  assert.equal(harness.verdictAsks().length, 0);
  assert.equal(harness.tasks.list().length, 0);
});

test("写结论登记期间清空缓存，旧任务不能在清除后开始生成", async () => {
  const wait = deferred();
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0])] } }),
    officialSummary: officialOk,
  });
  const { service, harness, page } = setup({ site, registerGate: wait.promise, respond: () => verdictReply() });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  const writing = service.handle(confirmed("verdict"), tab.listener);
  assert.ok(await until(() => tab.last("triage.started")?.step === "verdict"));
  await harness.guard.clear("cache", () => {});
  wait.resolve();
  await writing;
  assert.equal(harness.verdictAsks().length, 0);
  assert.equal(harness.tasks.list().length, 0);
});

test("确认后同一个视频换版或总结改变：在登记前或取材料前发现，都不发模型请求", async () => {
  for (const point of ["freeze", "register", "summary"] as const) {
    const wait = deferred();
    const item = listItem(ids[0]);
    const site = fakeSiteService({
      watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
      officialSummary: officialOk,
    });
    const gate = point === "freeze" ? { freezeGate: wait.promise } : { registerGate: wait.promise };
    const { service, storage, harness, page } = setup({ site, ...gate, respond: () => verdictReply() });
    const tab = page("p1");
    await service.handle({ type: "triage.start", step: "list" }, tab.listener);
    await service.handle(confirmed("official"), tab.listener);
    const writing = service.handle(confirmed("verdict"), tab.listener);
    if (point !== "freeze") assert.ok(await until(() => tab.last("triage.started")?.step === "verdict"));
    else await nextTurn();
    const state = storage.data[STORAGE_KEY] as { list: { items: WatchLaterItem[] }; official: Record<string, { fingerprint: string }> };
    if (point === "summary") state.official[item.videoKey]!.fingerprint = "changed";
    else state.list.items = [{ ...item, mediaVersion: "新版本" }];
    wait.resolve();
    await writing;
    assert.equal(harness.verdictAsks().length, 0);
    assert.equal(harness.tasks.list().length, 0);
    if (point === "freeze") assert.equal(tab.last("triage.refused")?.failure.code, "TRIAGE_LIST_CHANGED");
    else assert.equal(tab.last("triage.done")?.stop, "stopped");
  }
});

test("第二步：AI 服务没设置好时不开始", async () => {
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [listItem(ids[0])] } }),
    officialSummary: officialOk,
  });
  const { service, page, setReady } = setup({ site });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  setReady(false);
  await service.handle(confirmed("verdict"), tab.listener);
  assert.equal(tab.last("triage.refused")?.failure.code, "NO_AI_CONFIG");
});

// 本窗口全部生成

const watchUrl = (id: string, page?: number) => `https://www.bilibili.com/video/${id}/${page ? `?p=${page}` : ""}`;

const statuses = (event: Extract<BatchOut, { type: "window.state" }> | undefined): WindowEntryStatus[] => event?.run?.entries.map((entry) => entry.status) ?? [];

test("清点：只看地址和标题、本机概览和任务表，不向平台读；跳过已有概览的，同一视频只算一次", async () => {
  const tabs = [
    { url: watchUrl(ids[0]), title: "第一个_哔哩哔哩_bilibili" },
    { url: watchUrl(ids[0]), title: "重复的" },
    { url: watchUrl(ids[1]), title: "第二个" },
    { url: "https://www.bilibili.com/", title: "首页" },
  ];
  const { service, harness, site, ensured, page } = setup({ tabs });
  await harness.generate({ video: keyOf(ids[1]) }).result;
  const before = ensured.length;
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const counted = panel.last("window.counted");
  assert.deepEqual(counted?.items, [
    { video: keyOf(ids[0]), title: "第一个", state: "to-generate" },
    { video: keyOf(ids[1]), title: "第二个", state: "existing" },
  ]);
  assert.equal(site.calls.length, 0);
  assert.equal(ensured.length, before);
});

test("没有页面读取的构建：YouTube 标签页列出来、标成需逐个打开，开始生成时不进批量，也不读它", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  const tabs = [
    { url: watchUrl(ids[0]), title: "第一个" },
    { url: tube, title: "(3) 样例英文讲座 - YouTube" },
  ];
  const { service, ensured, page } = setup({ tabs });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  assert.deepEqual(panel.last("window.counted")?.items, [
    { video: keyOf(ids[0]), title: "第一个", state: "to-generate" },
    { video: "youtube:jmSample0001", title: "样例英文讲座", state: "open-each" },
  ]);
  const before = ensured.length;
  void service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => ensured.length > before));
  assert.ok(!ensured.slice(before).some((video) => String(video).startsWith("youtube:")));
});

test("有页面读取：YouTube 标签页照常进批量，经它所在的标签页读，读到了就生成", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  const tabs = [
    { url: watchUrl(ids[0]), title: "第一个" },
    { url: tube, title: "样例英文讲座 - YouTube" },
  ];
  const { service, timers, ensured, pageReads, page } = setup({ tabs, pageRead: (ref) => ({ ok: true, value: transcriptView(ref) }) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  assert.deepEqual(
    panel.last("window.counted")?.items.map((item) => item.state),
    ["to-generate", "to-generate"],
  );
  void service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => ensured.includes(keyOf(ids[0]))));
  await tick(timers);
  assert.ok(await until(() => pageReads.length === 1));
  assert.deepEqual(pageReads, [["youtube:jmSample0001", 2]]);
  assert.ok(!ensured.slice(0, 1).some((video) => String(video).startsWith("youtube:")), "B 站以外的不走直接读");
  assert.ok(await until(() => panel.last("window.state")?.run?.entries.every((entry) => entry.status === "completed") === true), "两个都生成完");
});

test("有页面读取：页面一直没准备好，问几次就报暂时读不了，只算这一项，后面的照做", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  const tabs = [
    { url: tube, title: "样例英文讲座 - YouTube" },
    { url: watchUrl(ids[0]), title: "第一个" },
  ];
  const { service, timers, ensured, pageReads, page } = setup({ tabs, pageRead: () => ({ later: "ad" }) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  void service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  for (let wait = 1; wait < 3; wait += 1) {
    assert.ok(await until(() => timers.due(PAGE_WAIT_MS) > 0), `第 ${wait} 次隔一会儿再问`);
    timers.fire(PAGE_WAIT_MS);
  }
  assert.ok(await until(() => pageReads.length === 3));
  const entry = () => panel.last("window.state")?.run?.entries.find((item) => item.video === "youtube:jmSample0001");
  assert.ok(await until(() => entry()?.status === "failed"));
  assert.equal(entry()?.failure?.code, "UNAVAILABLE");
  await tick(timers);
  assert.ok(await until(() => ensured.includes(keyOf(ids[0]))), "后面的照做");
  assert.equal(panel.last("window.state")?.run?.stop, undefined);
});

test("有页面读取：YouTube 那一项读不成以后点重试，再经它所在的标签页读，读到了就生成", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  let ready = false;
  const { service, timers, pageReads, page } = setup({ tabs: [{ url: tube, title: "样例英文讲座 - YouTube" }], pageRead: (ref) => (ready ? { ok: true, value: transcriptView(ref) } : { later: "no-page" }) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  void service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  const entry = () => panel.last("window.state")?.run?.entries[0];
  for (let wait = 1; wait < 3; wait += 1) {
    assert.ok(await until(() => timers.due(PAGE_WAIT_MS) > 0));
    timers.fire(PAGE_WAIT_MS);
  }
  assert.ok(await until(() => entry()?.status === "failed"));
  ready = true;
  await service.handle({ type: "window.retry", windowId: 7, video: videoKey({ platform: "youtube", videoId: "jmSample0001" }) }, panel.listener);
  assert.deepEqual(pageReads.at(-1), ["youtube:jmSample0001", 1], "重试也经它所在的标签页读");
  assert.ok(await until(() => entry()?.status === "completed"), "读到了就生成");
});

test("有页面读取：YouTube 那一项生成失败、关掉它的标签页以后点重试，本机有字幕就直接用，照样生成", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  const tabs = [{ url: tube, title: "样例英文讲座 - YouTube" }];
  let read = false;
  let broken = true;
  const { service, pageReads, page } = setup({
    tabs,
    // 经页面读到过以后，字幕就在本机了。
    pageRead: (ref) => ((read = true), { ok: true, value: transcriptView(ref) }),
    cached: () => read,
    respond: (ask) => {
      if (broken && !ask.isVerdict) throw Object.assign(new Error("网络断了"), { code: "NETWORK" });
      return undefined;
    },
  });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  await service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  const entry = () => panel.last("window.state")?.run?.entries[0];
  assert.ok(await until(() => entry()?.status === "failed"), "生成失败");
  assert.equal(pageReads.length, 1);
  tabs.splice(0);
  broken = false;
  await service.handle({ type: "window.retry", windowId: 7, video: videoKey({ platform: "youtube", videoId: "jmSample0001" }) }, panel.listener);
  assert.ok(await until(() => entry()?.status === "completed"), `本机的字幕照样能生成，现在是 ${JSON.stringify(entry())}`);
  assert.equal(pageReads.length, 1, "标签页关了，不再经页面读");
});

test("有页面读取：标签页关了、本机也没有字幕时点重试，照旧报视频已换", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  const tabs = [{ url: tube, title: "样例英文讲座 - YouTube" }];
  const { service, page } = setup({ tabs, pageRead: () => ({ ok: false, code: "UNAVAILABLE" }) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  await service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  const entry = () => panel.last("window.state")?.run?.entries[0];
  assert.ok(await until(() => entry()?.status === "failed"));
  tabs.splice(0);
  await service.handle({ type: "window.retry", windowId: 7, video: videoKey({ platform: "youtube", videoId: "jmSample0001" }) }, panel.listener);
  assert.equal(entry()?.status, "failed");
  assert.equal(entry()?.failure?.code, "VIDEO_CHANGED");
});

test("有页面读取：全部停止以后点重试，页面先说稍后再来，重试照样隔一会儿再问，读到就生成", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  let answers: ("later" | "ok")[] = [];
  const { service, timers, pageReads, page } = setup({
    tabs: [{ url: tube, title: "样例英文讲座 - YouTube" }],
    pageRead: (ref) => (answers.shift() === "ok" ? { ok: true, value: transcriptView(ref) } : { later: "ad" }),
  });
  const panel = page("panel");
  const video = videoKey({ platform: "youtube", videoId: "jmSample0001" });
  const entry = () => panel.last("window.state")?.run?.entries[0];
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => timers.due(PAGE_WAIT_MS) > 0), "页面没准备好，隔一会儿再问");
  await service.handle({ type: "window.stop", windowId: 7 }, panel.listener);
  await running;
  assert.equal(pageReads.length, 1, "停下以后不再读页面，不会又替用户点开一次文字稿面板");
  assert.ok(await until(() => entry()?.status === "canceled"), `停下了，现在是 ${JSON.stringify(entry())}`);

  answers = ["later", "ok"];
  const asked = pageReads.length;
  const retried = service.handle({ type: "window.retry", windowId: 7, video }, panel.listener);
  assert.ok(await until(() => timers.due(PAGE_WAIT_MS) > 0), "重试不拿已经停下的那一批的信号，照样隔一会儿再问");
  timers.fire(PAGE_WAIT_MS);
  await retried;
  assert.equal(pageReads.length, asked + 2);
  assert.ok(await until(() => entry()?.status === "completed"), "读到了就生成");
});

test("有页面读取：重试等页面的时候点全部停止，马上不等了，也不生成", async () => {
  const tube = "https://www.youtube.com/watch?v=jmSample0001";
  let later = false;
  const { service, harness, timers, pageReads, page } = setup({
    tabs: [{ url: tube, title: "样例英文讲座 - YouTube" }],
    pageRead: () => (later ? { later: "ad" } : { ok: false, code: "UNAVAILABLE" }),
  });
  const panel = page("panel");
  const video = videoKey({ platform: "youtube", videoId: "jmSample0001" });
  const entry = () => panel.last("window.state")?.run?.entries[0];
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  await service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => entry()?.status === "failed"));

  later = true;
  const retried = service.handle({ type: "window.retry", windowId: 7, video }, panel.listener);
  assert.ok(await until(() => timers.due(PAGE_WAIT_MS) > 0));
  const asked = pageReads.length;
  await service.handle({ type: "window.stop", windowId: 7 }, panel.listener);
  await retried;
  assert.equal(entry()?.status, "canceled");
  assert.equal(pageReads.length, asked, "停下以后不再读页面");
  assert.equal(timers.due(PAGE_WAIT_MS), 0, "不再等页面");
  assert.equal(harness.tasks.list().length, 0, "没登记生成任务");
});

test("确认后逐个读字幕、两项之间隔 1 秒，新生成的都出结果；关掉侧边栏照常做完，重开时接上", async () => {
  const tabs = ids.slice(0, 3).map((id) => ({ url: watchUrl(id), title: id }));
  const { service, harness, timers, ensured, page } = setup({ tabs });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  const read = () => new Set(ensured).size;
  assert.ok(await until(() => read() === 1));
  service.leave("panel");
  await tick(timers);
  assert.ok(await until(() => read() === 2));
  await tick(timers);
  await running;
  for (const id of ids.slice(0, 3)) assert.ok(await until(async () => Boolean(await harness.record(keyOf(id)))), id);

  const reopened = page("panel-2");
  await service.handle({ type: "window.watch", windowId: 7 }, reopened.listener);
  assert.ok(await until(() => statuses(reopened.last("window.state")).every((status) => status === "completed")));
  assert.equal(statuses(reopened.last("window.state")).length, 3);
  assert.equal(panel.events.filter((event) => event.type === "window.state").length > 0, true);
});

test("读字幕被限流就整批停下，没轮到的记成停掉，可以单独重来", async () => {
  const tabs = ids.slice(0, 3).map((id) => ({ url: watchUrl(id), title: id }));
  const { service, harness, timers, page } = setup({ tabs, ensureFails: { [ids[0]]: "RATE_LIMITED" } });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  await service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  const state = panel.last("window.state");
  assert.equal(state?.run?.stop, "rate-limited");
  assert.deepEqual(statuses(state), ["failed", "canceled", "canceled"]);
  assert.equal(timers.due(1000), 0);

  await service.handle({ type: "window.retry", windowId: 7, video: keyOf(ids[1]) }, panel.listener);
  assert.ok(await until(() => statuses(panel.last("window.state"))[1] === "completed"));
  assert.ok(await harness.record(keyOf(ids[1])));
});

test("全部停止：正在生成的停下，没轮到的不再开始", async () => {
  const tabs = ids.slice(0, 3).map((id) => ({ url: watchUrl(id), title: id }));
  const { service, harness, page } = setup({ tabs, respond: (ask) => hang(ask.request.signal) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => harness.chunkAsks().length >= 1));
  await service.handle({ type: "window.stop", windowId: 7 }, panel.listener);
  await running;
  assert.ok(await until(() => statuses(panel.last("window.state")).every((status) => status === "canceled")));
  assert.equal(panel.last("window.state")?.run?.stopping, false);
  assert.equal(harness.tasks.list().filter((task) => task.state === "running").length, 0);
});

test("密钥锁定：所有窗口批次中止，再次解锁后不续跑", async () => {
  const tabs = ids.slice(0, 3).map((id) => ({ url: watchUrl(id), title: id }));
  const { service, harness, page } = setup({ tabs, respond: (ask) => hang(ask.request.signal) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => harness.chunkAsks().length >= 1));
  const count=harness.chunkAsks().length;
  service.stopAll();
  await running;
  assert.ok(await until(() => statuses(panel.last("window.state")).every((status) => status === "canceled")));
  assert.equal(panel.last("window.state")?.run?.stopping, false);
  assert.equal(harness.chunkAsks().length,count);
  assert.equal(harness.tasks.list().filter((task) => task.state === "running").length, 0);
});

test("清除了本机数据：这一批不再读下一个，也不再登记新的任务", async () => {
  const tabs = ids.slice(0, 3).map((id) => ({ url: watchUrl(id), title: id }));
  const { service, harness, timers, ensured, page } = setup({ tabs, respond: (ask) => hang(ask.request.signal) });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => harness.chunkAsks().length >= 1));
  // 设置页清除：先停下在跑的任务，再在闸门里清。
  harness.tasks.cancelAll({ code: "LOCAL_DATA_CLEARED" });
  await harness.guard.clear("cache", async () => {});
  await tick(timers);
  await running;
  assert.equal(new Set(ensured).size, 1, "清除以后没再读字幕");
  assert.deepEqual(statuses(panel.last("window.state")).slice(1), ["canceled", "canceled"]);
  assert.equal(harness.tasks.list().filter((task) => task.state === "running").length, 0);
});

test("取定配置、登记的工夫点了全部停止：回来以后不开始生成", async () => {
  const { promise: freezeGate, resolve: release } = deferred();
  const tabs = [{ url: watchUrl(ids[0]), title: "一" }];
  const { service, harness, ensured, page } = setup({ tabs, freezeGate });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => ensured.length === 1));
  await service.handle({ type: "window.stop", windowId: 7 }, panel.listener);
  release();
  await running;
  assert.ok(await until(() => statuses(panel.last("window.state"))[0] === "canceled"));
  assert.equal(harness.chunkAsks().length, 0, "没有发模型请求");
  assert.equal(harness.tasks.list().length, 0, "没有留下任务");
});

test("登记任务还没回来时点了全部停止：回来以后撤掉刚建的任务，不开始生成", async () => {
  const { promise: registerGate, resolve: release } = deferred();
  const tabs = [{ url: watchUrl(ids[0]), title: "一" }];
  const { service, harness, ensured, page } = setup({ tabs, registerGate });
  const panel = page("panel");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  const running = service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => ensured.length === 1));
  // 取定配置走完，正卡在登记上。
  await nextTurn();
  await service.handle({ type: "window.stop", windowId: 7 }, panel.listener);
  release();
  await running;
  assert.ok(await until(() => statuses(panel.last("window.state"))[0] === "canceled"));
  assert.equal(harness.chunkAsks().length, 0, "没有发模型请求");
  assert.equal(harness.tasks.list().length, 0, "刚建的任务撤掉了");
  assert.equal(await harness.record(keyOf(ids[0])), null, "没有存下概览");
});

test("没有清点过、或者 AI 服务没设置好时不开始；有一批在跑时不另开", async () => {
  const tabs = [{ url: watchUrl(ids[0]), title: "一" }];
  const { service, page, setReady } = setup({ tabs, respond: (ask) => hang(ask.request.signal) });
  const panel = page("panel");
  await service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.equal(panel.last("window.refused")?.failure.code, "BATCH_NOT_COUNTED");
  await service.handle({ type: "window.count", windowId: 7 }, panel.listener);
  setReady(false);
  await service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.equal(panel.last("window.refused")?.failure.code, "NO_AI_CONFIG");
  setReady(true);
  void service.handle({ type: "window.start", windowId: 7 }, panel.listener);
  assert.ok(await until(() => statuses(panel.last("window.state"))[0] === "running"));
  const other = page("other");
  await service.handle({ type: "window.count", windowId: 7 }, other.listener);
  await service.handle({ type: "window.start", windowId: 7 }, other.listener);
  assert.equal(other.last("window.refused")?.failure.code, "BATCH_RUNNING");
  await service.handle({ type: "window.stop", windowId: 7 }, panel.listener);
});

test("标签页标题去掉站名后缀，空的用视频号顶上", () => {
  assert.equal(titleOfTab("一个视频_哔哩哔哩_bilibili", "BV"), "一个视频");
  assert.equal(titleOfTab("  ", "BV1Sample101"), "BV1Sample101");
});

test("速览列表没给 MID 时，先把缓存里的 UP 主和新视频信息对上。冲突后只有再次确认才查新的官方总结", async () => {
  const { channel: _channel, ...item } = listItem(ids[0], { paidChecked: false, mediaVersion: "1200" });
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    videoInfo: (ref) => ({ ok: true, value: sampleInfo(ref, { mediaVersion: "1200", channel: { platform: "bilibili", channelId: "202" } }) }),
    officialSummary: officialOk,
  });
  const { service, page, cacheReads, harness } = setup({
    site, respond: () => verdictReply(),
    cachedSummary: (ref) => ok({
      ...transcriptView(ref),
      info: { ...transcriptView(ref).info, title: "缓存旧标题", author: "缓存旧作者", channel: { platform: "bilibili", channelId: "101" } },
      official: { status: "ok", summary: "旧作者的总结", outline: [], fingerprint: "old" },
    }),
  });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  const first = tab.last("triage.item");
  assert.equal(first?.failure?.code, "VIDEO_CHANGED");
  assert.equal(first?.official?.status, "failed");
  assert.equal(first?.official?.summary, undefined);
  assert.equal(site.count("readVideoInfo"), 1);
  assert.equal(site.count("readOfficialSummary"), 0);
  assert.equal(harness.verdictAsks().length, 0);
  assert.equal(cacheReads.length, 1);
  await service.handle(confirmed("official"), tab.listener);
  assert.equal(site.count("readVideoInfo"), 2);
  assert.equal(site.count("readOfficialSummary"), 1);
  assert.equal(cacheReads.length, 1, "同一项不再复用有冲突的缓存");
  assert.equal((await service.state()).official[item.videoKey]?.summary, "官方摘要");
  assert.equal(harness.verdictAsks().length, 0);
  await service.handle(confirmed("verdict"), tab.listener);
  assert.equal(harness.verdictAsks().length, 1);
  const request = JSON.stringify(harness.verdictAsks()[0]?.request);
  assert.ok(request.includes("官方摘要"));
  assert.doesNotMatch(request, /旧作者|缓存旧标题|4321/);
  assert.equal(cacheReads.length, 1);
});

test("速览只把已确认同一份的本机平台字幕资料补到本轮显示，不覆盖有值的名称，也不写回列表", async () => {
  const item = listItem(ids[0], { title: "", ownerName: "新昵称", mediaVersion: "1200" });
  const site = fakeSiteService({ watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }) });
  const { service, page, cacheReads, harness } = setup({
    site,
    cachedSummary: (ref, version) => {
      assert.equal(version, "1200");
      return ok({
        ...transcriptView(ref),
        info: { title: "可核对的标题", author: "旧昵称", durationSec: 300, description: "不带给速览", channel: item.channel!,
          segments: [{ index: 1, durationSec: 300, title: "第一段" }] },
        official: { status: "ok", summary: "已存总结", outline: [], fingerprint: "same" },
      });
    },
  });
  const tab = page("p1");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  const shown = tab.last("triage.item")?.display;
  assert.equal(shown?.title, "可核对的标题");
  assert.equal(shown?.ownerName, undefined);
  assert.doesNotMatch(JSON.stringify(shown), /旧昵称|不带给速览|4321/);
  assert.equal((await service.state()).list?.items[0]?.title, "");
  assert.equal((await service.state()).list?.items[0]?.ownerName, "新昵称");
  assert.deepEqual(cacheReads, [item.videoKey]);
  assert.equal(site.calls.length, 1);
  assert.equal(harness.verdictAsks().length, 0);
});

test("作者冲突写入后重开，下一次确认避开旧缓存；若新详情连 CID 都变了，提示改为重读列表", async () => {
  const { channel: _channel, ...item } = listItem(ids[0], { paidChecked: false });
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    videoInfo: (ref) => ({ ok: true, value: sampleInfo(ref, { channel: { platform: "bilibili", channelId: "202" } }) }),
    officialSummary: officialOk,
  });
  const cachedSummary = (ref: VideoRef) => ok({
    ...transcriptView(ref),
    info: { ...transcriptView(ref).info, channel: { platform: "bilibili" as const, channelId: "101" } },
    official: { status: "ok" as const, summary: "旧记录", outline: [], fingerprint: "old" },
  });
  const first = setup({ site, cachedSummary });
  const tab = first.page("initial");
  await first.service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await first.service.handle(confirmed("official"), tab.listener);
  const persisted = JSON.stringify(first.storage.data[STORAGE_KEY]);
  assert.equal(tab.last("triage.item")?.official?.skipTranscriptCache, true);
  for (const changed of [false, true]) {
    const freshSite = fakeSiteService({
      videoInfo: (ref) => ({ ok: true, value: sampleInfo(ref, { channel: { platform: "bilibili", channelId: "202" },
        ...(changed ? { mediaVersion: "other" } : {}) }) }),
      officialSummary: officialOk,
    });
    const again = setup({ site: freshSite, cachedSummary });
    again.storage.data[STORAGE_KEY] = JSON.parse(persisted);
    const reopened = again.page("reopened");
    await again.service.handle(confirmed("official"), reopened.listener);
    const record = reopened.last("triage.item")?.official;
    assert.deepEqual(again.cacheReads, []);
    assert.equal(freshSite.count("readVideoInfo"), 1);
    assert.equal(freshSite.count("readOfficialSummary"), changed ? 0 : 1);
    assert.equal(record?.skipTranscriptCache, true);
    if (changed) assert.equal(record?.reason, "TRIAGE_LIST_CHANGED");
    else assert.equal(record?.summary, "官方摘要");
    assert.equal(again.harness.verdictAsks().length, 0);
  }
});

test("没有可复用的本机总结时，照原流程取平台总结，不为核对其他缓存另开一轮", async () => {
  const { channel: _channel, ...item } = listItem(ids[0], { paidChecked: false });
  const site = fakeSiteService({
    watchLater: () => ({ ok: true, value: { total: 1, dropped: 0, items: [item] } }),
    officialSummary: officialOk,
  });
  const { service, page } = setup({
    site, cachedSummary: (ref) => ok({
      ...transcriptView(ref), info: { ...transcriptView(ref).info, channel: { platform: "bilibili", channelId: "101" } },
    }),
  });
  const tab = page("reading");
  await service.handle({ type: "triage.start", step: "list" }, tab.listener);
  await service.handle(confirmed("official"), tab.listener);
  assert.equal(tab.last("triage.item")?.official?.summary, "官方摘要");
  assert.equal(tab.last("triage.item")?.official?.skipTranscriptCache, true);
  assert.equal(site.count("readVideoInfo"), 1);
  assert.equal(site.count("readOfficialSummary"), 1);
});
