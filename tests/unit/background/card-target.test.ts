// 用真实消息分发核对卡片的作用范围。地址来自浏览器，页面发来的编号不能改变它。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../../../src/background/app.ts";
import type { MessageSender } from "../../../src/background/senders.ts";
import { videoKey } from "../../../src/core/video-ref.ts";
import { SETTINGS_STORAGE_KEY } from "../../../src/shared/names.ts";
import { CONFIRMED, createFakeChrome, senders, TUBE_ORIGIN, watchUrl } from "../../helpers/chrome.ts";
import { SAMPLE_ID, SAMPLE_KEY, SAMPLE_VIDEO_ID, SAMPLE_VIDEO_KEY } from "../../helpers/sample-videos.ts";

const current = SAMPLE_VIDEO_KEY;
const other = SAMPLE_KEY;
const secondPart = videoKey({ platform: "bilibili", videoId: SAMPLE_VIDEO_ID, segment: 2 });
const tube = videoKey({ platform: "youtube", videoId: "test-card" });

function appOn() {
  const fake = createFakeChrome({
    local: { [SETTINGS_STORAGE_KEY]: CONFIRMED },
    prompts: { "skim/chapters.md": "概览", "skim/verdict.md": "结论", "common/qa.md": "问答" },
  });
  const app = createApp(fake.deps({ warn() {}, error() {} }));
  const send = (type: string, req: unknown, sender: MessageSender = senders.card()) => app.dispatch({ type, req }, sender);
  return { fake, send };
}

test("卡片发消息时核对视频和分 P，不采信另一个视频的编号", async () => {
  const { fake, send } = appOn();
  for (const video of [other, secondPart, tube]) {
    for (const [type, req] of [
      ["card.setOverride", { video, value: "collapsed" }],
      ["task.start", { video, kind: "overview" }],
      ["task.start", { video, kind: "qa", question: "讲了什么？" }],
      ["transcript.get", { video, mode: "light" }],
      ["ratings.get", { video, kind: "course" }],
    ] as const) assert.deepEqual(await send(type, req), { ok: false, code: "VIDEO_CHANGED" }, type);
  }
  assert.deepEqual(await send("task.list", {}, senders.panel()), { ok: true, value: { tasks: [] } });
  assert.deepEqual(fake.calls.fetches, []);
});

test("找不到卡片所在的播放页、顶层页面或正在换片时都不认上一条视频", async () => {
  const { send } = appOn();
  const card = senders.card();
  for (const sender of [
    { ...card, frameId: 0 },
    { ...card, documentLifecycle: "prerender" },
    { ...card, documentLifecycle: "pending_deletion" },
    { ...card, tab: { id: 21, url: "https://example.org/" } },
    { ...card, tab: { id: 21, url: watchUrl(), pendingUrl: watchUrl(SAMPLE_ID) } },
  ]) assert.deepEqual(await send("task.list", {}, sender), { ok: false, code: "VIDEO_CHANGED" });
  assert.deepEqual(await send("task.list", {}, { ...card, tab: { id: 21 } }), { ok: false, code: "NOT_ENABLED" });
  const same = { ...card, documentLifecycle: "active", tab: { id: 21, url: watchUrl(), pendingUrl: watchUrl() + "?t=10" } };
  assert.deepEqual(await send("task.list", {}, same), { ok: true, value: { tasks: [] } });
});

test("可选站点撤权后，原来的卡片不能读视频资料或再开始任务", async () => {
  const { send, fake } = appOn();
  const card = senders.cardFor(tube);
  const grant = `${TUBE_ORIGIN}/*`;
  fake.grant(grant);
  assert.deepEqual(await send("task.list", {}, card), { ok: true, value: { tasks: [] } });
  fake.revoke(grant);
  assert.deepEqual(await send("task.list", {}, card), { ok: false, code: "NOT_ENABLED" });
  assert.deepEqual(await send("task.start", { kind: "verdict", video: tube }, card), { ok: false, code: "NOT_ENABLED" });
});

test("只给卡片本片任务。另一个视频的任务即使知道编号也停不掉", async () => {
  const { send } = appOn();
  const panel = senders.panel();
  const start = async (video: typeof current) => {
    const reply = await send("task.start", { video, kind: "overview" }, panel);
    assert.ok(reply.ok, JSON.stringify(reply));
    return (reply.value as { task: { id: string } }).task;
  };
  const here = await start(current);
  const there = await start(other);
  assert.deepEqual(await send("task.list", {}), { ok: true, value: { tasks: [here] } });
  assert.deepEqual(await send("task.cancel", { taskId: there.id }), { ok: false, code: "TASK_NOT_FOUND" });
  assert.equal((await send("task.cancel", { taskId: here.id })).ok, true);
  assert.deepEqual(await send("task.list", {}, senders.cardFor(other)), { ok: true, value: { tasks: [there] } });
});

test("原会话仍在时换了网页，不展示旧的章节和观看状态", async () => {
  const { send } = appOn();
  assert.ok((await send("playback.info", { video: other, durationSec: 600 }, senders.content(watchUrl(SAMPLE_ID), 21))).ok);
  assert.deepEqual(await send("session.get", {}), { ok: true, value: { session: null } });
  assert.deepEqual(await send("card.chapters", {}), { ok: false, code: "SESSION_NOT_FOUND" });
});

test("同一视频里，侧边栏的提问只由侧边栏管理", async () => {
  const { send } = appOn();
  const panel = senders.panel();
  const reply = await send("task.start", { video: current, kind: "qa", question: "这是哪个例子？" }, panel);
  assert.ok(reply.ok);
  const taskId = (reply.value as { task: { id: string } }).task.id;
  assert.deepEqual(await send("task.list", {}), { ok: true, value: { tasks: [] } });
  assert.deepEqual(await send("task.cancel", { taskId }), { ok: false, code: "TASK_NOT_FOUND" });
  assert.ok((await send("task.cancel", { taskId }, panel)).ok);
});
