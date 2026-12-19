// 侧边栏换视频：跟随标签页时地址在认的途中才到也能认出来，别的窗口的跟随广播不理；
// 换了视频以后，旧视频的字幕和问答回复都不串到新视频上；接上别处在跑的概览只跟着广播，不再认领一次。
// 同一个视频换了标签页，概览和问答只重读本机、接上在跑的任务，眼下的状态不清。
import assert from "node:assert/strict";
import { test } from "node:test";
import { signal } from "@preact/signals";
import { noteSnapshot, observeImport } from "../../../../src/background/stores/import-guard.ts";
import { createClearGuard } from "../../../../src/core/clear-guard.ts";
import type { TaskView } from "../../../../src/core/tasks.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { createPageApi } from "../../../../src/pages/shared/api.ts";
import { createFollow, videoOfUrl, type FollowBrowser } from "../../../../src/pages/sidepanel/follow.ts";
import { createNotesStore } from "../../../../src/pages/sidepanel/notes.ts";
import { createOverviewStore } from "../../../../src/pages/sidepanel/overview.ts";
import { createQaStore } from "../../../../src/pages/sidepanel/qa.ts";
import { createTranscriptStore } from "../../../../src/pages/sidepanel/transcript.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { fakeRuntime } from "../../../helpers/fake-runtime.ts";
import { until } from "../../../helpers/wait-until.ts";

const FIRST = videoKey({ platform: "bilibili", videoId: "BV1Sample001" });
const SECOND = videoKey({ platform: "bilibili", videoId: "BV1Sample002" });
const WATCH = "https://www.bilibili.com/video/BV1Sample001";

function setup() {
  const fake = fakeRuntime();
  const api = createPageApi({ runtime: fake.runtime, sleep: async () => {}, reportError: (error) => assert.fail(String(error)) });
  return { fake, api };
}

function fakeBrowser(tabs: Map<number, { windowId: number; url?: string; title?: string }>, active: { id: number }) {
  type Listener = (...args: never[]) => void;
  const activated = new Set<Listener>();
  const updated = new Set<Listener>();
  const event = (set: Set<Listener>) => ({ addListener: (l: Listener) => void set.add(l), removeListener: (l: Listener) => void set.delete(l) });
  const info = (id: number) => (tabs.has(id) ? { id, ...tabs.get(id) } : null);
  const browser = {
    currentWindowId: async () => 1,
    activeTab: async () => info(active.id),
    getTab: async (id: number) => info(id),
    onActivated: event(activated),
    onUpdated: event(updated),
  } as unknown as FollowBrowser;
  return {
    browser,
    activate(id: number) {
      active.id = id;
      for (const listener of activated) (listener as (i: { tabId: number; windowId: number }) => void)({ tabId: id, windowId: tabs.get(id)?.windowId ?? 0 });
    },
    complete(id: number) {
      for (const listener of updated) (listener as (t: number, c: { status: string }, tab: unknown) => void)(id, { status: "complete" }, info(id));
    },
    navigate(id: number, url: string) {
      const tab = tabs.get(id);
      if (tab) tab.url = url;
      for (const listener of updated) (listener as (t: number, c: { url: string }, tab: unknown) => void)(id, { url }, info(id));
    },
    /** 标签页去了没有访问权限的网站：地址和标题都看不到，只报加载状态。 */
    leave(id: number) {
      const tab = tabs.get(id);
      if (tab) {
        delete tab.url;
        delete tab.title;
      }
      for (const listener of updated) (listener as (t: number, c: { status: string }, tab: unknown) => void)(id, { status: "loading" }, info(id));
    },
  };
}

test("同一视频刷新完成只重新探测当前页，失效或其他标签页不触发", async () => {
  const { api } = setup();
  const page = fakeBrowser(new Map([[5, { windowId: 1, url: WATCH }], [6, { windowId: 1, url: WATCH }]]), { id: 5 });
  const enabled = signal(true);
  const loaded: number[] = [];
  const follow = createFollow({ api, browser: page.browser, enabled, onPageLoaded: (id) => loaded.push(id) });
  await nextTurn();
  const target = follow.target.peek();
  page.complete(6);
  page.complete(5);
  assert.equal(follow.target.peek(), target);
  enabled.value = false;
  page.complete(5);
  follow.stop();
  assert.deepEqual(loaded, [5]);
});

test("认视频：B 站播放页认得出，别的地址认不出", () => {
  assert.equal(videoOfUrl(WATCH), FIRST);
  assert.equal(videoOfUrl("https://example.com/video/BV1Sample001"), null);
  assert.equal(videoOfUrl(undefined), null);
});

test("跟随：启用前和确认失效后都不查询标签页。重新启用时只跟当前页", async () => {
  const { fake, api } = setup();
  const enabled = signal(false);
  const page = fakeBrowser(new Map([
    [5, { windowId: 1, url: WATCH, title: "第一段" }],
    [6, { windowId: 1, url: "https://www.bilibili.com/video/BV1Sample002" }],
  ]), { id: 5 });
  const reads: number[] = [];
  const browser = {
    ...page.browser,
    activeTab: (win: number) => { reads.push(win); return page.browser.activeTab(win); },
    getTab: (tab: number) => { reads.push(tab); return page.browser.getTab(tab); },
  };
  const follow = createFollow({ api, browser, enabled });
  await follow.refresh();
  fake.broadcast({ type: "panel.follow", tabId: 5 });
  await nextTurn();
  assert.deepEqual(reads, []);
  assert.equal(follow.target.value.video, null);
  enabled.value = true;
  await nextTurn();
  assert.deepEqual(follow.target.peek(), { tabId: 5, video: FIRST, title: "第一段" });
  enabled.value = false;
  assert.deepEqual(follow.target.peek(), { tabId: null, video: null, title: "" });
  page.activate(6);
  page.navigate(5, WATCH);
  fake.broadcast({ type: "panel.follow", tabId: 5 });
  fake.broadcast({ type: "site.changed", platform: "youtube", enabled: false });
  await nextTurn();
  assert.deepEqual(reads, [1]);
  enabled.value = true;
  await nextTurn();
  assert.equal(follow.target.peek().video, SECOND);
  follow.stop();
  await follow.refresh();
  assert.deepEqual(reads, [1, 1]);
});

test("跟随：还在等窗口编号时启用失效，不能接着查活动标签页", async () => {
  const { api } = setup();
  const enabled = signal(true);
  const delayed = deferred();
  const page = fakeBrowser(new Map([[5, { windowId: 1, url: WATCH }]]), { id: 5 });
  let reads = 0;
  const browser = {
    ...page.browser,
    currentWindowId: () => delayed.promise.then(() => 1),
    activeTab: async () => { reads++; return { id: 5, url: WATCH }; },
  };
  const follow = createFollow({ api, browser, enabled });
  const initial = follow.refresh();
  enabled.value = false;
  delayed.resolve();
  await initial;
  await nextTurn();
  assert.equal(reads, 0);
  assert.equal(follow.target.peek().video, null);
  follow.stop();
});

test("跟随：撤销站点授权时，即使地址变化事件没来，也会重新核对当前标签页并清掉旧标题", async () => {
  const { fake, api } = setup();
  const url = "https://www.youtube.com/watch?v=Sample00001";
  const key = videoKey({ platform: "youtube", videoId: "Sample00001" });
  const tabs = new Map<number, { windowId: number; url?: string; title?: string }>([[5, { windowId: 1, url, title: "上一个视频" }]]);
  const page = fakeBrowser(tabs, { id: 5 });
  const follow = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await follow.refresh();
  assert.equal(follow.target.peek().video, key);
  tabs.set(5, { windowId: 1 });
  fake.broadcast({ type: "site.changed", platform: "other", enabled: false });
  fake.broadcast({ type: "site.changed", platform: "youtube", enabled: "no" });
  await nextTurn();
  assert.equal(follow.target.peek().video, key);
  fake.broadcast({ type: "site.changed", platform: "youtube", enabled: false });
  await nextTurn();
  assert.deepEqual(follow.target.peek(), { tabId: 5, video: null, title: "" });
  tabs.set(5, { windowId: 1, url, title: "重新授权后的标题" });
  await follow.refresh();
  assert.deepEqual(follow.target.peek(), { tabId: 5, video: key, title: "重新授权后的标题" });
  follow.stop();
});

test("跟随：新开的标签页地址还没到时先当没有视频，地址到了认出视频", async () => {
  const { fake, api } = setup();
  const tabs = new Map<number, { windowId: number; url?: string }>([[5, { windowId: 1 }]]);
  const page = fakeBrowser(tabs, { id: 5 });
  const follow = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await follow.refresh();
  assert.deepEqual(follow.target.value, { tabId: 5, video: null, title: "" });
  page.navigate(5, WATCH);
  await until(() => follow.target.value.video === FIRST);
  assert.equal(follow.target.value.tabId, 5);
  assert.equal(fake.attempts("session.get"), 0, "不问观看会话");
  follow.stop();
});

test("跟随：同一个标签页去了读不到地址的网站，不再显示上一个视频，重开侧边栏也一样，不问观看会话", async () => {
  const { fake, api } = setup();
  const tabs = new Map<number, { windowId: number; url?: string; title?: string }>([[5, { windowId: 1, url: WATCH, title: "上一个视频" }]]);
  const page = fakeBrowser(tabs, { id: 5 });
  // 观看会话还记着上一个视频：后台看不到标签页去了哪里，不会替它删。
  fake.reply("session.get", { value: { ok: true, value: { session: { video: FIRST } } } });
  const follow = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await follow.refresh();
  assert.equal(follow.target.value.video, FIRST);
  page.leave(5);
  await until(() => follow.target.value.video === null);
  assert.equal(follow.target.value.tabId, 5);
  follow.stop();
  const reopened = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await reopened.refresh();
  assert.deepEqual(reopened.target.value, { tabId: 5, video: null, title: "" });
  assert.equal(fake.attempts("session.get"), 0);
  reopened.stop();
});

test("跟随：别的窗口来的跟随广播不理，本窗口切到别的标签页就跟过去", async () => {
  const { fake, api } = setup();
  const tabs = new Map([
    [5, { windowId: 1, url: WATCH }],
    [6, { windowId: 2, url: "https://www.bilibili.com/video/BV1Sample002" }],
    [7, { windowId: 1, url: "https://www.bilibili.com/video/BV1Sample002" }],
  ]);
  const page = fakeBrowser(tabs, { id: 5 });
  const follow = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await follow.refresh();
  assert.equal(follow.target.value.video, FIRST);
  fake.broadcast({ type: "panel.follow", tabId: 6 });
  await nextTurn();
  assert.equal(follow.target.value.tabId, 5, "别的窗口的标签页不跟");
  page.activate(7);
  await until(() => follow.target.value.tabId === 7);
  assert.equal(follow.target.value.video, SECOND);
  fake.broadcast({ type: "panel.follow", tabId: 5 });
  await nextTurn();
  assert.equal(follow.target.peek().tabId, 7, "同一窗口里，之前的打开请求晚到也不能切回原标签页");
  assert.equal(follow.target.peek().video, SECOND);
  follow.stop();
});

test("换视频：旧视频的字幕回复晚到，不盖掉新视频", async () => {
  const { fake, api } = setup();
  const gate = deferred();
  fake.reply("transcript.get", async (req) => {
    const { video } = req as { video: string };
    if (video === FIRST) await gate.promise;
    return { ok: false, code: "NO_CAPTIONS", info: { title: video } };
  });
  const store = createTranscriptStore({ api, lang: () => "zh" });
  const slow = store.load(FIRST, 5);
  await store.load(SECOND, 5);
  gate.resolve();
  await slow;
  const now = store.state.value;
  assert.equal(now.state, "failed");
  assert.equal(now.state === "failed" ? now.video : null, SECOND);
});

test("划词解释：已知未设置好时不登记任务，切换视频清除提示，设置好后仍可解释", async () => {
  const { fake, api } = setup();
  fake.reply("qa.history", { value: { ok: true, value: { entries: [] } } });
  fake.reply("task.list", { value: { ok: true, value: { tasks: [] } } });
  fake.reply("task.start", { value: { ok: true, value: { task: { id: "e1" }, joined: false } } });
  fake.reply("explain.selection", { value: { ok: true, value: { explanation: "样例解释" } } });
  const qa = createQaStore({ api, lang: () => "zh" });
  qa.bind(FIRST);
  const missing = { ready: false, errors: [] };
  await qa.explainSelection("索引", "样例", { state: "checked", view: missing });
  assert.equal(qa.explain.peek().code, "NO_AI_CONFIG");
  await qa.explainSelection("索引", "样例", { state: "checked", view: { ...missing, needsConsent: true } });
  assert.equal(qa.explain.peek().code, "NO_DATA_CONSENT");
  assert.equal(fake.attempts("task.start"), 0);
  assert.equal(fake.attempts("explain.selection"), 0);
  qa.bind(SECOND);
  assert.equal(qa.explain.peek().phase, "idle");
  await qa.explainSelection("参数", "样例", { state: "checked", view: { ready: true, errors: [] } });
  assert.deepEqual(qa.explain.peek(), { phase: "done", selection: "参数", text: "样例解释" });
  assert.equal(fake.attempts("task.start"), 1);
  assert.equal(fake.attempts("explain.selection"), 1);
  qa.stop();
});

test("换视频：还在路上的回答回来时不放进新视频的问答列表", async () => {
  const { fake, api } = setup();
  const gate = deferred();
  fake.reply("qa.history", { value: { ok: true, value: { entries: [] } } });
  fake.reply("task.list", { value: { ok: true, value: { tasks: [] } } });
  fake.reply("task.start", { value: { ok: true, value: { task: { id: "t1" }, joined: false } } });
  fake.reply("qa.ask", async () => {
    await gate.promise;
    return { ok: true, value: { entry: { id: "q1", video: FIRST, question: "问", answer: "答", citations: [], clickable: [], createdAt: 1 }, retrievalMode: "full" } };
  });
  const qa = createQaStore({ api, lang: () => "zh" });
  qa.bind(FIRST);
  const asking = qa.ask("问");
  await until(() => qa.state.value.pending.length === 1);
  qa.bind(SECOND);
  gate.resolve();
  await asking;
  await nextTurn();
  assert.equal(qa.state.value.video, SECOND);
  assert.deepEqual(qa.state.value.entries, []);
  assert.deepEqual(qa.state.value.pending, []);
  qa.stop();
});

test("概览：接上别处在跑的任务只跟着广播，不再认领；任务收尾后重读本机的概览", async () => {
  const { fake, api } = setup();
  const running: TaskView = { id: "o1", kind: "overview", origin: "user", video: FIRST, state: "running", done: 1, total: 3, phase: "", message: "", createdAt: 1, updatedAt: 1 };
  let saved = false;
  fake.reply("overview.get", () => ({ ok: true, value: saved ? { video: FIRST, overview: { analysis: { chapters: [] }, analysisFailures: [] } } : { video: FIRST } }));
  fake.reply("task.list", { value: { ok: true, value: { tasks: [] } } });
  fake.reply("task.start", { value: { ok: true, value: { task: running, joined: true } } });
  const overview = createOverviewStore({ api, lang: () => "zh" });
  overview.bind(FIRST);
  await until(() => overview.state.value.loaded);
  await overview.generate(false);
  assert.equal(fake.attempts("overview.start"), 0, "接上的任务不再认领");
  assert.equal(overview.state.value.task?.id, "o1");
  saved = true;
  fake.broadcast({ type: "task.changed", task: { ...running, state: "completed" } });
  await until(() => overview.state.value.saved !== null);
  assert.equal(overview.state.value.task, null);
  overview.stop();
});

test("问答：没存进历史的回答，收尾广播先到也不被历史盖掉，标着没存上", async () => {
  const { fake, api } = setup();
  const gate = deferred();
  fake.reply("qa.history", { value: { ok: true, value: { entries: [] } } });
  fake.reply("task.list", { value: { ok: true, value: { tasks: [] } } });
  fake.reply("task.start", { value: { ok: true, value: { task: { id: "t2" }, joined: false } } });
  fake.reply("qa.ask", async () => {
    await gate.promise;
    return { ok: true, value: { entry: { id: "q2", video: FIRST, question: "问", answer: "答", citations: [], clickable: [], createdAt: 2 }, retrievalMode: "full", historySaved: false } };
  });
  const qa = createQaStore({ api, lang: () => "zh" });
  qa.bind(FIRST);
  await until(() => qa.state.value.loaded);
  const asking = qa.ask("问");
  await until(() => qa.state.value.pending.length === 1);
  fake.broadcast({ type: "task.changed", task: { id: "t2", kind: "qa", origin: "user", video: FIRST, state: "completed", done: 1, total: 1, phase: "", message: "", createdAt: 2, updatedAt: 2 } });
  await nextTurn();
  gate.resolve();
  await asking;
  await nextTurn();
  assert.equal(fake.attempts("qa.history"), 1, "自己在等的任务收尾时不另外重读历史");
  assert.deepEqual(qa.state.value.entries.map((entry) => entry.id), ["q2"]);
  assert.equal(qa.state.value.unsavedId, "q2");
  qa.stop();
});

test("跟随：地址明确不是播放页时不退到观看会话，不把上一个视频找回来", async () => {
  const { fake, api } = setup();
  const tabs = new Map([[5, { windowId: 1, url: WATCH }]]);
  const page = fakeBrowser(tabs, { id: 5 });
  fake.reply("session.get", { value: { ok: true, value: { session: { video: FIRST } } } });
  const follow = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await follow.refresh();
  assert.equal(follow.target.value.video, FIRST);
  page.navigate(5, "https://www.bilibili.com/");
  await until(() => follow.target.value.video === null);
  await nextTurn();
  assert.equal(follow.target.value.video, null);
  assert.equal(fake.attempts("session.get"), 0, "读得到地址就不问观看会话");
  follow.stop();
});

test("跟随：连着切两次标签页，先发的查询晚回来也不把目标改回去", async () => {
  const { api } = setup();
  type Listener = (info: { tabId: number; windowId: number }) => void;
  const activated = new Set<Listener>();
  const slow = deferred();
  const browser = {
    currentWindowId: async () => 1,
    activeTab: async () => ({ id: 5, windowId: 1, url: WATCH }),
    getTab: async (id: number) => {
      if (id === 6) await slow.promise;
      return { id, windowId: 1, url: id === 6 ? WATCH : "https://www.bilibili.com/video/BV1Sample002" };
    },
    onActivated: { addListener: (l: Listener) => void activated.add(l), removeListener: (l: Listener) => void activated.delete(l) },
    onUpdated: { addListener: () => {}, removeListener: () => {} },
  } as unknown as FollowBrowser;
  const follow = createFollow({ api, browser, enabled: signal(true) });
  await follow.refresh();
  for (const tabId of [6, 7]) for (const listener of activated) listener({ tabId, windowId: 1 });
  await until(() => follow.target.value.tabId === 7);
  slow.resolve();
  await nextTurn();
  assert.equal(follow.target.value.tabId, 7);
  assert.equal(follow.target.value.video, SECOND);
  follow.stop();
});

test("概览：没存进本机的概览，收尾广播和更新广播都不拿本机那份盖掉它", async () => {
  const { fake, api } = setup();
  const gate = deferred();
  const fresh = { chapters: [{ title: "刚生成的", timestampSeconds: 0 }] };
  fake.reply("overview.get", { value: { ok: true, value: { video: FIRST, overview: { analysis: { chapters: [{ title: "旧的", timestampSeconds: 0 }] }, analysisFailures: [] } } } });
  fake.reply("task.list", { value: { ok: true, value: { tasks: [] } } });
  const task: TaskView = { id: "o2", kind: "overview", origin: "user", video: FIRST, state: "running", done: 0, total: 1, phase: "", message: "", createdAt: 1, updatedAt: 1 };
  fake.reply("task.start", { value: { ok: true, value: { task, joined: false } } });
  fake.reply("overview.start", async () => {
    await gate.promise;
    return { ok: true, value: { video: FIRST, analysis: fresh, analysisFailures: [], fromCache: false, failedChunks: 0, saveFailed: true } };
  });
  const overview = createOverviewStore({ api, lang: () => "zh" });
  overview.bind(FIRST);
  await until(() => overview.state.value.loaded);
  const running = overview.generate(true);
  await until(() => overview.state.value.task?.id === "o2");
  fake.broadcast({ type: "task.changed", task: { ...task, state: "completed" } });
  await nextTurn();
  gate.resolve();
  await running;
  assert.equal(fake.attempts("overview.get"), 1, "自己在等的任务收尾时不另外重读");
  fake.broadcast({ type: "overview.updated", video: FIRST, verdictPending: false });
  await until(() => fake.attempts("overview.get") === 2);
  await nextTurn();
  assert.deepEqual(overview.state.value.saved?.analysis, fresh);
  assert.equal(overview.state.value.result?.saveFailed, true);
  overview.stop();
});

test("跟随：切到新标签页、还没查完时旧标签页改了标题，不把这次查询作废", async () => {
  const { api } = setup();
  type Activated = (info: { tabId: number; windowId: number }) => void;
  type Updated = (tabId: number, change: { title?: string }, tab: unknown) => void;
  const activated = new Set<Activated>();
  const updated = new Set<Updated>();
  const slow = deferred();
  const browser = {
    currentWindowId: async () => 1,
    activeTab: async () => ({ id: 5, windowId: 1, url: WATCH }),
    getTab: async (id: number) => {
      await slow.promise;
      return { id, windowId: 1, url: "https://www.bilibili.com/video/BV1Sample002" };
    },
    onActivated: { addListener: (l: Activated) => void activated.add(l), removeListener: (l: Activated) => void activated.delete(l) },
    onUpdated: { addListener: (l: Updated) => void updated.add(l), removeListener: (l: Updated) => void updated.delete(l) },
  } as unknown as FollowBrowser;
  const follow = createFollow({ api, browser, enabled: signal(true) });
  await follow.refresh();
  for (const listener of activated) listener({ tabId: 6, windowId: 1 });
  for (const listener of updated) listener(5, { title: "旧标签页的新标题" }, { id: 5, windowId: 1, url: WATCH, title: "旧标签页的新标题" });
  slow.resolve();
  await until(() => follow.target.value.tabId === 6);
  assert.equal(follow.target.value.video, SECOND);
  follow.stop();
});

test("跟随：同一个标签页、同一个视频再确认一次，目标不换对象，各页签不重读", async () => {
  const { fake, api } = setup();
  const tabs = new Map([[5, { windowId: 1, url: WATCH, title: "标题" }]]);
  const page = fakeBrowser(tabs, { id: 5 });
  const follow = createFollow({ api, browser: page.browser, enabled: signal(true) });
  await follow.refresh();
  const first = follow.target.value;
  let changes = 0;
  const off = follow.target.subscribe(() => (changes += 1));
  changes = 0;
  await follow.refresh();
  page.navigate(5, WATCH);
  fake.broadcast({ type: "panel.follow", tabId: 5 });
  await nextTurn();
  await nextTurn();
  assert.equal(follow.target.value, first, "目标还是同一个对象");
  assert.equal(changes, 0, "订阅方没收到变化");
  off();
  follow.stop();
});

test("同一个视频换了标签页：概览重读本机、接上别处在跑的任务，不重新开始", async () => {
  const { fake, api } = setup();
  const running: TaskView = { id: "o9", kind: "overview", origin: "user", video: FIRST, state: "running", done: 1, total: 3, phase: "", message: "", createdAt: 1, updatedAt: 1 };
  let stored = false;
  let tasks: TaskView[] = [];
  fake.reply("overview.get", () => ({ ok: true, value: stored ? { video: FIRST, overview: { analysis: { chapters: [{ title: "别处写的", timestampSeconds: 0 }] }, analysisFailures: [] } } : { video: FIRST } }));
  fake.reply("task.list", () => ({ ok: true, value: { tasks } }));
  const overview = createOverviewStore({ api, lang: () => "zh" });
  overview.bind(FIRST);
  await until(() => overview.state.value.loaded);
  assert.equal(overview.state.value.saved, null);

  stored = true;
  tasks = [running];
  overview.bind(FIRST);
  await nextTurn();
  assert.equal(fake.attempts("overview.get"), 1, "同一个视频再绑一次不重读");
  overview.refresh();
  await until(() => overview.state.value.saved !== null && overview.state.value.task?.id === "o9");
  assert.equal(overview.state.peek().saved?.analysis.chapters?.[0]?.title, "别处写的");
  assert.equal(overview.state.value.video, FIRST);
  overview.stop();
});

test("同一个视频换了标签页：问答重读历史、接上别处在答的问题，没存上的回答留着", async () => {
  const { fake, api } = setup();
  const entry = (id: string, createdAt: number) => ({ id, video: FIRST, question: `问${id}`, answer: "答", citations: [], clickable: [], createdAt });
  let history = [] as ReturnType<typeof entry>[];
  let tasks: TaskView[] = [];
  fake.reply("qa.history", () => ({ ok: true, value: { entries: history } }));
  fake.reply("task.list", () => ({ ok: true, value: { tasks } }));
  fake.reply("task.start", { value: { ok: true, value: { task: { id: "t1" }, joined: false } } });
  fake.reply("qa.ask", { value: { ok: true, value: { entry: entry("mine", 1), retrievalMode: "full", historySaved: false } } });
  const qa = createQaStore({ api, lang: () => "zh" });
  qa.bind(FIRST);
  await until(() => qa.state.value.loaded);
  await qa.ask("问mine");
  assert.equal(qa.state.value.unsavedId, "mine");

  // 别的窗口问过一个、还在答另一个。
  history = [entry("other", 2)];
  tasks = [{ id: "t9", kind: "qa", origin: "user", video: FIRST, state: "running", done: 0, total: 1, phase: "", message: "别处的问题", createdAt: 3, updatedAt: 3 }];
  qa.refresh();
  await until(() => qa.state.value.entries.length === 2 && qa.state.value.pending.length === 1);
  assert.deepEqual(qa.state.value.entries.map((item) => item.id), ["other", "mine"]);
  assert.equal(qa.state.value.unsavedId, "mine");
  assert.equal(qa.state.value.pending[0]?.question, "别处的问题");
  qa.stop();
});

for (const change of ["换视频", "笔记改变", "索引不完整", "跳过记录", "混入别的视频", "恢复中", "已恢复", "只改变筛选"] as const) {
  test(`学习稿导出：第二页返回前${change}，只交付同一视频同一次读取的完整笔记`, async () => {
    const { fake, api } = setup();
    const guard = createClearGuard();
    const pending = deferred();
    const requested = deferred();
    const entry = { id: "a", video: FIRST, text: "第一条", atSec: 1 };
    fake.reply("notes.list", async (req) => {
      const { after, video, query } = req as { after?: [number, string]; video?: string; query?: string };
      if (!video || query) return { ok: true, value: { notes: [], snapshot: noteSnapshot(guard) } };
      if (!after) return { ok: true, value: { notes: [entry], after: [1, "a"], snapshot: noteSnapshot(guard) } };
      assert.equal(video, FIRST);
      requested.resolve();
      await pending.promise;
      return { ok: true, value: {
        notes: [{ ...entry, id: "b", video: change === "混入别的视频" ? SECOND : FIRST }],
        snapshot: noteSnapshot(guard),
        incomplete: change === "索引不完整", skipped: change === "跳过记录" ? 1 : 0,
      } };
    });
    const store = createNotesStore({ api, lang: () => "zh" });
    store.bind(FIRST);
    assert.ok(await until(() => store.state.peek().loaded));
    const file = store.complete(FIRST);
    await requested.promise;
    if (change === "换视频") store.bind(SECOND);
    if (change === "笔记改变") fake.broadcast({ type: "notes.changed", video: FIRST });
    if (change === "只改变筛选") {
      store.setScope("all");
      store.search?.("不匹配");
      fake.broadcast({ type: "notes.changed", video: SECOND });
    }
    const restore = change === "恢复中" || change === "已恢复" ? observeImport(guard) : null;
    if (change === "已恢复") restore?.release();
    pending.resolve();
    const result = await file;
    if (change === "只改变筛选") assert.deepEqual(result?.map(note => note.id), ["a", "b"]);
    else assert.equal(result, null);
    restore?.release();
    store.stop();
  });
}

for (const action of ["更新", "删除"] as const) {
  test(`同一笔记刷新中再次${action}：旧回复最后到也不覆盖结果，其他笔记仍能独立刷新`, async () => {
    const { fake, api } = setup();
    const earlier = deferred();
    const other = deferred();
    const entry = (id: string, text: string) => ({
      id, text, video: FIRST, atSec: id === "a" ? 1 : 2, createdAt: 1, updatedAt: 2,
      kind: "note", origin: "user", snapshot: { title: "", author: "" }, url: WATCH,
    });
    const list = (...notes: ReturnType<typeof entry>[]) => ({ ok: true, value: { notes } });
    let reads = 0;
    fake.reply("notes.list", async (req) => {
      const { id } = req as { id?: string };
      if (!id) return list(entry("a", "初始内容"));
      if (id === "b") {
        await other.promise;
        return list(entry("b", "另一条笔记"));
      }
      if (++reads === 1) {
        await earlier.promise;
        return list(entry("a", "过期内容"));
      }
      return action === "删除" ? list() : list(entry("a", "最新内容"));
    });
    const notes = createNotesStore({ api, lang: () => "zh" });
    notes.bind(FIRST);
    assert.ok(await until(() => notes.state.peek().loaded));
    fake.broadcast({ type: "notes.changed", video: FIRST, id: "a" });
    fake.broadcast({ type: "notes.changed", video: FIRST, id: "b" });
    fake.broadcast({ type: "notes.changed", video: FIRST, id: "a", ...(action === "删除" ? { deleted: true } : {}) });
    await nextTurn();
    assert.equal(await notes.complete(), null, "刷新未完成时不能导出旧快照");
    const expected = action === "删除" ? [] : ["最新内容"];
    const texts = () => notes.state.peek().notes.map((note) => note.text);
    assert.deepEqual(texts(), expected);
    other.resolve();
    await nextTurn();
    assert.deepEqual(texts(), [...expected, "另一条笔记"]);
    const final = [...expected, "另一条笔记"];
    assert.deepEqual((await notes.complete())?.map((note) => note.text), final);
    earlier.resolve();
    await nextTurn();
    assert.deepEqual(texts(), final);
    notes.stop();
  });
}
