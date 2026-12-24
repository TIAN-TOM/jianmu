// 粗筛页的状态：别的页面正在跑一步时，打开这一页要接上那一步，而不只是开着端口；这一页刚读完列表时直接摆出第一步的确认，
// 重新打开时不弹；第二步没有可写的视频时说为什么；AI 服务没设置好时状态行带「打开设置」，打开时滚到 AI 服务那一节。数据都是自造的。
import assert from "node:assert/strict";
import { test } from "node:test";
import { signal } from "@preact/signals";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { orderedByRecommendation } from "../../../../src/pages/triage/order.ts";
import { createTriageState } from "../../../../src/pages/triage/state.ts";
import { triageTextOf } from "../../../../src/pages/triage/text.ts";
import type { UiLang } from "../../../../src/pages/shared/ui-lang.ts";
import type { PortHandlers } from "../../../../src/pages/shared/api.ts";
import type { BatchIn, TriageSnapshot } from "../../../../src/shared/messages/batch.ts";

function fakeApi(snapshot: TriageSnapshot, replies: Readonly<Record<string, unknown>> = {}) {
  const posted: BatchIn[] = [];
  const sent: { type: string; req: unknown }[] = [];
  let handlers: PortHandlers<"batch"> | null = null;
  const api = {
    send: async (type: string, req: unknown) => {
      sent.push({ type, req });
      const reply = replies[type];
      // 回复可以是函数：同一个测试里前后两次问到的不一样。
      return type in replies ? (typeof reply === "function" ? reply() : reply) : { ok: true, value: snapshot };
    },
    connect(_name: "batch", next: PortHandlers<"batch">) {
      handlers = next;
      return { post: (message: BatchIn) => (posted.push(message), true), close() {}, isOpen: () => true };
    },
  };
  return { api, posted, sent, emit: (event: Parameters<PortHandlers<"batch">["onEvent"]>[0]) => handlers?.onEvent(event) };
}

const KEYS = [videoKey({ platform: "bilibili", videoId: "BV1Sample001" }), videoKey({ platform: "bilibili", videoId: "BV1Sample002" })];
const LISTED: TriageSnapshot = {
  list: { fetchedAt: 1, count: 2, items: KEYS.map((key) => ({ videoKey: key, title: "样例标题", pageCount: 1, available: true })) },
  official: {},
  verdicts: {},
  running: null,
};
const OFFICIAL = { status: "ok", summary: "样例官方总结" };

const deps = { videoUrl: () => "", videoBase: () => "", download() {} };

test("确认和执行期间切换语言，只刷新文案，不重读列表、不改变确认范围", async () => {
  const lang = signal<UiLang>("zh");
  const fake = fakeApi(LISTED, { "config.check": { ok: true, value: { ready: true } } });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => lang.value });
  const listText = () => state.listStatus.value?.text ?? "";
  state.readList();
  assert.equal(listText(), "正在读取…");
  lang.value = "en";
  assert.equal(listText(), "Loading…");
  fake.emit({ type: "triage.done", step: "list", done: 2, total: 2, dropped: 1, state: LISTED });
  const videos = state.pending.value?.videos;
  for (const language of ["zh-Hant", "zh", "en"] as const) {
    lang.value = language;
    const t = triageTextOf(language);
    assert.equal(state.pending.value?.lines[0], t.askOfficial.request(2, 0));
    assert.ok(listText().endsWith(t.dropped(1).trimEnd()));
    assert.equal(state.officialStatus.value?.text, t.counts.join([t.counts.ok(0), t.counts.pending(2)]));
    assert.deepEqual(state.pending.value?.videos, videos);
  }
  assert.deepEqual(fake.sent, []);
  assert.deepEqual(fake.posted, [{ type: "triage.start", step: "list" }]);
  state.confirm();
  assert.deepEqual(fake.posted.at(-1), { type: "triage.start", step: "official", videos: KEYS });
  fake.emit({ type: "triage.started", step: "official", total: 2, skipped: 0, joined: true });
  lang.value = "zh";
  assert.match(state.officialStatus.value?.text ?? "", /另一个页面已在处理这一步/);
  fake.emit({ type: "triage.item", step: "official", video: KEYS[0]!, done: 1, official: { status: "ok", summary: "原始内容" } });
  lang.value = "en";
  assert.equal(state.officialStatus.value?.text, "Fetching 1 / 2…");
  state.stop();
  lang.value = "zh-Hant";
  assert.equal(state.officialStatus.value?.text, triageTextOf("zh-Hant").officialStopping);
  fake.emit({ type: "triage.done", step: "official", stop: "stopped", done: 1, total: 2 });
  lang.value = "en";
  assert.match(state.officialStatus.value?.text ?? "", /^Stopped.*1 \/ 2.*1 with an official summary/);
  await state.askVerdicts();
  const apiCalls = fake.sent.length;
  const posts = fake.posted.length;
  for (const language of ["en", "zh-Hant", "zh"] as const) {
    lang.value = language;
    const ask = triageTextOf(language).askVerdict;
    assert.equal(state.pending.value?.lines[0], ask.count(1));
    assert.equal(state.pending.value?.lines.at(-1), ask.skipNoOfficial(1));
    assert.deepEqual(state.pending.value?.videos, [KEYS[0]]);
    assert.equal(state.snapshot.value?.official[KEYS[0]!]?.summary, "原始内容");
  }
  assert.equal(fake.sent.length, apiCalls);
  assert.equal(fake.posted.length, posts);
  state.confirm();
  assert.deepEqual(fake.posted.at(-1), { type: "triage.start", step: "verdict", videos: [KEYS[0]] });
});

test("切换语言后，失败和完成提示跟着变，服务原话保留原文", async () => {
  const lang = signal<UiLang>("zh");
  const fake = fakeApi({ ...LISTED, running: "verdict" });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => lang.value });
  await state.load();
  const said = "Example service message";
  fake.emit({ type: "triage.started", step: "verdict", total: 1, skipped: 0, joined: false });
  fake.emit({ type: "triage.item", step: "verdict", video: KEYS[0]!, done: 1, failure: { code: "NEED_LOGIN", said } });
  fake.emit({ type: "triage.done", step: "verdict", done: 1, total: 1 });
  await nextTurn();
  lang.value = "en";
  assert.match(state.errors.value[KEYS[0]!]?.text ?? "", /^Couldn’t write a takeaway\. /);
  assert.equal(state.errors.value[KEYS[0]!]?.said, said);
  assert.equal(state.verdictStatus.value?.text, "Finished writing takeaways. 0 written, 1 failed.");
  assert.equal(state.verdictStatus.value?.tone, "warn");
  state.cleared();
  lang.value = "zh-Hant";
  assert.equal(state.listStatus.value?.text, triageTextOf("zh-Hant").cleared);
  assert.deepEqual(state.errors.value, {});
});

test("打开时别的页面正在取官方总结：只订阅已有任务，进度和收尾这一页都收得到", async () => {
  const fake = fakeApi({ list: { fetchedAt: 1, count: 0, items: [] }, official: {}, verdicts: {}, running: "official" });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  assert.deepEqual(fake.posted, [{ type: "triage.watch", step: "official" }]);
  fake.emit({ type: "triage.started", step: "official", total: 3, skipped: 0, joined: true });
  assert.equal(state.running.value, "official");
  assert.match(state.officialStatus.value?.text ?? "", /另一个页面已在处理这一步/);
  fake.emit({ type: "triage.done", step: "official", done: 3, total: 3 });
  assert.equal(state.running.value, null);
});

test("订阅时那一步刚好结束了：重读本机结果，回到可操作状态，不再开工", async () => {
  let reads = 0;
  const fake = fakeApi(LISTED, { "triage.state": () => ({ ok: true, value: ++reads === 1 ? { ...LISTED, running: "verdict" } : LISTED }) });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  state.stop();
  fake.emit({ type: "triage.idle" });
  await nextTurn();
  assert.equal(state.running.value, null);
  assert.equal(state.stopping.value, false);
  assert.equal(state.verdictStatus.value, null);
  assert.equal(reads, 2);
  assert.deepEqual(fake.posted, [{ type: "triage.watch", step: "verdict" }, { type: "triage.stop" }]);
});

test("清空、离开或重新加载后，迟到的旧列表不再出现，也不接上旧任务", async () => {
  for (const action of ["cleared", "dispose", "load", "readList"] as const) {
    const wait = deferred();
    let reads = 0;
    const fake = fakeApi(LISTED, { "triage.state": async () => {
      if (++reads === 1) {
        await wait.promise;
        return { ok: true, value: { ...LISTED, running: "verdict" } };
      }
      return { ok: true, value: { ...LISTED, list: null, running: null } };
    } });
    const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
    const pending = state.load();
    await state[action]();
    wait.resolve();
    await pending;
    assert.equal(state.items.value.length, 0, action);
    assert.equal(state.running.value, action === "readList" ? "list" : null, action);
    assert.deepEqual(fake.posted, action === "readList" ? [{ type: "triage.start", step: "list" }] : [], action);
  }
});

test("核对配置时清空数据或重读列表，旧的费用确认不能再开始写结论", async () => {
  for (const action of ["cleared", "dispose", "readList"] as const) {
    const wait = deferred();
    const fake = fakeApi({ ...LISTED, official: { [KEYS[0]!]: OFFICIAL } } as TriageSnapshot, {
      "config.check": async () => {
        await wait.promise;
        return { ok: true, value: { ready: true } };
      },
    });
    const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
    await state.load();
    const ask = state.askVerdicts();
    await state[action]();
    wait.resolve();
    await ask;
    assert.equal(state.pending.value, null, action);
    state.confirm();
    assert.ok(!fake.posted.some((message) => message.type === "triage.start" && message.step === "verdict"));
    if (action !== "readList") assert.equal(state.items.value.length, 0);
  }
});

test("取消费用确认、改选另一步后，较早发起的配置检查不能重新摆出确认", async () => {
  for (const action of ["cancel", "askOfficial"] as const) {
    const wait = deferred();
    let n = 0;
    const fake = fakeApi({ ...LISTED, official: { [KEYS[0]!]: OFFICIAL } } as TriageSnapshot, {
      "config.check": async () => {
        if (++n === 1) await wait.promise;
        return { ok: true, value: { ready: true } };
      },
    });
    const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
    await state.load();
    const late = state.askVerdicts();
    if (action === "cancel") await state.askVerdicts();
    state[action]();
    wait.resolve();
    await late;
    assert.equal(state.pending.value?.step, action === "cancel" ? undefined : "official");
  }
});

test("查看提炼范围时三种语言都要列出发送的字段和费用，不启动任务", async () => {
  const lang = signal<UiLang>("zh");
  const snapshot = { ...LISTED, official: { [KEYS[0]!]: OFFICIAL } };
  const fake = fakeApi(snapshot, { "config.check": { ok: true, value: { ready: true } } });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => lang.value });
  await state.load();
  await state.askVerdicts();
  for (const [language, scope] of [
    ["zh", /API 额度.*标题、简介、UP 主名、时长和官方总结.*模型服务.*不发送字幕或观看进度/],
    ["zh-Hant", /API 額度.*標題、簡介、UP 主名稱、片長及官方總結.*模型服務.*不會傳送字幕或觀看進度/],
    ["en", /API credit.*title, description, creator name, length and official summary.*model service.*doesn’t send subtitles or watch progress/],
  ] as const) {
    lang.value = language;
    assert.match(state.pending.value?.lines.join(" ") ?? "", scope);
    assert.deepEqual(state.pending.value?.videos, [KEYS[0]]);
  }
  state.cancel();
  assert.deepEqual(fake.posted, []);
});

test("只确认弹窗中列出的视频，中途加入第一步时按收尾补齐的材料计算费用", async () => {
  const fake = fakeApi({ ...LISTED, running: "official" }, { "config.check": { ok: true, value: { ready: true } } });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  fake.emit({ type: "triage.started", step: "official", total: 2, skipped: 0, joined: true });
  fake.emit({ type: "triage.item", step: "official", video: KEYS[1]!, official: { status: "ok", summary: "第二条" }, done: 2 });
  const complete = { ...LISTED, official: Object.fromEntries(KEYS.map((key) => [key, OFFICIAL])) } as TriageSnapshot;
  fake.emit({ type: "triage.done", step: "official", done: 2, total: 2, state: complete });
  await state.askVerdicts();
  assert.match(state.pending.value?.lines[0] ?? "", /2 个/);
  state.confirm();
  assert.deepEqual(fake.posted.at(-1), { type: "triage.start", step: "verdict", videos: KEYS });
});

test("确认后范围变了，刷新本机结果并让用户重新核对，不能自动重试", async () => {
  let reads = 0;
  const fake = fakeApi(LISTED, { "triage.state": () => ({
    ok: true, value: ++reads === 1 ? LISTED : { ...LISTED, official: { [KEYS[0]!]: OFFICIAL } },
  }) });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  state.askOfficial();
  state.confirm();
  assert.deepEqual(fake.posted, [{ type: "triage.start", step: "official", videos: KEYS }]);
  fake.emit({ type: "triage.refused", step: "official", failure: { code: "TRIAGE_LIST_CHANGED" } });
  await nextTurn();
  assert.equal(reads, 2);
  assert.equal(fake.posted.length, 1);
  assert.equal(state.running.value, null);
  assert.equal(state.pending.value, null);
  assert.match(state.officialStatus.value?.text ?? "", /待处理的视频有变化/);
  state.askOfficial();
  state.confirm();
  assert.deepEqual(fake.posted.at(-1), { type: "triage.start", step: "official", videos: [KEYS[1]] });
});

test("推荐视图只在主动点击后读取，推荐分相同的沿用原顺序，材料不足的留到后面", async () => {
  const a = videoKey({ platform: "bilibili", videoId: "BV1Sample331" });
  const b = videoKey({ platform: "bilibili", videoId: "BV1Sample332" });
  const c = videoKey({ platform: "bilibili", videoId: "BV1Sample333" });
  const d = videoKey({ platform: "bilibili", videoId: "BV1Sample334" });
  const list = [a, b, c, d].map((videoKey) => ({ videoKey }));
  const verdicts = {
    [a]: { summary: "材料不全", verdict: "信息不足" },
    [b]: { summary: "第一条", verdict: 4 },
    [c]: { summary: "第二条", verdict: 4 },
    [d]: { summary: "第三条", verdict: 4 },
  };
  const rows = orderedByRecommendation(list, verdicts, { [a]: 1, [c]: 0.3, [d]: 0.3 });
  assert.deepEqual(rows.map(({ item, score }) => [item.videoKey, score]), [[c, 4.3], [d, 4.3], [b, 4], [a, null]]);
  assert.deepEqual(list.map((item) => item.videoKey), [a, b, c, d]);
  assert.equal(verdicts[c]?.verdict, 4);

  const fake = fakeApi({ ...LISTED, list: { items: list, fetchedAt: 5, count: 4 }, verdicts }, {
    "ratings.triage": { ok: true, value: { fetchedAt: 5, adjustments: { [c]: 0.3 } } },
  });
  const exports: string[] = [];
  const state = createTriageState({ api: fake.api as never, ...deps, download: (_, text) => void exports.push(text), lang: () => "zh", now: () => 7 });
  await state.load();
  state.exportMarkdown();
  assert.deepEqual(fake.sent.map((entry) => entry.type), ["triage.state"]);
  await state.order.toggle();
  assert.deepEqual(fake.sent.at(-1), { type: "ratings.triage", req: {} });
  assert.deepEqual(state.order.view.value, { phase: "ready", adjustments: { [c]: 0.3 } });
  state.exportMarkdown();
  assert.equal(exports.length, 2);
  assert.ok(exports[0]?.length);
  assert.equal(exports[1], exports[0]);
  assert.doesNotMatch(exports[1]!, /4\.3|推荐分/);
  await state.order.toggle();
  assert.equal(state.order.view.value.phase, "off");
});

test("推荐排序等待时已关闭、清除、换列表或收到新评分，迟到的旧偏好不能再显示", async () => {
  for (const action of ["exit", "cleared", "dispose", "readList", "changed"] as const) {
    const hold = deferred();
    let n = 0;
    const fake = fakeApi(LISTED, { "ratings.triage": async () => {
      const first = ++n === 1;
      if (first) await hold.promise;
      return { ok: true, value: { fetchedAt: 1, adjustments: first ? { [KEYS[0]!]: 0.2 } : {} } };
    } });
    const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
    await state.load();
    const late = state.order.toggle();
    if (action === "exit") await state.order.toggle();
    else if (action === "changed") await state.order.refresh();
    else state[action]();
    hold.resolve();
    await late;
    assert.deepEqual(state.order.view.value, action === "changed" ? { phase: "ready", adjustments: {} } : { phase: "off" });
    assert.equal(fake.posted.length, action === "readList" ? 1 : 0);
  }
});

test("最后一条有原分的视频变为不可用，退出推荐并停止查询偏好", async () => {
  const first = KEYS[0]!;
  const fake = fakeApi({ ...LISTED, verdicts: { [first]: { summary: "先前的摘要", verdict: 4 } } }, {
    "ratings.triage": { ok: true, value: { fetchedAt: 1, adjustments: { [first]: 0.2 } } },
  });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  await state.order.toggle();
  assert.equal(state.order.view.value.phase, "ready");
  state.askOfficial();
  state.confirm();
  fake.emit({ type: "triage.item", step: "official", video: first, done: 1, unavailable: true });
  assert.equal(state.items.value[0]?.available, false);
  assert.equal(state.order.view.value.phase, "off");
  await state.order.refresh();
  assert.equal(fake.sent.filter((row) => row.type === "ratings.triage").length, 1);
});

test("另一页换过列表或本机读取失败，保留原顺序，下一次点击可以重试", async () => {
  const responses = [
    { ok: true, value: { fetchedAt: 6, adjustments: { [KEYS[0]!]: 1 } } },
    { ok: false, code: "BACKGROUND_FAILED" },
    { ok: true, value: { fetchedAt: 1, adjustments: {} } },
  ];
  const fake = fakeApi(LISTED, { "ratings.triage": () => responses.shift() });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  for (const phase of ["stale", "failed", "ready"]) {
    await state.order.toggle();
    assert.equal(state.order.view.value.phase, phase);
    assert.deepEqual(state.items.value, LISTED.list!.items);
  }
});

test("打开时没有在跑的一步：不连端口、不发消息", async () => {
  const fake = fakeApi({ list: null, official: {}, verdicts: {}, running: null });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  assert.deepEqual(fake.posted, []);
});

test("这一页读完列表直接摆出第一步的确认，照样先写数量；读列表失败不弹", async () => {
  const fake = fakeApi({ list: null, official: {}, verdicts: {}, running: null });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  state.readList();
  assert.deepEqual(fake.posted, [{ type: "triage.start", step: "list" }]);
  fake.emit({ type: "triage.started", step: "list", total: 0, skipped: 0, joined: false });
  fake.emit({ type: "triage.done", step: "list", done: 2, total: 2, state: LISTED });
  assert.equal(state.pending.value?.step, "official");
  assert.equal(state.pending.value?.lines[0], "会逐个请求 2 个视频的 B 站官方总结。");
  state.cancel();

  state.readList();
  fake.emit({ type: "triage.done", step: "list", done: 0, total: 0, failure: { code: "NEED_LOGIN" } });
  assert.equal(state.pending.value, null);
});

test("重新打开页面时本机已有列表不弹确认；接上别的页面读的列表读完也不弹", async () => {
  const fake = fakeApi(LISTED);
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  assert.equal(state.pending.value, null);

  const joining = fakeApi({ ...LISTED, list: null, running: "list" });
  const joined = createTriageState({ api: joining.api as never, ...deps, lang: () => "zh" });
  await joined.load();
  joining.emit({ type: "triage.started", step: "list", total: 0, skipped: 0, joined: true });
  joining.emit({ type: "triage.done", step: "list", done: 2, total: 2, state: LISTED });
  assert.equal(joined.pending.value, null);
});

test("第二步没有可写结论的视频时说为什么：还没取到官方总结、都已经写过；有可写的或正在写时不说", async () => {
  const noOfficial = createTriageState({ api: fakeApi(LISTED).api as never, ...deps, lang: () => "zh" });
  await noOfficial.load();
  assert.equal(noOfficial.verdictIdle.value, "no-official");

  const withOfficial = { ...LISTED, official: { [KEYS[0] as string]: OFFICIAL } } as TriageSnapshot;
  const ready = createTriageState({ api: fakeApi(withOfficial).api as never, ...deps, lang: () => "zh" });
  await ready.load();
  assert.equal(ready.verdictIdle.value, null);

  const written = { ...withOfficial, verdicts: { [KEYS[0] as string]: { summary: "样例结论" } } } as TriageSnapshot;
  const done = createTriageState({ api: fakeApi(written).api as never, ...deps, lang: () => "zh" });
  await done.load();
  assert.equal(done.verdictIdle.value, "all-written");

  const running = fakeApi({ ...written, running: "verdict" });
  const busy = createTriageState({ api: running.api as never, ...deps, lang: () => "zh" });
  await busy.load();
  assert.equal(busy.verdictIdle.value, null);

  // 第一步取完了，可每个视频都没有官方总结：不再叫人「先做第一步」，说明写不了、可以去视频页生成概览。
  const fetchedNone = { ...LISTED, official: Object.fromEntries(KEYS.map((key) => [key, { status: "none" }])) } as TriageSnapshot;
  const none = createTriageState({ api: fakeApi(fetchedNone).api as never, ...deps, lang: () => "zh" });
  await none.load();
  assert.equal(none.verdictIdle.value, "none-available");
  await none.askVerdicts();
  assert.match(none.verdictStatus.value?.text ?? "", /都没有官方总结/);
});

test("AI 服务没设置好时第二步不弹确认，状态行带「打开设置」；打开设置时带上 AI 服务那一节", async () => {
  const withOfficial = { ...LISTED, official: { [KEYS[0] as string]: OFFICIAL } } as TriageSnapshot;
  const fake = fakeApi(withOfficial, { "config.check": { ok: true, value: { ready: false } }, "options.open": { ok: true, value: {} } });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  await state.askVerdicts();
  assert.equal(state.pending.value, null);
  assert.deepEqual(state.verdictStatus.value, { text: "还没设置好 AI 服务。", tone: "error", settings: true });
  assert.equal(await state.openSettings("ai-service"), true);
  assert.equal(await state.openSettings(), true);
  assert.deepEqual(fake.sent.filter(({ type }) => type === "options.open"), [
    { type: "options.open", req: { section: "ai-service" } },
    { type: "options.open", req: {} },
  ]);
});

test("设置好 AI 服务回来再点「开始写结论」：上次「还没设置好」那句不再留在确认旁边", async () => {
  const withOfficial = { ...LISTED, official: { [KEYS[0] as string]: OFFICIAL } } as TriageSnapshot;
  let ready = false;
  const fake = fakeApi(withOfficial, { "config.check": () => ({ ok: true, value: { ready } }) });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  await state.askVerdicts();
  assert.equal(state.verdictStatus.value?.settings, true);
  ready = true;
  await state.askVerdicts();
  assert.equal(state.pending.value?.step, "verdict");
  assert.equal(state.verdictStatus.value, null);
});

test("补充资料只影响本轮屏幕上的空白，同一项的列表时间、媒体或作者变化时不再接收", async () => {
  const video = KEYS[0]!;
  const entry = { videoKey: video, title: "", ownerName: "新昵称", available: true, paidChecked: true, pageCount: 1,
    mediaVersion: "7003", channel: { platform: "bilibili" as const, channelId: "9001" } };
  const labels = { listAt: 1, mediaVersion: "7003", channelId: "9001", title: "课程", ownerName: "旧昵称" };
  for (const patch of [{}, { listAt: 0 }, { mediaVersion: "123" }, { channelId: "456" }]) {
    const list = { fetchedAt: 1, count: 1, items: [entry] };
    const snapshot = { ...LISTED, list };
    const fake = fakeApi(snapshot);
    const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
    await state.load();
    state.askOfficial();
    state.confirm();
    fake.emit({ type: "triage.started", step: "official", total: 1, skipped: 0, joined: false });
    fake.emit({ type: "triage.item", step: "official", video, official: OFFICIAL, display: { ...labels, ...patch }, done: 1 });
    const row = state.snapshot.value?.list?.items[0];
    assert.equal(row?.title, Object.keys(patch).length ? "" : "课程");
    assert.equal(row?.ownerName, "新昵称");
    assert.equal(entry.title, "", "原列表不被改写");
    assert.deepEqual(fake.posted, [{ type: "triage.start", step: "official", videos: [video] }]);
    state.cleared();
    assert.equal(state.snapshot.value?.list, null);
    fake.emit({ type: "triage.item", step: "official", video, official: OFFICIAL, display: labels, done: 1 });
    assert.equal(state.snapshot.value?.list, null);
  }
});
