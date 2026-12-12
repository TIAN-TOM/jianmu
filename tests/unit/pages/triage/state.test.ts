// 粗筛页的状态：别的页面正在跑一步时，打开这一页要接上那一步，而不只是开着端口；这一页刚读完列表时直接摆出第一步的确认，
// 重新打开时不弹；第二步没有可写的视频时说为什么；AI 服务没设置好时状态行带「打开设置」，打开时滚到 AI 服务那一节。数据都是自造的。
import assert from "node:assert/strict";
import { test } from "node:test";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { createTriageState } from "../../../../src/pages/triage/state.ts";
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

test("打开时别的页面正在取官方总结：只订阅已有任务，进度和收尾这一页都收得到", async () => {
  const fake = fakeApi({ list: { fetchedAt: 1, count: 0, items: [] }, official: {}, verdicts: {}, running: "official" });
  const state = createTriageState({ api: fake.api as never, ...deps, lang: () => "zh" });
  await state.load();
  assert.deepEqual(fake.posted, [{ type: "triage.watch", step: "official" }]);
  fake.emit({ type: "triage.started", step: "official", total: 3, skipped: 0, joined: true });
  assert.equal(state.running.value, "official");
  assert.match(state.officialStatus.value?.text ?? "", /接上了另一页/);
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
  assert.equal(state.pending.value?.lines[0], "要逐个请求 2 个视频的 B 站官方总结。");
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
