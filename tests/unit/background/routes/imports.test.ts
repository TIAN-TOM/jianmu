// 导入和移除字幕文件的路由：只收侧边栏或本视频卡片；确认前不收、什么都不存；只收认得的请求形状；导入以后取字幕拿到的是导入的那份，
// 导入和读取导入的字幕都不向平台发请求；导入、移除做成了告诉各页面这个视频的字幕换了；移除以后读到平台字幕时再说一次。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../../../../src/background/app.ts";
import type { MessageSender } from "../../../../src/background/senders.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import type { TranscriptView } from "../../../../src/shared/messages/transcript.ts";
import { SETTINGS_STORAGE_KEY } from "../../../../src/shared/names.ts";
import { CONFIRMED, createFakeChrome, senders, STALE_CONFIRMATION, TUBE_ORIGIN, tubeUrl, type FakeChromeOptions } from "../../../helpers/chrome.ts";
import { deferred } from "../../../helpers/deferred.ts";
import { failed, fakeSiteService, type SiteScript } from "../../../helpers/fake-site-service.ts";
import { SAMPLE_KEY as VIDEO } from "../../../helpers/sample-videos.ts";

const SRT = "1\n00:00:01,000 --> 00:00:04,000\n导入的第一句\n";
const ADD = { video: VIDEO, fileName: "课程.srt", text: SRT };

function appOn(script: Partial<SiteScript> = {}, options: FakeChromeOptions = {}, platform: "bilibili" | "youtube" = "bilibili") {
  const fakeSite = fakeSiteService(script);
  const site = platform === "bilibili" ? fakeSite : { ...fakeSite, service: { ...fakeSite.service, rules: { ...fakeSite.service.rules, platform, captions: "page" as const } } };
  const fake = createFakeChrome({ local: { [SETTINGS_STORAGE_KEY]: CONFIRMED }, site: site.service, ...options });
  const app = createApp(fake.deps({ warn() {}, error() {} }));
  const send = (type: string, req: unknown, sender: MessageSender = senders.panel()) => app.dispatch({ type, req }, sender);
  return { site, fake, send };
}

for (const [state, local] of [
  ["从没确认", {}],
  ["确认过期", { [SETTINGS_STORAGE_KEY]: STALE_CONFIRMATION }],
] as const) {
  test(`${state}：导入和移除都回还没启用，什么都不存`, async () => {
    const { site, send } = appOn({ videoInfo: () => failed("NEED_LOGIN") }, { local: structuredClone(local) });
    assert.deepEqual(await send("imports.add", ADD), { ok: false, code: "NOT_ENABLED" });
    assert.deepEqual(await send("imports.remove", { video: VIDEO }), { ok: false, code: "NOT_ENABLED" });
    assert.equal(site.calls.length, 0);

    assert.equal(((await send("activation.confirm", {})) as { ok: boolean }).ok, true);
    assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "full" }), { ok: false, code: "NEED_LOGIN" }, "确认以后读取用不到确认前送来的文件");
  });
}

test("没登录时侧边栏导入字幕，取字幕拿到导入的那份，不向平台发请求；移除以后才去平台读", async () => {
  const { site, send } = appOn({ videoInfo: () => failed("NEED_LOGIN") });
  assert.deepEqual(await send("imports.add", ADD), { ok: true, value: { fileName: "课程.srt", entries: 1 } });
  const read = (await send("transcript.get", { video: VIDEO, mode: "full", fresh: true })) as { ok: true; value: { transcript: { ref: { kind: string }; fileName: string } } };
  assert.equal(read.value.transcript.ref.kind, "imported");
  assert.equal(read.value.transcript.fileName, "课程.srt");
  assert.equal(site.calls.length, 0);

  assert.deepEqual(await send("imports.remove", { video: VIDEO }), { ok: true, value: {} });
  assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "full" }), { ok: false, code: "NEED_LOGIN" });
  assert.deepEqual(
    site.calls.map((call) => call.method),
    ["readVideoInfo"],
    "移除以后才去平台读，没登录只问一次",
  );
});

test("导入和移除只收认得的请求形状", async () => {
  const { send } = appOn();
  for (const req of [
    {},
    { video: VIDEO, fileName: "课程.srt" },
    { video: VIDEO, text: SRT },
    { ...ADD, video: "bilibili:不是视频:p1" },
    { ...ADD, fileName: "" },
    { ...ADD, fileName: "x".repeat(1001) },
    { ...ADD, text: 3 },
    { ...ADD, tabId: 1 },
    [ADD],
  ]) {
    assert.deepEqual(await send("imports.add", req), { ok: false, code: "INVALID_REQUEST" }, JSON.stringify(req).slice(0, 80));
  }
  for (const req of [{}, { video: VIDEO, extra: 1 }, { video: 3 }]) {
    assert.deepEqual(await send("imports.remove", req), { ok: false, code: "INVALID_REQUEST" }, JSON.stringify(req));
  }
  assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "cache-only" }), { ok: false, code: "NOT_CACHED" });
});

test("设置页、粗筛页和内容脚本不能导入或移除字幕", async () => {
  const { site, send } = appOn();
  for (const sender of [senders.options(), senders.triage(), senders.otherPage(), senders.content(), senders.content(tubeUrl())]) {
    assert.deepEqual(await send("imports.add", ADD, sender), { ok: false, code: "FORBIDDEN" });
    assert.deepEqual(await send("imports.remove", { video: VIDEO }, sender), { ok: false, code: "FORBIDDEN" });
  }
  assert.deepEqual(await send("transcript.get", { video: VIDEO, mode: "cache-only" }), { ok: false, code: "NOT_CACHED" });
  assert.equal(site.calls.length, 0);
});

test("导入和移除做成了才告诉各页面这个视频的字幕换了，没做成的不说", async () => {
  const { fake, send } = appOn({ videoInfo: () => failed("NEED_LOGIN") });
  const changed = () => fake.calls.broadcasts.filter((message) => (message as { type?: string }).type === "transcript.changed");
  assert.equal(((await send("imports.add", { ...ADD, text: "不是字幕" })) as { ok: boolean }).ok, false);
  assert.deepEqual(changed(), [], "解析不出来的文件没换字幕");
  assert.equal(((await send("imports.add", ADD)) as { ok: boolean }).ok, true);
  assert.deepEqual(changed(), [{ type: "transcript.changed", video: VIDEO }]);
  assert.equal(((await send("imports.remove", { video: VIDEO })) as { ok: boolean }).ok, true);
  assert.equal(changed().length, 2);
});

// 卡片收到「字幕换了」就做一次轻量读取，拿现在这份字幕的指纹和概览依据的比；之后不会自己再读。
for (const platform of ["bilibili", "youtube"] as const) {
  test(`${platform}：移除导入的字幕以后，平台字幕读到、写进本机时再告诉各页面一次，卡片这时重读才比得出旧字幕`, async () => {
    const video = platform === "bilibili" ? VIDEO : videoKey({ platform, videoId: "tube-sample" });
    const { fake, send } = appOn({}, { grantedOrigins: [`${TUBE_ORIGIN}/*`] }, platform);
    const changed = () => fake.calls.broadcasts.filter((message) => (message as { type?: string }).type === "transcript.changed").length;
    const fingerprint = async (): Promise<string | undefined> =>
      ((await send("transcript.get", { video, mode: "light" }, senders.cardFor(video))) as { ok: true; value: { transcriptFingerprint?: string } }).value.transcriptFingerprint;

    const platformRead = (await send("transcript.get", { video, mode: "full" })) as { ok: true; value: { transcript: { ref: { fingerprint: string } } } };
    const original = platformRead.value.transcript.ref.fingerprint;
    assert.equal(((await send("imports.add", { ...ADD, video })) as { ok: boolean }).ok, true);
    const imported = await fingerprint();
    assert.ok(imported && imported !== original, "导入以后卡片拿到的是导入那份的指纹");

    assert.equal(((await send("imports.remove", { video })) as { ok: boolean }).ok, true);
    const afterRemove = changed();
    // 移除的通知到的时候，侧边栏还没去读平台字幕：卡片这时重读，拿不到现在这份的指纹。
    assert.equal(await fingerprint(), undefined);

    // 侧边栏接着读平台字幕，写进本机。
    assert.equal(((await send("transcript.get", { video, mode: "full" })) as { ok: boolean }).ok, true);
    assert.equal(changed(), afterRemove + 1, "读到的平台字幕写进本机时再说一次");
    assert.equal(await fingerprint(), original, "卡片这时重读，拿到平台字幕的指纹");

    // 之后再读都是本机已有的，不再说。
    await send("transcript.get", { video, mode: "full" });
    assert.equal(changed(), afterRemove + 1, "只说一次，卡片不反复重读");
  });
}

test("卡片只能导入和移除本视频的字幕，读取导入文件无需平台请求", async () => {
  const { site, send, fake } = appOn();
  const card = senders.cardFor(VIDEO);
  const req = { video: VIDEO };
  const add = { ...ADD, expect: null };
  assert.deepEqual(await send("imports.add", add, senders.card()), { ok: false, code: "VIDEO_CHANGED" });
  assert.equal((await send("imports.add", add, card) as {ok: boolean}).ok, true);
  const body = await localFile(send);
  const remove = { ...req, expect: version(body) };
  assert.deepEqual(await send("imports.remove", remove, senders.card()), { ok: false, code: "VIDEO_CHANGED" });
  assert.equal(body.fileName, ADD.fileName);
  assert.deepEqual(await send("imports.remove", remove, card), { ok: true, value: {} });
  assert.deepEqual(await send("card.transcript", { ...req, mode: "local" }, card), { ok: false, code: "NOT_CACHED" });
  assert.equal(site.calls.length, 0);
  assert.deepEqual(fake.calls.broadcasts.filter((m) => (m as { type?: string }).type === "transcript.changed"), [
    { type: "transcript.changed", video: VIDEO, local: true },
    { type: "transcript.changed", video: VIDEO, local: true },
  ]);
});

test("卡片正等待站点授权核对时清空本机，先前的导入和移除都不能影响清空后新存的字幕", async () => {
  for (const action of ["add", "remove"]) {
    const video = videoKey({ platform: "youtube", videoId: "tube-sample" });
    const { fake, send } = appOn({}, { grantedOrigins: [`${TUBE_ORIGIN}/*`] }, "youtube");
    const sender = senders.cardFor(video);
    const permissions = fake.chrome.permissions;
    const contains = permissions.contains;
    const checking = deferred();
    const proceed = deferred();
    permissions.contains = async (query) => {
      permissions.contains = contains;
      checking.resolve();
      await proceed.promise;
      return contains(query);
    };
    const old = action === "add" ? send("imports.add", { ...ADD, video, expect: null }, sender)
      : send("imports.remove", { video, expect: { fileName: ADD.fileName, fingerprint: "a".repeat(16) } }, sender);
    await checking.promise;
    assert.equal((await send("data.clear", { scope: "all" }, senders.options()) as { ok: boolean }).ok, true);
    assert.equal((await send("activation.confirm", {}) as { ok: boolean }).ok, true);
    assert.deepEqual(await send("imports.add", { ...ADD, video, fileName: "新的.srt" }), { ok: true, value: { fileName: "新的.srt", entries: 1 } });
    proceed.resolve();
    assert.deepEqual(await old, { ok: false, code: "LOCAL_DATA_CLEARED" });
    const result = await send("transcript.get", { video, mode: "full" }) as { value: { transcript: { fileName: string } } };
    assert.equal(result.value.transcript.fileName, "新的.srt");
  }
});

async function localFile(send: ReturnType<typeof appOn>["send"]) {
  const stored = await send("card.transcript", { video: VIDEO, mode: "local" }, senders.cardFor(VIDEO)) as { ok: boolean; value: TranscriptView };
  assert.ok(stored.ok, JSON.stringify(stored));
  return stored.value.transcript;
}
const version = ({ fileName, ref, importId }: TranscriptView["transcript"]) => ({ fileName, fingerprint: ref.fingerprint, importId });

test("卡片没有看到文件时只能新增；并发导入只写入第一份，另一个请求不发通知", async () => {
  const { send, fake, site } = appOn();
  const add = (fileName: string) => send("imports.add", { ...ADD, fileName, expect: null }, senders.cardFor(VIDEO));
  const results = await Promise.all([add("甲.srt"), add("乙.srt")]);
  assert.deepEqual(results, [
    { ok: true, value: { fileName: "甲.srt", entries: 1 } }, { ok: false, code: "IMPORT_CHANGED" },
  ]);
  const file = await localFile(send);
  assert.equal(file.fileName, "甲.srt");
  assert.ok(file.importId);
  assert.equal(fake.calls.broadcasts.filter((message) => (message as { type?: string }).type === "transcript.changed").length, 1);
  assert.deepEqual(site.calls, []);
});

test("卡片按版本替换，侧边栏随后重新导入同名同内容的文件时，旧卡片不能再改动它", async () => {
  const { send, site } = appOn();
  const card = senders.cardFor(VIDEO);
  const snapshot = async () => version(await localFile(send));
  const file = { ...ADD, fileName: "新文件.srt" };
  await send("imports.add", ADD);
  const old = await snapshot();
  assert.deepEqual(await send("imports.add", { ...file, expect: old }, card), { ok: true, value: { fileName: file.fileName, entries: 1 } });
  const before = await snapshot();
  assert.equal(before.fileName, file.fileName);
  await send("imports.add", file);
  const current = await snapshot();
  assert.notEqual(current.importId, before.importId);
  for (const expect of [old, before, { ...current, fileName: "错.srt" }, { ...current, fingerprint: "0".repeat(16) }]) {
    assert.deepEqual(await send("imports.remove", { video: VIDEO, expect }, card), { ok: false, code: "IMPORT_CHANGED" });
    assert.deepEqual(await send("imports.add", { ...ADD, expect }, card), { ok: false, code: "IMPORT_CHANGED" });
  }
  assert.deepEqual(await snapshot(), current);
  assert.deepEqual(site.calls, []);
});

test("只有卡片需要附上文件版本，不能省略、伪造结构或给移除请求填空值", async () => {
  const { send } = appOn();
  const card = senders.cardFor(VIDEO);
  const invalid = { ok: false, code: "INVALID_REQUEST" };
  assert.deepEqual(await send("imports.add", ADD, card), invalid);
  assert.deepEqual(await send("imports.remove", { video: VIDEO }, card), invalid);
  assert.deepEqual(await send("imports.add", { ...ADD, expect: null }), invalid);
  assert.deepEqual(await send("imports.remove", { video: VIDEO, expect: null }, card), invalid);
  const valid = { fileName: "字幕.srt", fingerprint: "1".repeat(16) };
  for (const expect of [{}, [], "", 1, false, { ...valid, other: "xx" }, { ...valid, importId: "" },
    { ...valid, importId: null }, { ...valid, fingerprint: "x" }, { ...valid, fileName: "" }]) {
    assert.deepEqual(await send("imports.add", { ...ADD, expect }, card), invalid);
    assert.deepEqual(await send("imports.remove", { video: VIDEO, expect }, card), invalid);
  }
});
