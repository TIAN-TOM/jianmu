// 卡片翻译走真实的扩展端口、任务队列和传输层，只替换浏览器、站点和模型服务。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../../../../src/background/app.ts";
import { isCardTranslation } from "../../../../src/background/routes/translate-card.ts";
import type { MessageSender } from "../../../../src/background/senders.ts";
import type { Result } from "../../../../src/core/errors.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { createLocks } from "../../../../src/platform/locks.ts";
import { createSettingsStore } from "../../../../src/platform/settings-store.ts";
import type { TranscriptView } from "../../../../src/shared/messages/transcript.ts";
import type { TranslateOut } from "../../../../src/shared/messages/translate.ts";
import { API_KEY_SESSION_KEY, SETTINGS_STORAGE_KEY } from "../../../../src/shared/names.ts";
import { DATA_CONSENT_CONFIRMED } from "../../../../src/shared/settings-schema.ts";
import { createFakeChrome, senders, STALE_CONFIRMATION, TUBE_ORIGIN, tubeUrl, watchUrl, type FakePort } from "../../../helpers/chrome.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { chatReply, hangUntilAborted, keyedStorage, modelService, reply, SAMPLE_KEY, type SentRequest, type ServiceHandler } from "../../../helpers/fake-model-service.ts";
import { fakeSiteService, SAMPLE_ID } from "../../../helpers/fake-site-service.ts";
import { fakePasskey } from "../../../helpers/passkey.ts";
import { GATEWAY, GATEWAY_ORIGIN } from "../../../helpers/study-background.ts";
import { TRANSLATION_PROMPT, TIDY_PROMPT_TEXT, VIDEO } from "../../../helpers/translate-service.ts";
import { until } from "../../../helpers/wait-until.ts";

const TAB = 7;
const TUBE = videoKey({ platform: "youtube", videoId: "lesson" });
const savedFile = "1\n00:00:01,000 --> 00:00:03,000\n手动提供的字幕。";
const card = () => senders.cardFor(VIDEO, TAB);
const read = (fingerprint: string) => ({ type: "translate.start", video: VIDEO, fingerprint, storedOnly: true });
const pay = (fingerprint: string) => ({ type: "translate.start", video: VIDEO, fingerprint, target: "en", pending: 1 });
const translated = (request: SentRequest, text = "Here is a short sample.") => {
  const ids = [...new Set(JSON.stringify(request.body).match(/segment-\d+-\d+/g) ?? [])];
  return chatReply(JSON.stringify({ segments: ids.map((id) => ({ id, text })) }));
};

function background(handler: ServiceHandler = translated, count = 1) {
  const urls: Record<number, string> = { [TAB]: watchUrl(SAMPLE_ID), 8: watchUrl(SAMPLE_ID), 9: tubeUrl("lesson") };
  const ai = modelService(handler);
  const site = fakeSiteService({
    captions: () => ({ ok: true, value: Array.from({ length: count }, (_, i) => ({ start: i * 17, duration: 3, text: "大家好今天聊聊第" + (i + 1) + "句。" })) }),
  });
  const fake = createFakeChrome({
    ...keyedStorage({ ...GATEWAY, language: "zh" }, GATEWAY_ORIGIN),
    urlTabs: urls,
    grantedOrigins: [GATEWAY_ORIGIN, TUBE_ORIGIN + "/*"],
    fetch: ai.fetch,
    site: site.service,
    prompts: { "study/translation.md": TRANSLATION_PROMPT, "study/tidy.md": TIDY_PROMPT_TEXT, "common/qa.md": "测试提问" },
  });
  const app = createApp(fake.deps({ warn() {}, error() {} }));
  fake.chrome.runtime.onConnect.addListener(((port: FakePort) => app.connect(port as never)) as never);
  const send = async <T = unknown>(type: string, req: unknown, sender = senders.panel()) =>
    (await app.dispatch({ type, req }, sender)) as Result<T>;
  const prepare = async (video = VIDEO, mode = "full") => {
    const source = await send<TranscriptView>("transcript.get", { video, mode });
    assert.ok(source.ok, JSON.stringify(source));
    return source.value.transcript.ref.fingerprint;
  };
  const begin = (request: unknown, sender: MessageSender = card()) => {
    const port = fake.connect("translate", sender);
    port.send(request);
    return port;
  };
  const change = (patch: Record<string, unknown>): void => { Object.assign(fake.local.data[SETTINGS_STORAGE_KEY] as object, patch); };
  return { fake, urls, ai, site, app, send, prepare, begin, change };
}

const events = (port: FakePort) => port.posted as TranslateOut[];
async function final(port: FakePort, context = "") {
  const end = () => events(port).find((e) => e.type === "translate.done" || e.type === "translate.refused");
  assert.ok(await until(() => !!end()), context + JSON.stringify(port.posted).slice(-550));
  return end()!;
}

test("卡片两种请求分别校验；不接收自报标签页、未确认的费用和错误的目标类型", () => {
  const a = read("abc");
  const b = pay("abc");
  for (const request of [a, b, { ...a, purpose: "tidy" }, { ...b, fromSec: 0 }, { ...b, purpose: "tidy", target: "tidy" }, { type: "translate.stop" }]) {
    assert.equal(isCardTranslation(request), true, JSON.stringify(request));
  }
  for (const request of [
    { type: "translate.start", video: VIDEO }, { type: "translate.stop", video: VIDEO }, { ...a, fingerprint: "" },
    { ...b, tabId: 8 }, { ...a, tabId: TAB }, { ...a, target: "en" }, { ...b, storedOnly: false },
    { ...b, purpose: "tidy" }, { ...b, target: "tidy" }, { ...b, target: "de" }, { ...b, target: undefined },
    { ...b, pending: 0 }, { ...b, pending: -1 }, { ...b, pending: "1" }, { ...b, pending: 1.2 },
    { ...b, fromSec: -1 }, { ...a, fromSec: 0 }, { ...b, fingerprint: "x".repeat(5000) },
  ]) assert.equal(isCardTranslation(request), false, JSON.stringify(request));
});

test("只读本机没有字幕时，不向站点取字幕，不能凭提交目标直接发请求", async () => {
  const bg = background();
  for (const request of [read("none"), pay("none")]) {
    const port = bg.begin(request);
    assert.deepEqual(await final(port), { type: "translate.refused", failure: { code: "NO_TRANSCRIPT" } });
  }
  assert.deepEqual(bg.site.calls, []);
  assert.deepEqual(bg.ai.sent, []);
});

test("已读字幕先只报缺段和目标，确认后才翻译；命中结果不重复计费", async () => {
  const bg = background();
  const fp = await bg.prepare();
  const calls = bg.site.calls.length;
  const quiet = await final(bg.begin(read(fp)));
  assert.deepEqual(quiet, {
    type: "translate.done", state: "completed", totalBatches: 0, failedBatches: 0, fingerprint: fp, target: "en", pending: 1,
  });
  assert.deepEqual(bg.ai.sent, []);
  const port = bg.begin(pay(fp));
  assert.equal((await final(port)).type, "translate.done");
  const started = events(port).find((e) => e.type === "translate.started");
  assert.equal(started?.task.origin, "card");
  assert.equal(started?.pending, 1);
  assert.equal(started?.joined, false);
  assert.equal(bg.ai.posts().length, 1);
  assert.equal(Object.values(events(port).find((e) => e.type === "translate.segments")!.translated)[0], "Here is a short sample.");
  for (const request of [read(fp), pay(fp)]) {
    const cached = bg.begin(request);
    const result = await final(cached);
    assert.ok(result.type === "translate.done" && result.pending === 0);
    assert.equal(events(cached).find((e) => e.type === "translate.segments")?.stored, true);
    assert.equal(events(cached).find((e) => e.type === "translate.started"), undefined);
  }
  assert.equal(bg.ai.posts().length, 1);
  assert.equal(bg.site.calls.length, calls);
});

test("整理与翻译分别按用途读取，不会将已整理的结果当作译文", async () => {
  const bg = background((request) => translated(request, "大家好，今天聊聊第1句。"));
  const fp = await bg.prepare();
  const run = bg.begin({ ...pay(fp), purpose: "tidy", target: "tidy" });
  const completed = await final(run);
  assert.ok(completed.type === "translate.done" && completed.state === "completed");
  const result = await final(bg.begin({ ...read(fp), purpose: "tidy" }));
  assert.ok(result.type === "translate.done" && result.pending === 0 && result.target === "tidy");
  const different = await final(bg.begin(read(fp)));
  assert.ok(different.type === "translate.done" && different.pending === 1 && different.target === "en");
  assert.equal(bg.ai.posts().length, 1);
});

test("卡片不能借用其他标签页、失效框架、过期连接或跳转中的地址", async () => {
  const bg = background();
  const fp = await bg.prepare();
  const origin = card();
  const calls = bg.site.calls.length;
  for (const sender of [
    { ...origin, frameId: 0 },
    { ...origin, documentLifecycle: "pending_deletion" },
    { ...origin, tab: { id: TAB } },
    { ...origin, tab: { id: TAB, url: watchUrl(SAMPLE_ID), pendingUrl: watchUrl("BV1Sample007") } },
    { ...origin, tab: { id: TAB, url: watchUrl("BV1Sample007") } },
  ]) {
    const port = bg.begin(pay(fp), sender);
    assert.equal((await final(port)).type, "translate.refused");
  }
  for (const fresh of [undefined, watchUrl("BV1Sample002"), "https://example.org/"]) {
    const port = bg.fake.connect("translate", origin);
    if (fresh) bg.urls[TAB] = fresh;
    else delete bg.urls[TAB];
    port.send(pay(fp));
    assert.equal((await final(port)).type, "translate.refused");
  }
  assert.equal(bg.site.calls.length, calls);
  assert.deepEqual(bg.ai.sent, []);
});

test("未启用、卡片关闭、撤销可选站点权限均不得读取本机译文", async () => {
  const bg = background();
  const fp = await bg.prepare();
  bg.change({ inPageCard: false });
  assert.deepEqual(await final(bg.begin(read(fp))), { type: "translate.refused", failure: { code: "CARD_DISABLED" } });
  bg.change({ inPageCard: true });
  bg.fake.revoke(TUBE_ORIGIN + "/*");
  const tube = bg.begin({ ...read(fp), video: TUBE }, senders.cardFor(TUBE, 9));
  assert.deepEqual(await final(tube), { type: "translate.refused", failure: { code: "NOT_ENABLED" } });
  const reads = bg.fake.calls.tabGets.length;
  bg.change(STALE_CONFIRMATION);
  const stale = bg.begin(pay(fp));
  assert.ok(await until(() => stale.disconnected));
  assert.deepEqual(stale.posted, [{ type: "port.error", code: "NOT_ENABLED" }]);
  assert.equal(bg.fake.calls.tabGets.length, reads);
  assert.deepEqual(bg.ai.sent, []);
});

test("确认后字幕文件、翻译方向、待处理段数或数据同意发生变化都不能开始", async () => {
  const bg = background(translated, 3);
  const fp = await bg.prepare();
  const quiet = await final(bg.begin(read(fp)));
  assert.ok(quiet.type === "translate.done" && Number(quiet.pending) > 1);
  for (const bad of [{ ...pay(fp), target: "zh", pending: 3 }, pay(fp)]) {
    assert.deepEqual(await final(bg.begin(bad)), { type: "translate.refused", failure: { code: "SETTINGS_STALE" } });
  }
  const count = bg.site.calls.length;
  bg.change({ dataConsentVersion: 0, dataConsentFingerprint: "" });
  assert.deepEqual(await final(bg.begin({ ...pay(fp), pending: 3 })), {
    type: "translate.refused", failure: { code: "NO_DATA_CONSENT" },
  });
  assert.ok((await bg.send("imports.add", { video: VIDEO, fileName: "sample.srt", text: savedFile })).ok);
  assert.deepEqual(await final(bg.begin({ ...pay(fp), pending: 3 })), {
    type: "translate.refused", failure: { code: "VIDEO_CHANGED" },
  });
  assert.equal(bg.site.calls.length, count);
  assert.deepEqual(bg.ai.sent, []);
});

test("卡片不接收模型服务原话、地址、密钥、配置或无关任务内容", async () => {
  const bg = background(() => reply({ error: { message: "服务端的内部说明" } }, 401));
  const fp = await bg.prepare();
  const port = bg.begin(pay(fp));
  const result = await final(port);
  assert.ok(result.type === "translate.done" && result.failure);
  assert.deepEqual(Object.keys(result.failure), ["code"]);
  const publicEvents = JSON.stringify(port.posted);
  for (const secret of ["服务端的内部说明", SAMPLE_KEY, GATEWAY.aiModel, GATEWAY.aiBaseUrl, "said", "detail", "promptVersion"]) {
    assert.equal(publicEvents.includes(secret), false, secret);
  }
});

test("卡片旁观侧边栏的任务，停止或离开不会取消侧边栏的工作", async () => {
  for (const action of ["stop", "navigate"] as const) {
    const hold = deferred();
    const bg = background(async (request) => { await hold.promise; return translated(request); });
    const fp = await bg.prepare();
    const panel = bg.begin({ type: "translate.start", video: VIDEO }, senders.panel());
    assert.ok(await until(() => bg.ai.posts().length > 0));
    const observer = bg.begin(read(fp));
    assert.ok(await until(() => events(observer).some((event) => event.type === "translate.started" && event.joined)));
    if (action === "stop") observer.send({ type: "translate.stop" });
    else bg.app.onTabRemoved(TAB);
    assert.equal(bg.ai.posts()[0]!.signal.aborted, false);
    hold.resolve();
    const complete = await final(panel);
    assert.ok(complete.type === "translate.done" && complete.state === "completed");
    await final(observer);
    assert.equal(events(observer).some((event) => event.type === "translate.segments"), false);
    assert.equal(bg.ai.posts().length, 1);
  }
});

test("停止只取消这张卡片发起的任务，已经发出去的请求一起中止", async () => {
  const bg = background(hangUntilAborted);
  const fp = await bg.prepare();
  const owner = bg.begin(pay(fp));
  assert.ok(await until(() => bg.ai.posts().length === 1));
  owner.send({ type: "translate.stop" });
  assert.ok(await until(() => bg.ai.posts()[0]!.signal.aborted));
  const result = await final(owner);
  assert.ok(result.type === "translate.done" && result.state === "canceled");
});

test("标签页换片、关掉卡片开关、来源被替换、清除缓存时丢弃在途的旧结果", async () => {
  for (const action of ["tab", "disable", "replace", "clear"] as const) {
    const hold = deferred();
    const bg = background(async (request) => { await hold.promise; return translated(request); });
    const fp = await bg.prepare();
    const port = bg.begin(pay(fp));
    assert.ok(await until(() => bg.ai.posts().length === 1), action);
    if (action === "tab") bg.app.onTabRemoved(TAB);
    if (action === "disable") {
      const oldValue = structuredClone(bg.fake.local.data[SETTINGS_STORAGE_KEY]);
      bg.change({ inPageCard: false });
      await bg.app.onStorageChanged({ [SETTINGS_STORAGE_KEY]: { oldValue, newValue: bg.fake.local.data[SETTINGS_STORAGE_KEY] } }, "local");
      assert.equal(bg.ai.posts()[0]!.signal.aborted, true);
    }
    if (action === "replace") assert.ok((await bg.send("imports.add", { video: VIDEO, fileName: "new.srt", text: savedFile })).ok);
    if (action === "clear") assert.ok((await bg.send("data.clear", { scope: "cache" }, senders.options())).ok);
    hold.resolve();
    await final(port, action);
    assert.equal(events(port).some((event) => event.type === "translate.segments"), false, action);
    await nextTurn();
    assert.equal(bg.ai.posts().length, 1);
  }
});

test("读取已有批次不碰会话密钥。密钥锁住时可以看到本机结果，但不能整理", async (t) => {
  const bg = background();
  const store = createSettingsStore({ storage: { local: bg.fake.local, session: bg.fake.session }, locks: createLocks() });
  const { settingsRevision } = await store.load();
  await store.save({ ...GATEWAY, ...DATA_CONSENT_CONFIRMED, language: "zh", rememberApiKey: true, aiApiKey: SAMPLE_KEY }, settingsRevision, fakePasskey());
  await store.confirmActivation();
  const fp = await bg.prepare();
  const full = await final(bg.begin(pay(fp)));
  assert.ok(full.type === "translate.done" && full.state === "completed");
  await store.lock();
  assert.equal((await store.load()).keyLocked, true);
  const spy = t.mock.method(bg.fake.session, "get");
  const saved = bg.begin(read(fp));
  const outcome = await final(saved);
  assert.ok(outcome.type === "translate.done" && outcome.pending === 0);
  assert.equal(events(saved).some((e) => e.type === "translate.segments" && e.stored), true);
  assert.ok(spy.mock.calls.every(({ arguments: args }) => {
    const [key] = args;
    return key != null && (Array.isArray(key) ? !key.includes(API_KEY_SESSION_KEY) : key !== API_KEY_SESSION_KEY);
  }), "本机只读不应读取密钥");
  assert.deepEqual(await final(bg.begin({ ...pay(fp), target: "tidy", purpose: "tidy" })), {
    type: "translate.refused", failure: { code: "NO_AI_CONFIG" },
  });
  assert.equal(bg.ai.posts().length, 1);
});

test("卡片共享每分钟三次的上限，读取和已完成的结果不计数，同端口连点仍只发一次", async () => {
  const bg = background();
  const fp = await bg.prepare();
  for (let i = 0; i < 4; i++) assert.equal((await final(bg.begin(read(fp)))).type, "translate.done");
  for (let i = 0; i < 2; i++) {
    const start = await bg.send<{ task: { id: string } }>("task.start", { kind: "qa", video: VIDEO, question: "问题 " + i }, card());
    assert.ok(start.ok, JSON.stringify(start));
    await bg.send("task.cancel", { taskId: start.value.task.id }, card());
  }
  const last = bg.begin(pay(fp));
  last.send(pay(fp));
  const done = await final(last);
  assert.ok(done.type === "translate.done" && done.state === "completed");
  assert.equal(events(last).filter((e) => e.type === "translate.started").length, 1);
  assert.equal((await final(bg.begin(pay(fp)))).type, "translate.done", "已有译文不占名额");
  assert.deepEqual(await final(bg.begin({ ...pay(fp), target: "tidy", purpose: "tidy" })), {
    type: "translate.refused", failure: { code: "CARD_RATE_LIMITED" },
  });
  assert.equal(bg.ai.posts().length, 1);
});

test("真实端口等待核对地址时停止、关闭端口和换视频都不发起任务", async (t) => {
  for (const action of ["stop", "close", "switch"]) {
    const bg = background();
    const fp = await bg.prepare();
    const hold = deferred();
    const get = t.mock.method(bg.fake.chrome.tabs, "get", async (id: number) => {
      await hold.promise;
      return { id, url: watchUrl(SAMPLE_ID) };
    });
    const port = bg.begin(pay(fp));
    assert.ok(await until(() => get.mock.callCount() > 0));
    if (action === "stop") port.send({ type: "translate.stop" });
    else if (action === "close") port.close();
    else bg.app.onTabRemoved(TAB);
    await nextTurn();
    hold.resolve();
    if (action !== "close") await final(port);
    await nextTurn();
    assert.deepEqual(bg.ai.sent, [], action);
    assert.deepEqual(await bg.send("task.list", {}), { ok: true, value: { tasks: [] } });
  }
});

test("另一个标签页主动接上的卡片也不能停止原任务，关联方退出不占限频", async () => {
  const hold = deferred();
  const bg = background(async (request) => { await hold.promise; return translated(request); });
  const fp = await bg.prepare();
  const origin = bg.begin(pay(fp));
  assert.ok(await until(() => bg.ai.posts().length === 1));
  const second = bg.begin(pay(fp), senders.cardFor(VIDEO, 8));
  assert.ok(await until(() => events(second).some((e) => e.type === "translate.started" && e.joined)), JSON.stringify(second.posted));
  second.send({ type: "translate.stop" });
  second.send({ type: "translate.stop" });
  bg.app.onTabRemoved(8);
  await final(second);
  assert.equal(bg.ai.posts()[0]!.signal.aborted, false);
  hold.resolve();
  const done = await final(origin);
  assert.ok(done.type === "translate.done" && done.state === "completed");
  for (let i = 0; i < 2; i++) {
    const start = await bg.send("task.start", { kind: "qa", video: VIDEO, question: "第二轮 " + i }, card());
    assert.ok(start.ok, JSON.stringify(start));
  }
  assert.equal(bg.ai.sent.length, 1);
});

test("可选站点只使用本机导入的字幕，撤权立即停掉卡片任务", async () => {
  const bg = background(hangUntilAborted);
  assert.ok((await bg.send("imports.add", { video: TUBE, fileName: "sample.srt", text: savedFile })).ok);
  const fp = await bg.prepare(TUBE, "local");
  const sender = senders.cardFor(TUBE, 9);
  const quiet = await final(bg.begin({ ...read(fp), video: TUBE }, sender));
  assert.ok(quiet.type === "translate.done" && quiet.pending === 1, JSON.stringify(quiet));
  const run = bg.begin({ ...pay(fp), video: TUBE, target: quiet.target }, sender);
  assert.ok(await until(() => bg.ai.sent.length === 1));
  bg.fake.revoke(TUBE_ORIGIN + "/*");
  await bg.app.onPermissionsChanged();
  assert.equal(bg.ai.sent[0]?.signal.aborted, true);
  assert.deepEqual(await final(run), { type: "translate.refused", failure: { code: "NOT_ENABLED" } });
  assert.deepEqual(bg.site.calls, []);
});


test("本标签页发起的任务重连后能停止，同页的第二个框架不能抢走停止权", async () => {
  const bg = background(hangUntilAborted);
  const fp = await bg.prepare();
  const owner = bg.begin(pay(fp));
  const started = (port: FakePort) => events(port).find((e) => e.type === "translate.started");
  assert.ok(await until(() => started(owner)?.canStop === true && bg.ai.posts().length > 0));
  const ownerTask = started(owner)!.task.id;
  const another = bg.begin(read(fp), { ...card(), frameId: 32 });
  assert.ok(await until(() => !!started(another)));
  assert.equal(started(another)?.canStop, false);
  another.send({ type: "translate.stop" });
  await final(another);
  assert.equal(bg.ai.posts()[0]?.signal.aborted, false);
  assert.deepEqual(await bg.send("task.cancel", { taskId: ownerTask }, card()), { ok: false, code: "TASK_NOT_FOUND" });
  owner.close();
  await nextTurn();
  assert.equal(bg.ai.posts()[0]?.signal.aborted, false);
  const back = bg.begin(read(fp), { ...card(), frameId: 45 });
  assert.ok(await until(() => !!started(back)));
  assert.equal(started(back)?.joined, true);
  assert.equal(started(back)?.canStop, true);
  assert.equal(started(back)?.task.id, ownerTask);
  back.send({ type: "translate.stop" });
  assert.ok(await until(() => !!bg.ai.posts()[0]?.signal.aborted));
  const result = await final(back);
  assert.ok(result.type === "translate.done" && result.state === "canceled");
  assert.equal(bg.ai.posts().length, 1);
});

test("传输层准备重发时必须重新核对标签页，不能只在登记任务时检查", async () => {
  for (const changed of [false, true]) {
    let sends = 0;
    const bg = background((request) => {
      if (++sends > 1) return translated(request);
      if (changed) bg.urls[TAB] = watchUrl("BV1Sample008");
      return chatReply("");
    });
    const fp = await bg.prepare();
    const result = await final(bg.begin(pay(fp)));
    if (changed) {
      assert.deepEqual(result, { type: "translate.refused", failure: { code: "VIDEO_CHANGED" } });
      assert.equal(sends, 1, "标签页变了，不再重发");
    } else {
      assert.ok(result.type === "translate.done" && result.state === "completed", JSON.stringify(result));
      assert.equal(sends, 2, "同片的空回复会触发一次传输层重发");
    }
  }
});

test("权限核对时清过缓存，旧端口不再使用同指纹的新字幕", async (t) => {
  const bg = background();
  const fp = await bg.prepare();
  const held = deferred();
  const get = t.mock.method(bg.fake.chrome.tabs, "get", async (id: number) => {
    await held.promise;
    return { id, url: watchUrl(SAMPLE_ID) };
  });
  const port = bg.begin(pay(fp));
  assert.ok(await until(() => get.mock.callCount() > 0));
  assert.ok((await bg.send("data.clear", { scope: "cache" }, senders.options())).ok);
  const fresh = await bg.prepare();
  assert.equal(fresh, fp);
  held.resolve();
  assert.deepEqual(await final(port), { type: "translate.refused", failure: { code: "LOCAL_DATA_CLEARED" } });
  assert.deepEqual(bg.ai.sent, []);
});

test("撤销卡片开关时单独核对，不能借用更改之前已查过开关、还在等待标签页的核对", async (t) => {
  const bg = background(hangUntilAborted);
  const fp = await bg.prepare();
  const owner = bg.begin(pay(fp));
  assert.ok(await until(() => !!bg.ai.posts()[0] && events(owner).some((e) => e.type === "translate.started")));
  const held = deferred();
  const get = t.mock.method(bg.fake.chrome.tabs, "get", async (id: number) => {
    await held.promise;
    return { id, url: watchUrl(SAMPLE_ID) };
  });
  const change = (patch: Record<string, unknown>) => {
    const oldValue = structuredClone(bg.fake.local.data[SETTINGS_STORAGE_KEY]);
    bg.change(patch);
    return bg.app.onStorageChanged({ [SETTINGS_STORAGE_KEY]: { oldValue, newValue: bg.fake.local.data[SETTINGS_STORAGE_KEY] } }, "local");
  };
  const first = change({});
  assert.ok(await until(() => get.mock.callCount() > 0));
  const second = change({ inPageCard: false });
  try {
    assert.ok(await until(() => !!bg.ai.posts()[0]?.signal.aborted), "撤销开关后，首次核对返回前就应该取消任务");
  } finally {
    held.resolve();
    await Promise.all([first, second]);
  }
  assert.equal(bg.ai.posts().length, 1);
});

test("已拒绝的重连端口即使没有主动断开，也会把停止权还给当前标签页", async (t) => {
  const bg = background(hangUntilAborted);
  const fp = await bg.prepare();
  const owner = bg.begin(pay(fp));
  const started = (port: FakePort) => events(port).find((e) => e.type === "translate.started");
  assert.ok(await until(() => !!started(owner) && !!bg.ai.posts()[0]));
  owner.close();
  await nextTurn();
  let calls = 0;
  t.mock.method(bg.fake.chrome.tabs, "get", async (id: number) => {
    if (++calls === 3) throw new Error("重连时发送进度前暂时读不到标签页");
    return { id, url: watchUrl(SAMPLE_ID) };
  });
  assert.deepEqual(await final(bg.begin(read(fp))), { type: "translate.refused", failure: { code: "VIDEO_CHANGED" } });
  const back = bg.begin(read(fp));
  assert.ok(await until(() => !!started(back)));
  if (!started(back)?.canStop) bg.app.onTabRemoved(TAB);
  assert.equal(started(back)?.canStop, true);
  back.send({ type: "translate.stop" });
  assert.ok(await until(() => !!bg.ai.posts()[0]?.signal.aborted));
});

test("卡片在本页保留着未存下的译文，只发送仍然缺失的段落。跳过清单只接受本版的分段编号", async () => {
  const bg = background(translated, 3);
  const fp = await bg.prepare();
  const source = await bg.send<TranscriptView>("card.transcript", { video: VIDEO, mode: "local" }, card());
  assert.ok(source.ok);
  const ids = source.value.transcript.segments.map((row) => row.id);
  assert.ok(ids.length > 1);
  const next = { ...pay(fp), pending: ids.length - 1, retained: ids.slice(0, 1) };
  for (const retained of [null, [], [7], [""], [ids[0], ids[0]]]) assert.equal(isCardTranslation({ ...next, retained }), false);
  assert.equal(isCardTranslation({ ...read(fp), retained: ids }), false);
  assert.deepEqual(await final(bg.begin({ ...next, retained: ["unknown-id"] })), { type: "translate.refused", failure: { code: "VIDEO_CHANGED" } });
  assert.equal(bg.ai.sent.length, 0);
  const result = await final(bg.begin(next));
  assert.ok(result.type === "translate.done" && result.state === "completed");
  assert.equal(bg.ai.sent.length, 1);
  const payload = JSON.stringify(bg.ai.sent[0]!.body);
  assert.ok(!payload.includes(ids[0]!));
  assert.ok(ids.slice(1).every((id) => payload.includes(id)));
});
