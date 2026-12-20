// 取字幕和查原视频还在不在的路由：确认前不读、不发平台请求；只收认得的请求形状；卡片只能用轻量读取，
// 只带视频和读取方式；标签页标题只在过了启用闸门、视频信息读不到时才读。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../../../../src/background/app.ts";
import type { MessageSender } from "../../../../src/background/senders.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import { SETTINGS_STORAGE_KEY, TRANSCRIPT_MODES_KEY } from "../../../../src/shared/names.ts";
import { CONFIRMED, createFakeChrome, senders, STALE_CONFIRMATION, TUBE_ORIGIN, watchUrl, type FakeChromeOptions } from "../../../helpers/chrome.ts";
import { failed, fakeSiteService, type SiteScript } from "../../../helpers/fake-site-service.ts";
import { SAMPLE_ID, SAMPLE_KEY as VIDEO } from "../../../helpers/sample-videos.ts";

const TAB = 41;

function appOn(script: Partial<SiteScript> = {}, options: FakeChromeOptions = {}) {
  const site = fakeSiteService(script);
  const fake = createFakeChrome({ local: { [SETTINGS_STORAGE_KEY]: CONFIRMED }, site: site.service, ...options });
  const app = createApp(fake.deps({ warn() {}, error() {} }));
  const send = (type: string, req: unknown, sender: MessageSender = senders.panel()) => app.dispatch({ type, req }, sender);
  return { site, fake, send };
}

for (const [state, local] of [
  ["从没确认", {}],
  ["确认过期", { [SETTINGS_STORAGE_KEY]: STALE_CONFIRMATION }],
] as const) {
  test(`${state}：取字幕和查原视频都回还没启用，不建读取环境、不发平台请求、不读标签页`, async () => {
    const { site, fake, send } = appOn({}, { local: structuredClone(local), tabTitles: { [TAB]: "标题" } });
    assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "full", tabId: TAB }), { ok: false, code: "NOT_ENABLED" });
    assert.deepEqual(await send("video.checkAvailable", { video: VIDEO }), { ok: false, code: "NOT_ENABLED" });
    assert.equal(site.calls.length, 0);
    assert.equal(fake.calls.siteCtxs.length, 0);
    assert.deepEqual(fake.calls.tabGets, []);
  });
}

test("确认以后侧边栏取得到字幕，读到的写进本机缓存，再取就命中缓存", async () => {
  const { site, send } = appOn();
  const first = (await send("transcript.get", { video: VIDEO, mode: "full" })) as { ok: true; value: { fromCache: boolean; transcript: { cues: unknown[] } } };
  assert.equal(first.ok, true);
  assert.equal(first.value.fromCache, false);
  assert.equal(first.value.transcript.cues.length, 2);

  const again = (await send("transcript.get", { video: VIDEO, mode: "cache-only" })) as { ok: true; value: { fromCache: boolean } };
  assert.equal(again.value.fromCache, true);
  assert.equal(site.count("readVideoInfo"), 1);
});

test("取字幕只收认得的请求形状：视频、读取方式、语言、刷新和标签页，别的都拒", async () => {
  const { site, send } = appOn();
  for (const req of [
    {},
    { video: VIDEO },
    { video: "bilibili:不是视频:p1", mode: "full" },
    { video: VIDEO, mode: "light", lang: "zh-CN" },
    { video: VIDEO, mode: "light", fresh: true },
    { video: VIDEO, mode: "light", tabId: TAB },
    { video: VIDEO, mode: "full", lang: "zh CN" },
    { video: VIDEO, mode: "full", lang: "x".repeat(33) },
    { video: VIDEO, mode: "full", fresh: "yes" },
    { video: VIDEO, mode: "full", tabId: -1 },
    { video: VIDEO, mode: "full", tabId: 1.5 },
    { video: VIDEO, mode: "full", url: "https://watch.example/x" },
    [VIDEO],
  ]) {
    assert.deepEqual(await send("transcript.get", req), { ok: false, code: "INVALID_REQUEST" }, JSON.stringify(req));
  }
  assert.equal(site.calls.length, 0);
  const ok = (await send("transcript.get", { video: VIDEO, mode: "full", lang: "zh-CN", fresh: true, tabId: TAB })) as { ok: boolean };
  assert.equal(ok.ok, true);
});

test("卡片只能用轻量读取：问视频信息和官方总结、列一次字幕轨，回复里没有字幕；完整读取、只读缓存和多带字段的都拒", async () => {
  const { site, send } = appOn();
  for (const req of [
    { video: VIDEO, mode: "full" },
    { video: VIDEO, mode: "cache-only" },
    { video: VIDEO, mode: "light", tabId: TAB },
  ]) {
    assert.deepEqual(await send("transcript.get", req, senders.card()), { ok: false, code: "INVALID_REQUEST" }, JSON.stringify(req));
  }
  assert.equal(site.calls.length, 0);

  const reply = (await send("transcript.get", { video: VIDEO, mode: "light" }, senders.cardFor(VIDEO))) as { ok: true; value: Record<string, unknown> };
  assert.equal(reply.ok, true);
  assert.equal(reply.value["mode"], "light");
  assert.equal(reply.value["hasTranscript"], false);
  for (const field of ["transcript", "tracks", "chapters"]) assert.equal(field in reply.value, false, field);
  assert.deepEqual(site.calls.map((call) => call.method).sort(), ["listCaptionTracks", "readOfficialSummary", "readVideoInfo"]);
});

test("YouTube 卡片的轻量读取本机没有字幕时只问卡片自己所在的标签页；侧边栏和扩展页面的轻量读取不问页面", async () => {
  const fakeSite = fakeSiteService({ noCaptions: () => true });
  const tube = { ...fakeSite.service, rules: { ...fakeSite.service.rules, platform: "youtube" as const, captions: "page" as const } };
  const fake = createFakeChrome({ local: { [SETTINGS_STORAGE_KEY]: CONFIRMED }, site: tube, grantedOrigins: [`${TUBE_ORIGIN}/*`] });
  const app = createApp(fake.deps({ warn() {}, error() {} }));
  const video = videoKey({ platform: "youtube", videoId: "tube-sample" });
  const light = async (sender: MessageSender) =>
    ((await app.dispatch({ type: "transcript.get", req: { video, mode: "light" } }, sender)) as { ok: true; value: { transcriptError?: string } }).value.transcriptError;

  assert.equal(await light(senders.cardFor(video, TAB)), "NO_CAPTIONS");
  assert.deepEqual(fakeSite.calls.map((call) => call.method), ["knownNoCaptions"]);
  assert.deepEqual(fake.calls.siteCtxTabs, [TAB]);

  for (const sender of [senders.panel(), senders.triage(TAB + 1)]) assert.equal(await light(sender), "NOT_CACHED");
  assert.equal(fakeSite.calls.length, 1, "别处的轻量读取不问页面");
});

test("卡片开关关着时卡片的轻量读取也不收，不发平台请求", async () => {
  const { site, send } = appOn({}, { local: { [SETTINGS_STORAGE_KEY]: { ...CONFIRMED, inPageCard: false } } });
  assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "light" }, senders.card()), { ok: false, code: "CARD_DISABLED" });
  assert.equal(site.calls.length, 0);
});

test("内容脚本和认不出的扩展页面取不了字幕，卡片和内容脚本查不了原视频", async () => {
  const { site, send } = appOn();
  for (const sender of [senders.content(), senders.otherPage()]) {
    assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "full" }, sender), { ok: false, code: "FORBIDDEN" });
  }
  for (const sender of [senders.card(), senders.content()]) {
    assert.deepEqual(await send("video.checkAvailable", { video: VIDEO }, sender), { ok: false, code: "FORBIDDEN" });
  }
  assert.equal(site.calls.length, 0);
});

test("没登录时取字幕只提示登录：带回标签页的标题，只问一次视频信息", async () => {
  const { site, fake, send } = appOn({ videoInfo: () => failed("NEED_LOGIN") }, { urlTabs: { [TAB]: watchUrl(SAMPLE_ID) }, tabTitles: { [TAB]: "视频页的标题" } });
  assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "full", tabId: TAB }), { ok: false, code: "NEED_LOGIN", tabTitle: "视频页的标题" });
  assert.deepEqual(site.calls.map((call) => call.method), ["readVideoInfo"]);
  assert.deepEqual(fake.calls.tabGets.map((call) => call.value), [TAB]);
  assert.ok(fake.calls.tabGets.every((call) => call.whileConfirmed));
});

test("网络暂时不可用时也能显示当前视频的标签页标题，但不借用另一个视频的标题，不继续取字幕", async () => {
  for (const code of ["NETWORK", "TIMEOUT", "NEED_LOGIN"] as const) {
    for (const current of [true, false]) {
      const url = current ? watchUrl(SAMPLE_ID) : watchUrl();
      const { site, send } = appOn({ videoInfo: () => failed(code) }, { urlTabs: { [TAB]: url }, tabTitles: { [TAB]: "视频页标题" } });
      const result = await send("transcript.get", { video: VIDEO, mode: "full", tabId: TAB });
      assert.deepEqual(result, { ok: false, code, ...(current ? { tabTitle: "视频页标题" } : {}) });
      assert.deepEqual(site.calls.map((call) => call.method), ["readVideoInfo"]);
    }
  }
});

test("查原视频：没登录、被限流都当作还在，只有平台说找不到才算不在", async () => {
  for (const [script, available] of [
    [{ videoInfo: () => failed("NEED_LOGIN") }, true],
    [{ videoInfo: () => failed("RATE_LIMITED") }, true],
    [{ videoInfo: () => failed("NOT_FOUND") }, false],
    [{}, true],
  ] as const) {
    const { send } = appOn(script);
    for (const sender of [senders.panel(), senders.options(), senders.triage()]) {
      assert.deepEqual(await send("video.checkAvailable", { video: VIDEO }, sender), { ok: true, value: { available } });
    }
  }
  const { send } = appOn();
  assert.deepEqual(await send("video.checkAvailable", { video: VIDEO, extra: 1 }), { ok: false, code: "INVALID_REQUEST" });
});

test("字幕显示方式只给已启用的侧边栏，多个视频分别记住，最近改选的 50 个保留", async () => {
  const { send, fake } = appOn();
  const mode = (video: string) => send("transcript.displayMode", { video });
  assert.deepEqual(await mode(VIDEO), { ok: true, value: { mode: "original" } });
  for (const req of [{ video: "bad" }, { video: VIDEO, mode: "other" }, { video: VIDEO, text: "多余" }]) {
    assert.deepEqual(await send("transcript.displayMode", req), { ok: false, code: "INVALID_REQUEST" });
  }
  assert.deepEqual(await send("transcript.displayMode", { video: VIDEO }, senders.card()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await appOn({}, { local: {} }).send("transcript.displayMode", { video: VIDEO, mode: "bilingual" }), { ok: false, code: "NOT_ENABLED" });
  const videos = Array.from({ length: 51 }, (_, index) => videoKey({ platform: "youtube", videoId: `sample-${index}` }));
  await Promise.all(videos.slice(0, 50).map((video) => send("transcript.displayMode", { video, mode: "translated" })));
  await send("transcript.displayMode", { video: videos[0], mode: "bilingual" });
  await send("transcript.displayMode", { video: videos[50], mode: "translated" });
  assert.deepEqual(await mode(videos[0]!), { ok: true, value: { mode: "bilingual" } });
  assert.deepEqual(await mode(videos[1]!), { ok: true, value: { mode: "original" } }, "最早的那条挤出去了");
  assert.deepEqual(await mode(videos[2]!), { ok: true, value: { mode: "translated" } });
  assert.equal((fake.session.data[TRANSCRIPT_MODES_KEY] as unknown[]).length, 50);
  assert.equal(fake.local.data[TRANSCRIPT_MODES_KEY], undefined);
  assert.deepEqual(await send("transcript.displayMode", { video: videos[0], mode: "original" }), { ok: true, value: { mode: "original" } });
  assert.deepEqual(await mode(videos[0]!), { ok: true, value: { mode: "original" } });
});

test("清除全部数据期间还在核对启用的字幕显示选择不能写回", async () => {
  const { send, fake } = appOn();
  const saving = send("transcript.displayMode", { video: VIDEO, mode: "bilingual" });
  assert.deepEqual(await send("data.clear", { scope: "all" }, senders.options()), { ok: true, value: {} });
  assert.deepEqual(await saving, { ok: false, code: "LOCAL_DATA_CLEARED" });
  assert.equal(fake.session.data[TRANSCRIPT_MODES_KEY], undefined);
});

test("卡片打开字幕只读本机，点击后才读完整字幕，不能点名标签页或调另一个视频", async () => {
  const { site, send } = appOn();
  const card = senders.cardFor(VIDEO);
  const local = { video: VIDEO, mode: "local" };
  const read = { video: VIDEO, mode: "read" };
  assert.deepEqual(await send("card.transcript", local, card), { ok: false, code: "NOT_CACHED" });
  assert.deepEqual(await send("card.transcript", read, senders.panel()), { ok: false, code: "FORBIDDEN" });
  assert.deepEqual(await send("card.transcript", read, senders.card()), { ok: false, code: "VIDEO_CHANGED" });
  for (const req of [{ ...local, lang: "en" }, { ...read, lang: " bad" }, { ...read, tabId: 99 }, { ...read, mode: "full" }]) {
    assert.deepEqual(await send("card.transcript", req, card), { ok: false, code: "INVALID_REQUEST" });
  }
  assert.equal(site.calls.length, 0);
  const reply = await send("card.transcript", read, card) as { ok: true; value: { video: string; transcript: { cues: readonly unknown[] } } };
  assert.equal(reply.ok, true);
  assert.equal(reply.value.video, VIDEO);
  assert.ok(reply.value.transcript.cues.length);
  const count = site.calls.length;
  assert.ok(count > 0);
  assert.ok((await send("card.transcript", local, card) as { ok: boolean }).ok);
  assert.equal(site.calls.length, count);
});
