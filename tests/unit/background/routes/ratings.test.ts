import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../../../../src/background/app.ts";
import type { MessageSender } from "../../../../src/background/senders.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { RATINGS_STORAGE_KEY, SETTINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY } from "../../../../src/shared/names.ts";
import { exportOver } from "../../../helpers/backup-port.ts";
import { CONFIRMED, createFakeChrome, SAMPLE_VIDEO_ID, senders, TUBE_ORIGIN, tubeUrl, watchUrl } from "../../../helpers/chrome.ts";
import { SAMPLE_VIDEO_KEY as VIDEO } from "../../../helpers/sample-videos.ts";

const OTHER_ID = "BV1Sample002";
const OTHER = videoKey({ platform: "bilibili", videoId: OTHER_ID });
const current = { video: VIDEO, kind: "course" };
const card = senders.card(21);
const options = senders.options();
const panel = senders.panel();

function appOn(confirmed = true) {
  const urlTabs: Record<number, string> = {};
  const fake = createFakeChrome({ urlTabs, grantedOrigins: [`${TUBE_ORIGIN}/*`], local: confirmed ? { [SETTINGS_STORAGE_KEY]: CONFIRMED } : {} });
  const app = createApp(fake.deps({ warn() {}, error() {} }));
  const send = (type: string, req: unknown, sender: MessageSender) => app.dispatch({ type, req }, sender);
  const open = (tab = 21, other = false) => {
    urlTabs[tab] = watchUrl(other ? OTHER_ID : SAMPLE_VIDEO_ID);
    return send("playback.info", { video: other ? OTHER : VIDEO, durationSec: 600, channel: "123456789" }, senders.content(watchUrl(other ? OTHER_ID : SAMPLE_VIDEO_ID), tab));
  };
  return { fake, app, send, open, urlTabs };
}

test("未启用时既不查也不写。启用后不接受网页、别的扩展页和不属于卡片的标签页", async () => {
  const disabled = appOn(false);
  for (const [type, req, sender] of [
    ["ratings.get", current, card],
    ["ratings.set", { ...current, stars: 2 }, card],
    ["ratings.count", {}, options],
    ["ratings.summary", {}, options],
    ["ratings.triage", {}, senders.triage()],
    ["ratings.clear", {}, options],
  ] as const) assert.deepEqual(await disabled.send(type, req, sender), { ok: false, code: "NOT_ENABLED" });
  assert.equal(RATINGS_STORAGE_KEY in disabled.fake.local.data, false);
  assert.deepEqual(disabled.fake.calls.tabGets, [], "未启用就不读标签页");

  const { fake, send, open } = appOn();
  assert.deepEqual(await send("ratings.get", current, card), { ok: false, code: "SESSION_NOT_FOUND" });
  await open();
  for (const sender of [senders.content(), options, senders.triage()]) {
    assert.deepEqual(await send("ratings.get", current, sender), { ok: false, code: "FORBIDDEN" });
    assert.deepEqual(await send("ratings.set", { ...current, stars: 5 }, sender), { ok: false, code: "FORBIDDEN" });
  }
  for (const sender of [card, panel, senders.triage(), senders.content()]) {
    assert.deepEqual(await send("ratings.count", {}, sender), { ok: false, code: "FORBIDDEN" });
    assert.deepEqual(await send("ratings.summary", {}, sender), { ok: false, code: "FORBIDDEN" });
    assert.deepEqual(await send("ratings.clear", {}, sender), { ok: false, code: "FORBIDDEN" });
  }
  for (const extra of [{ stars: 7 }, { stars: 2.5 }, { stars: "3" }, { stars: 4, kind: "new" }, { tabId: 21, stars: 5 }, { channel: "other", stars: 3 }, { channelId: "x y", stars: 3 }]) {
    assert.deepEqual(await send("ratings.set", { ...current, ...extra }, card), { ok: false, code: "INVALID_REQUEST" });
  }
  assert.deepEqual(await send("ratings.get", { ...current, stars: 4 }, card), { ok: false, code: "INVALID_REQUEST" });
  assert.deepEqual(await send("ratings.set", { ...current, stars: 4 }, panel), { ok: false, code: "INVALID_REQUEST" });
  assert.equal(RATINGS_STORAGE_KEY in fake.local.data, false);
});

test("稍后再看只读本机已有清单的偏好调整量，不收外部指定的频道、标题或视频", async () => {
  const { fake, send, open } = appOn();
  const triage = senders.triage();
  for (const sender of [card, panel, options, senders.content(), senders.otherPage()]) {
    assert.deepEqual(await send("ratings.triage", {}, sender), { ok: false, code: "FORBIDDEN" });
  }
  for (const req of [{ video: OTHER }, { channelId: "123456789" }, { title: "公开课" }]) {
    assert.deepEqual(await send("ratings.triage", req, triage), { ok: false, code: "INVALID_REQUEST" });
  }
  await open();
  await send("ratings.set", { ...current, stars: 5 }, card);
  const fetchedAt = fake.timers.now();
  const channel = { platform: "bilibili", channelId: "123456789" };
  const sameType = videoKey({ platform: "bilibili", videoId: "BV1Sample003" });
  const items = [
    { videoKey: VIDEO, channel, title: "公开课" },
    { videoKey: OTHER, channel, title: "一堂公开课" },
    { videoKey: sameType, channel: { ...channel, platform: "youtube" }, title: "A lecture on drawing" },
    { videoKey: "youtube:abcdefghijk", channel, title: "公开课" },
  ];
  const list = { fetchedAt, count: items.length, items };
  fake.local.data[TRIAGE_STORAGE_KEY] = { version: 1, list, official: {} };
  const before = structuredClone(fake.local.data);
  const reply = await send("ratings.triage", {}, triage);
  assert.deepEqual(reply, { ok: true, value: { fetchedAt, adjustments: { [OTHER]: 0.3, [sameType]: 0.1 } } });
  assert.deepEqual(fake.local.data, before);
  assert.deepEqual(fake.calls.fetches, []);
  assert.deepEqual(fake.calls.tabMessages, []);
  await send("ratings.clear", {}, options);
  assert.deepEqual(await send("ratings.triage", {}, triage), { ok: true, value: { fetchedAt, adjustments: {} } });
  fake.timers.advance(31 * 24 * 60 * 60 * 1000);
  assert.deepEqual(await send("ratings.triage", {}, triage), { ok: false, code: "TRIAGE_LIST_CLEARED" });
});

test("卡片打分后侧边栏能读到，换视频后过期的确认写不进去。只传刷新信号，不请求模型", async () => {
  const { fake, send, open } = appOn();
  await open();
  assert.deepEqual(await send("ratings.get", current, card), { ok: true, value: { stars: null, adjustment: 0, channelMatch: false, kindMatch: false } });
  assert.equal(RATINGS_STORAGE_KEY in fake.local.data, false, "打开视频不记录");
  const rated = { ok: true, value: { stars: 5, adjustment: 0, channelMatch: false, kindMatch: false } };
  assert.deepEqual(await send("ratings.set", { ...current, stars: 5 }, card), rated);
  assert.deepEqual(await send("ratings.get", { ...current, tabId: 21 }, panel), rated);
  assert.deepEqual(fake.calls.broadcasts.at(-1), { type: "ratings.changed" });
  const stored = JSON.stringify(fake.local.data[RATINGS_STORAGE_KEY]);
  assert.ok(!stored.includes(SAMPLE_VIDEO_ID) && !stored.includes("123456789"));
  await open(21, true);
  assert.deepEqual(await send("ratings.set", { ...current, stars: 1 }, card), { ok: false, code: "VIDEO_CHANGED" });
  assert.equal(JSON.stringify(fake.local.data[RATINGS_STORAGE_KEY]), stored);
  assert.deepEqual(await send("ratings.get", { ...current, video: OTHER }, senders.cardFor(OTHER)), { ok: true, value: { stars: null, adjustment: 0.3, channelMatch: true, kindMatch: true } });
  assert.deepEqual(fake.calls.fetches, []);
  assert.deepEqual(fake.calls.tabMessages, []);
});

test("未播放时可以打分。标签页地址已经换了，旧会话不能再给上个视频打分", async () => {
  const { send, open, urlTabs } = appOn();
  urlTabs[21] = watchUrl(SAMPLE_VIDEO_ID);
  const request = { ...current, channelId: "8888", stars: 5 };
  assert.deepEqual(await send("ratings.set", request, card), { ok: true, value: { stars: 5, adjustment: 0, channelMatch: false, kindMatch: false } });
  await open();
  urlTabs[21] = watchUrl(OTHER_ID);
  assert.deepEqual(await send("ratings.set", { ...request, stars: 2 }, card), { ok: false, code: "VIDEO_CHANGED" });
  assert.deepEqual(await send("ratings.get", { video: OTHER, channelId: "8888", kind: "course" }, senders.cardFor(OTHER)), { ok: true, value: { stars: null, adjustment: 0.3, channelMatch: true, kindMatch: true } });
  assert.deepEqual(await send("ratings.get", { video: OTHER, kind: null }, senders.cardFor(OTHER)), { ok: true, value: { stars: null, adjustment: 0, channelMatch: false, kindMatch: false } });
});

test("两个标签页同时写不丢，改分和撤销只影响自己的记录。设置页能只清空评分", async () => {
  const { fake, send, open } = appOn();
  await Promise.all([open(), open(22, true)]);
  const count = () => send("ratings.count", {}, options);
  const rateFirst = (stars: number | null) => send("ratings.set", { ...current, stars }, card);
  await Promise.all([rateFirst(1), send("ratings.set", { video: OTHER, kind: "tutorial", stars: 3, tabId: 22 }, panel)]);
  assert.deepEqual(await count(), { ok: true, value: { count: 2 } });
  assert.deepEqual(await send("ratings.summary", { video: VIDEO }, options), { ok: false, code: "INVALID_REQUEST" });
  assert.deepEqual(await send("ratings.summary", {}, options), { ok: true, value: {
    count: 2, channels: 1, types: [{ kind: "course", count: 1, adjustment: -0.1 }, { kind: "tutorial", count: 1, adjustment: 0 }],
  } });
  await rateFirst(5);
  assert.deepEqual(await count(), { ok: true, value: { count: 2 } });
  await rateFirst(null);
  assert.deepEqual(await count(), { ok: true, value: { count: 1 } });
  assert.deepEqual(await send("ratings.clear", {}, options), { ok: true, value: {} });
  assert.deepEqual(await count(), { ok: true, value: { count: 0 } });
  assert.deepEqual(await send("ratings.summary", {}, options), { ok: true, value: { count: 0, channels: 0, types: [] } });
  assert.equal(RATINGS_STORAGE_KEY in fake.local.data, false);
  assert.ok(fake.local.data[SETTINGS_STORAGE_KEY]);
});

test("YouTube 频道名和 B 站编号即便写法相同，也只按相同平台的频道匹配。类型可以跨站", async () => {
  const { send, open, urlTabs } = appOn();
  await open();
  const request = { ...current, channelId: "123456789", stars: 5 };
  assert.ok((await send("ratings.set", request, card)).ok);
  const tube = videoKey({ platform: "youtube", videoId: "tube-sample" });
  urlTabs[21] = tubeUrl("tube-sample");
  const another = { channelId: request.channelId, video: tube, kind: "course" };
  assert.deepEqual(await send("ratings.get", another, senders.cardFor(tube)), { ok: true, value: { stars: null, adjustment: 0.1, channelMatch: false, kindMatch: true } });
  assert.ok((await send("ratings.set", { ...another, stars: 2 }, senders.cardFor(tube))).ok);
  assert.deepEqual(await send("ratings.get", another, senders.cardFor(tube)), { ok: true, value: { stars: 2, adjustment: 0.1, channelMatch: false, kindMatch: true } });
});

test("评分和偏好不进备份。清缓存或删除笔记保留，撤销最后一条和清除全部都移除本机键", async () => {
  const { fake, app, send, open } = appOn();
  await open();
  const set = (stars: number | null) => send("ratings.set", { ...current, stars }, card);
  await set(5);
  const stored = fake.local.data[RATINGS_STORAGE_KEY];
  assert.ok(stored);
  const exported = await exportOver(fake, app);
  assert.ok(exported.ok);
  const backup = JSON.stringify(exported.value);
  assert.ok(!backup.includes(RATINGS_STORAGE_KEY) && !backup.includes("course"));
  for (const scope of ["cache", "notes"]) {
    assert.deepEqual(await send("data.clear", { scope }, options), { ok: true, value: {} });
    assert.deepEqual(fake.local.data[RATINGS_STORAGE_KEY], stored);
  }
  await set(null);
  assert.equal(RATINGS_STORAGE_KEY in fake.local.data, false);
  await set(4);
  assert.ok(fake.local.data[RATINGS_STORAGE_KEY]);
  assert.deepEqual(await send("data.clear", { scope: "all" }, options), { ok: true, value: {} });
  assert.equal(RATINGS_STORAGE_KEY in fake.local.data, false);
});
