// 播放页卡片只能解释和读取本标签页、本视频的画面。浏览器、播放器和模型都用自造数据。
import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAME_LIMIT, KEEP_MS } from "../../../../src/background/services/frame-explain.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import type { CardFrameView, CardFramesView, FrameEntryView } from "../../../../src/shared/messages/frame.ts";
import { FRAME_RESULTS_KEY, IMAGE_PROBE_STORAGE_KEY, SETTINGS_STORAGE_KEY } from "../../../../src/shared/names.ts";
import { senders, TUBE_ORIGIN, tubeUrl, watchUrl } from "../../../helpers/chrome.ts";
import { deferred } from "../../../helpers/deferred.ts";
import { chatReply, hangUntilAborted, type SentRequest } from "../../../helpers/fake-model-service.ts";
import { untilAborted, ZH } from "../../../helpers/fake-site-service.ts";
import { SAMPLE_ID, SAMPLE_KEY as VIDEO, SAMPLE_VIDEO_KEY as OTHER } from "../../../helpers/sample-videos.ts";
import { studyBackground, type StudyBackgroundOptions } from "../../../helpers/study-background.ts";
import { until } from "../../../helpers/wait-until.ts";

const TAB = 31;
const tube = videoKey({ platform: "youtube", videoId: "tube-sample" });
const card = (tabId = TAB, url = watchUrl(SAMPLE_ID)) => ({
  ...senders.card(tabId), tab: { id: tabId, windowId: 3, url, pendingUrl: url },
});
const image = "data:image/jpeg;base64," + "Q".repeat(200);
const capture = (_tab: number, message: unknown) => ({
  ok: true, value: { dataUrl: image, width: 480, height: 240, atSec: 12.5, video: (message as { req: { video: string } }).req.video },
});
const probe = (request: SentRequest): boolean => JSON.stringify(request.body?.messages).includes("这张小图是什么颜色");
const setup = (options: StudyBackgroundOptions = {}) => studyBackground({
  urlTabs: { [TAB]: watchUrl(SAMPLE_ID), [TAB + 1]: watchUrl(SAMPLE_ID) },
  tabReply: capture, handler: (request) => chatReply(probe(request) ? "红色" : "横轴是时间。"), ...options,
});
const entries = async (bg: ReturnType<typeof setup>, video = VIDEO, sender = card()) => {
  const result = await bg.send<CardFramesView>("frame.cardRecent", { video }, sender);
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.value.video, video);
  return result.value.entries;
};

test("仅读历史不截图，也不打开侧边栏；主动解释后返回本视频的文字和时间点，不返回图像或标签页信息", async () => {
  const urlTabs = { [TAB]: watchUrl(SAMPLE_ID), [TAB + 1]: watchUrl(SAMPLE_ID) };
  const bg = setup({ urlTabs });
  assert.deepEqual(await entries(bg), []);
  assert.equal(bg.fake.calls.tabMessages.length, 0);
  assert.deepEqual(bg.ai.posts(), []);
  const started = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(started.ok && started.value.video === VIDEO);
  assert.equal(started.value.entry.state, "running");
  assert.equal(started.value.entry.canStop, true);
  assert.ok(await until(async () => (await entries(bg))[0]?.state === "done"));
  const result = await entries(bg);
  assert.equal(result[0]?.explanation, "横轴是时间。");
  assert.equal(result[0]?.atSec, 12.5);
  assert.equal(result[0]?.canStop, false);
  assert.doesNotMatch(JSON.stringify([started, result]), /tabId|width|height|dataUrl|base64|detail/);
  assert.deepEqual(bg.fake.calls.panelOpens, []);
  assert.equal(bg.fake.calls.tabMessages.filter((entry) => (entry.message as { type: string }).type === "player.captureFrame").length, 1);
  assert.equal(bg.ai.posts().filter((request) => !probe(request)).length, 1);
  urlTabs[TAB] = watchUrl();
  assert.deepEqual(await entries(bg, OTHER, card(TAB, watchUrl())), []);
  assert.deepEqual(await bg.send("frame.cardRecent", { video: VIDEO }, card()), { ok: false, code: "VIDEO_CHANGED" });
  assert.deepEqual(await entries(bg, VIDEO, card(TAB + 1)), []);
});

test("卡片不能指定标签页、冒认其他视频或跨到侧边栏路由；非卡片不能借用卡片入口", async () => {
  const bg = setup();
  for (const type of ["frame.cardRecent", "frame.cardExplain", "frame.cardCancel"]) {
    const req = { video: VIDEO, ...(type === "frame.cardCancel" ? { id: "entry" } : {}) };
    for (const sender of [senders.panel(), senders.options(), senders.content(watchUrl(SAMPLE_ID), TAB)]) {
      assert.deepEqual(await bg.send(type, req, sender), { ok: false, code: "FORBIDDEN" });
    }
    assert.deepEqual(await bg.send(type, { ...req, tabId: TAB }, card()), { ok: false, code: "INVALID_REQUEST" });
    assert.deepEqual(await bg.send(type, { ...req, video: OTHER }, card()), { ok: false, code: "VIDEO_CHANGED" });
    assert.deepEqual(await bg.send(type, req, { ...card(), tab: { ...card().tab, pendingUrl: watchUrl() } }), { ok: false, code: "VIDEO_CHANGED" });
  }
  assert.deepEqual(await bg.send("frame.explain", { video: VIDEO, tabId: TAB }, card()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await bg.send("frame.recent", { tabId: TAB }, card()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await bg.send("frame.explainHere", { video: VIDEO }, card()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(bg.ai.posts(), []);
  assert.deepEqual(bg.fake.calls.tabMessages, []);
});

test("只取还在有效期内的本片结果，包括侧边栏发起的。错误码跟随卡片语言，服务原话不回传", async () => {
  const bg = setup();
  const now = bg.fake.timers.now();
  const entry = {
    id: "recent", state: "failed", phase: "finished", video: VIDEO, tabId: TAB, createdAt: now,
    width: 640, height: 360, error: { code: "AI_REQUEST_FAILED", detail: "服务详情", said: "原话" },
  };
  await bg.fake.session.set({ [FRAME_RESULTS_KEY]: [
    entry,
    { ...entry, id: "old", createdAt: now - KEEP_MS - 1 },
    { ...entry, id: "other", video: OTHER },
    { ...entry, id: "elsewhere", tabId: TAB + 1 },
    { ...entry, id: "invalid", phase: { dataUrl: image } },
  ] });
  assert.deepEqual(await entries(bg), [{
    id: "recent", state: "failed", phase: "finished", canStop: false, error: "AI_REQUEST_FAILED", expiresAt: now + KEEP_MS,
  }]);
  bg.fake.timers.advance(KEEP_MS + 1);
  assert.deepEqual(await entries(bg), []);
  assert.equal(bg.ai.posts().length, 0);
});

test("未启用、卡片已关闭或 YouTube 未授权时不读历史也不启动解释", async () => {
  for (const type of ["frame.cardRecent", "frame.cardExplain"]) {
    const bg = setup();
    assert.deepEqual(await bg.send(type, { video: tube }, card(TAB, tubeUrl())), { ok: false, code: "NOT_ENABLED" });
    const settings = bg.fake.local.data[SETTINGS_STORAGE_KEY] as Record<string, unknown>;
    await bg.fake.local.set({ [SETTINGS_STORAGE_KEY]: { ...settings, inPageCard: false } });
    assert.deepEqual(await bg.send(type, { video: VIDEO }, card()), { ok: false, code: "CARD_DISABLED" });
    await bg.fake.local.remove(SETTINGS_STORAGE_KEY);
    assert.deepEqual(await bg.send(type, { video: VIDEO }, card()), { ok: false, code: "NOT_ENABLED" });
    assert.equal(bg.ai.posts().length, 0);
    assert.equal(bg.fake.calls.tabMessages.filter((entry) => (entry.message as { type?: string }).type === "player.captureFrame").length, 0);
  }
});

test("已授权的 YouTube 卡片只取当前帧，不打开文字稿。模型未配置时不截取，不弹出验证", async () => {
  for (const withoutAi of [true, false]) {
    const bg = setup({ withoutAi, grantedOrigins: [TUBE_ORIGIN + "/*"], urlTabs: { [TAB]: tubeUrl() } });
    const sender = card(TAB, tubeUrl());
    const started = await bg.send<CardFrameView>("frame.cardExplain", { video: tube }, sender);
    assert.ok(started.ok);
    assert.ok(await until(async () => (await entries(bg, tube, sender))[0]?.state === (withoutAi ? "failed" : "done")));
    assert.deepEqual(bg.site.calls, []);
    assert.equal(bg.fake.calls.tabMessages.length, withoutAi ? 0 : 1);
    assert.deepEqual(bg.fake.calls.panelOpens, []);
    if (withoutAi) assert.equal(bg.ai.posts().length, 0);
  }
});

test("卡片、侧边栏和播放页图标共用每标签页的频率上限", async () => {
  const bg = setup();
  for (let i = 0; i < FRAME_LIMIT - 1; i++) assert.ok((await bg.send("frame.explain", { video: VIDEO, tabId: TAB })).ok);
  assert.ok((await bg.send("frame.cardExplain", { video: VIDEO }, card())).ok);
  assert.deepEqual(await bg.send("frame.cardExplain", { video: VIDEO }, card()), { ok: false, code: "FRAME_RATE_LIMITED" });
  assert.deepEqual(await bg.send("frame.explainHere", { video: VIDEO }, senders.content(watchUrl(SAMPLE_ID), TAB)), { ok: false, code: "FRAME_RATE_LIMITED" });
  assert.ok((await bg.send("frame.cardExplain", { video: VIDEO }, card(TAB + 1))).ok);
  for (const sender of [card(), card(TAB + 1)]) assert.ok(await until(async () => (await entries(bg, VIDEO, sender)).every((row) => row.state !== "running")));
});

test("停止只影响本卡片发起的本次解释，其他标签页或另一个视频不能停止", async () => {
  const bg = setup({ handler: (req) => probe(req) ? chatReply("红色") : hangUntilAborted(req) });
  const start = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(start.ok);
  assert.ok(await until(() => bg.ai.posts().some((req) => !probe(req))));
  const request = bg.ai.posts().find((req) => !probe(req))!;
  const id = start.value.entry.id;
  assert.deepEqual(await bg.send("frame.cardCancel", { video: VIDEO, id }, card(TAB + 1)), { ok: false, code: "TASK_NOT_FOUND" });
  assert.deepEqual(await bg.send("frame.cardCancel", { video: OTHER, id }, card(TAB, watchUrl())), { ok: false, code: "TASK_NOT_FOUND" });
  assert.equal(request.signal.aborted, false);
  assert.ok((await bg.send("frame.cardCancel", { video: VIDEO, id }, card())).ok);
  assert.ok(await until(() => request.signal.aborted));
  assert.equal((await entries(bg))[0]?.error, "TASK_CANCELED");
});

test("检查能否看图时停止，取消进行中的检查，不记录能力、不读字幕、不截帧", async (t) => {
  const hold = deferred();
  t.after(hold.resolve);
  const bg = setup({ handler: async (request) => {
    await Promise.race([hold.promise, hangUntilAborted(request)]);
    return chatReply("红色");
  } });
  const start = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(start.ok);
  assert.ok(await until(() => bg.ai.posts().some(probe)));
  const req = bg.ai.posts().find(probe)!;
  assert.ok((await bg.send("frame.cardCancel", { video: VIDEO, id: start.value.entry.id }, card())).ok);
  assert.ok(await until(() => req.signal.aborted));
  hold.resolve();
  assert.equal((await entries(bg))[0]?.error, "TASK_CANCELED");
  assert.equal(bg.fake.local.data[IMAGE_PROBE_STORAGE_KEY], undefined);
  assert.deepEqual(bg.fake.calls.tabMessages, []);
  assert.deepEqual(bg.site.calls, []);
});

test("同一帧连点只发一次；卡片停止后，侧边栏仍然可以等到共用的结果", async (t) => {
  const hold = deferred();
  t.after(() => hold.resolve());
  const bg = setup({ handler: async (req) => {
    if (probe(req)) return chatReply("红色");
    await hold.promise;
    return chatReply("共用的结果");
  } });
  const panel = await bg.send<FrameEntryView>("frame.explain", { tabId: TAB, video: VIDEO });
  assert.ok(panel.ok);
  assert.ok(await until(() => bg.ai.posts().some((req) => !probe(req))));
  const tasks = await bg.send<{ tasks: { id: string; kind: string }[] }>("task.list", {});
  assert.ok(tasks.ok);
  const taskId = tasks.value.tasks.find((task) => task.kind === "frame-explain")?.id;
  assert.ok(taskId);
  assert.deepEqual(await bg.send("task.cancel", { taskId }, card()), { ok: false, code: "TASK_NOT_FOUND" });
  assert.equal(bg.ai.posts().find((req) => !probe(req))?.signal.aborted, false);
  assert.deepEqual(await bg.send("frame.cardCancel", { video: VIDEO, id: panel.value.id }, card()), { ok: false, code: "TASK_NOT_FOUND" });
  const start = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(start.ok);
  assert.ok(await until(async () => (await entries(bg)).some((row) => row.id === start.value.entry.id && row.phase === "thinking")));
  assert.ok((await bg.send("frame.cardCancel", { video: VIDEO, id: start.value.entry.id }, card())).ok);
  hold.resolve();
  assert.ok(await until(async () => (await entries(bg)).some((row) => row.id === panel.value.id && row.explanation === "共用的结果")));
  assert.equal((await entries(bg)).find((row) => row.id === start.value.entry.id)?.error, "TASK_CANCELED");
  assert.equal(bg.ai.posts().filter((req) => !probe(req)).length, 1);
});

test("独立核对视频信息时停止，会中止请求，不再读取字幕或截帧", async () => {
  const bg = setup();
  bg.site.script.videoInfo = (_ref, ctx) => untilAborted(ctx);
  const result = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(result.ok);
  assert.ok(await until(() => bg.site.count("readVideoInfo") > 0));
  assert.ok((await bg.send("frame.cardCancel", { video: VIDEO, id: result.value.entry.id }, card())).ok);
  assert.equal(bg.site.calls[0]?.ctx.signal.aborted, true);
  assert.equal((await entries(bg))[0]?.error, "TASK_CANCELED");
  assert.equal(bg.site.count("listCaptionTracks"), 0);
  assert.equal(bg.fake.calls.tabMessages.length, 0);
});

test("关闭本次解释不打断同视频的共用字幕读取，读完不再截图", async (t) => {
  const gate = deferred(), bg = setup();
  t.after(gate.resolve);
  bg.site.script.tracks = async () => {
    await gate.promise;
    return { ok: true, value: [ZH] };
  };
  const result = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(result.ok);
  assert.ok(await until(() => bg.site.count("listCaptionTracks") === 1));
  const panel = bg.send("transcript.get", { video: VIDEO, mode: "full" });
  assert.ok((await bg.send("frame.cardCancel", { video: VIDEO, id: result.value.entry.id }, card())).ok);
  gate.resolve();
  assert.ok((await panel).ok);
  assert.equal(bg.site.count("listCaptionTracks"), 1);
  assert.equal(bg.site.count("readCaptions"), 1);
  assert.equal((await entries(bg))[0]?.error, "TASK_CANCELED");
  assert.equal(bg.fake.calls.tabMessages.length, 0);
  assert.equal(bg.ai.posts().filter((req) => !probe(req)).length, 0);
});

test("取字幕期间网页换片，截帧前再次核对地址。来自旧卡片的迟到操作也拿不到记录", async (t) => {
  const gate = deferred(), urlTabs = { [TAB]: watchUrl(SAMPLE_ID) };
  const bg = setup({ urlTabs });
  t.after(gate.resolve);
  bg.site.script.tracks = async () => {
    await gate.promise;
    return { ok: true, value: [ZH] };
  };
  const result = await bg.send<CardFrameView>("frame.cardExplain", { video: VIDEO }, card());
  assert.ok(result.ok);
  assert.ok(await until(() => bg.site.count("listCaptionTracks") === 1));
  urlTabs[TAB] = watchUrl();
  gate.resolve();
  const failed = await until(async () => {
    const panel = await bg.send<{ entries: FrameEntryView[] }>("frame.recent", { tabId: TAB });
    return panel.ok && panel.value.entries[0]?.state !== "running" && panel.value.entries[0]?.error?.code === "FRAME_VIDEO_CHANGED";
  });
  assert.ok(failed);
  assert.equal(bg.fake.calls.tabMessages.length, 0);
  assert.equal(bg.ai.posts().filter((req) => !probe(req)).length, 0);
});

test("截帧期间换片、导航中、撤回授权、撤回同意或关闭卡片，浏览器即使返回原片画面也不发送", async (t) => {
  for (const reason of ["changed", "pending", "revoked", "consent", "disabled"] as const) {
    const urlTabs = { [TAB]: tubeUrl() };
    const gate = deferred();
    t.after(gate.resolve);
    const bg = setup({
      urlTabs, grantedOrigins: [TUBE_ORIGIN + "/*"], tabReply: async (tab, msg) => {
        await gate.promise;
        return capture(tab, msg);
      },
    });
    const started = await bg.send<CardFrameView>("frame.cardExplain", { video: tube }, card(TAB, tubeUrl()));
    assert.ok(started.ok);
    assert.ok(await until(() => bg.fake.calls.tabMessages.length === 1));
    if (reason === "changed") urlTabs[TAB] = tubeUrl("different");
    if (reason === "pending") Object.assign(bg.fake.chrome.tabs, { get: async () => ({ url: tubeUrl(), pendingUrl: tubeUrl("different") }) });
    if (reason === "revoked") bg.fake.revoke(TUBE_ORIGIN + "/*");
    if (reason === "consent" || reason === "disabled") {
      const saved = bg.fake.local.data[SETTINGS_STORAGE_KEY] as Record<string, unknown>;
      const patch = reason === "disabled" ? { inPageCard: false } : { dataConsentFingerprint: "", dataConsentVersion: 0 };
      await bg.fake.local.set({ [SETTINGS_STORAGE_KEY]: { ...saved, ...patch } });
    }
    gate.resolve();
    const expected = { changed: "FRAME_VIDEO_CHANGED", pending: "FRAME_VIDEO_CHANGED", revoked: "NOT_ENABLED", consent: "NO_DATA_CONSENT", disabled: "CARD_DISABLED" }[reason];
    let entry: FrameEntryView | undefined;
    assert.ok(await until(async () => {
      const panel = await bg.send<{ entries: FrameEntryView[] }>("frame.recent", { tabId: TAB });
      entry = panel.ok ? panel.value.entries[0] : undefined;
      return entry?.state !== "running";
    }));
    assert.equal(entry?.error?.code, expected, reason);
    assert.equal(bg.ai.posts().filter((req) => !probe(req)).length, 0);
    assert.equal((await bg.send("frame.cardRecent", { video: tube }, card(TAB, tubeUrl()))).ok, reason === "consent", reason);
  }
});
