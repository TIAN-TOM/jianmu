// 播放页只显示可以证明的字幕来路。UP 主分段来自这一条视频，不把官方总结的提纲或者生成的章节拿来顶替。
import assert from "node:assert/strict";
import { test } from "node:test";
import { videoKey, type VideoKey } from "../../../src/core/video-ref.ts";
import { lineOrigin, creatorSections } from "../../../src/pages/card/reader-evidence.ts";
import { createReader } from "../../../src/pages/card/reader.ts";
import { createPageApi } from "../../../src/pages/shared/api.ts";
import type { ChapterView, TranscriptFailure, TranscriptView } from "../../../src/shared/messages/transcript.ts";
import { deferred, nextTurn } from "../../helpers/deferred.ts";
import { fakeRuntime } from "../../helpers/fake-runtime.ts";
import { SAMPLE_ID, SAMPLE_KEY as first, SAMPLE_VIDEO_KEY as other } from "../../helpers/sample-videos.ts";

const second = videoKey({ platform: "bilibili", videoId: SAMPLE_ID, segment: 2 });
const tube = videoKey({ platform: "youtube", videoId: "sample-source" });
const chapters = [{ title: "开场", start: 0, end: 7 }, { title: "演示", start: 7, end: null }];
function transcript(video = first, options: Partial<TranscriptView> = {}): TranscriptView {
  return {
    video, info: { title: "例子", author: "作者", description: "", durationSec: 18 },
    transcript: {
      ref: { video, fingerprint: "f", kind: "human", lang: "zh" }, trackId: "panel:English", label: "English",
      segments: [{ id: "s1", start: 2, text: "例句", texts: ["例句"] }],
      cues: [{ start: 2, duration: 1, text: "例句" }],
    },
    tracks: [], chapters, fromCache: false, ...options,
  };
}
const failed = (video: VideoKey, partial: Partial<TranscriptFailure> = {}): TranscriptFailure => ({
  ok: false, code: "NO_CAPTIONS", chapterVideo: video, chapters, info: transcript().info, ...partial,
});

test("轨道名相同也不推测来源，实际通道、本机恢复与文件导入互相独立", () => {
  assert.equal(lineOrigin(first, transcript(first, { readVia: "track" })), "track");
  assert.equal(lineOrigin(tube, transcript(tube, { readVia: "panel" })), "panel");
  assert.equal(lineOrigin(tube, transcript(tube, { readVia: "player" })), "player");
  assert.equal(lineOrigin(tube, transcript(tube)), null);
  assert.equal(lineOrigin(tube, transcript(tube, { fromCache: true, readVia: "player" })), "local");
  assert.equal(lineOrigin(tube, transcript(tube, { fromCache: true })), "local");
  assert.equal(lineOrigin(first, transcript(first, { readVia: "panel" })), null);
  assert.equal(lineOrigin(tube, transcript(tube, { readVia: "track" })), null);
  assert.equal(lineOrigin(first, transcript(second, { readVia: "track" })), null);
  assert.equal(lineOrigin(first, transcript(first, { transcript: transcript(other).transcript })), null);
  assert.equal(lineOrigin(first, transcript(first, { subtitleMismatch: true, readVia: "track" })), null);
  assert.equal(lineOrigin(first, transcript(first, { refreshMismatched: true, fromCache: true })), "local");
  const body = transcript().transcript;
  const imported = { ...body, ref: { ...body.ref, kind: "imported" as const }, fileName: "练习.vtt" };
  const official = { ...body, ref: { ...body.ref, kind: "official-ai" as const } };
  for (const fromCache of [true, false]) {
    assert.equal(lineOrigin(first, transcript(first, { transcript: imported, fromCache })), "imported");
    assert.equal(lineOrigin(first, transcript(first, { transcript: official, fromCache })), fromCache ? "local" : "official");
  }
});

test("字幕失败仍能展示当前分 P 已有的有效分段。换片、授权失败、时间轴异常不给跳转", () => {
  assert.deepEqual(creatorSections(first, transcript()), chapters);
  assert.deepEqual(creatorSections(first, transcript(first, { fromCache: true })), chapters);
  assert.deepEqual(creatorSections(second, failed(second)), chapters);
  assert.deepEqual(creatorSections(first, failed(second)), []);
  assert.deepEqual(creatorSections(first, transcript(second)), []);
  assert.deepEqual(creatorSections(first, transcript(first, { transcript: transcript(other).transcript })), []);
  assert.deepEqual(creatorSections(tube, transcript(tube)), []);
  assert.deepEqual(creatorSections(tube, failed(tube)), []);
  assert.deepEqual(creatorSections(first, null), []);
  assert.deepEqual(creatorSections(first, { ok: false, code: "NO_CAPTIONS", info: transcript().info, chapters }), []);
  assert.deepEqual(creatorSections(first, failed(first, { code: "NETWORK", rejected: true })), []);
  for (const code of ["VIDEO_CHANGED", "SUBTITLE_MISMATCH", "UNPLAYABLE", "NEED_LOGIN", "RATE_LIMITED", "NOT_ENABLED", "MALFORMED"] as const) {
    assert.deepEqual(creatorSections(first, failed(first, { code })), [], code);
  }
  assert.deepEqual(creatorSections(first, transcript(first, { subtitleMismatch: true })), []);
  assert.deepEqual(creatorSections(first, transcript(first, { refreshMismatched: true })), []);
  const wrongTime = { ...transcript().transcript, cues: [{ start: 501, duration: 3, text: "不属本片" }] };
  assert.deepEqual(creatorSections(first, transcript(first, { transcript: wrongTime })), []);
});

test("分段所属分 P、时长、标题和时间点须足以核对，不能只丢掉明显有问题的一行再让用户跳转", () => {
  const info = transcript().info;
  for (const durationSec of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(creatorSections(first, failed(first, { info: { ...info, durationSec } })), []);
  }
  const part = { index: 1, durationSec: 18, title: "第一段" };
  assert.deepEqual(creatorSections(first, failed(first, { info: { ...info, segments: [part] } })), chapters);
  assert.deepEqual(creatorSections(second, failed(second, { info: { ...info, segments: [part] } })), []);
  assert.deepEqual(creatorSections(first, failed(first, { info: { ...info, segments: [part, part] } })), []);
  assert.deepEqual(creatorSections(first, failed(first, { info: { ...info, segments: [{ ...part, durationSec: 70 }] } })), []);
  assert.deepEqual(creatorSections(first, failed(first, { info: { ...info, segments: [{ ...part, durationSec: -1 }] } })), []);
  for (const patch of [{ start: 0 }, { start: -1 }, { start: 18 }, { start: Number.NaN }, { end: 6 }, { end: 25 }, { title: "   " }]) {
    const broken: ChapterView[] = [chapters[0]!, { ...chapters[1]!, ...patch }];
    assert.deepEqual(creatorSections(first, failed(first, { chapters: broken })), []);
    assert.deepEqual(creatorSections(first, transcript(first, { chapters: broken })), []);
  }
  assert.deepEqual(creatorSections(first, failed(first, { chapters: [...chapters].reverse() })), []);
});

test("无字幕退路跟随现有回复。切换标签、迟到的回复与清空不额外读取站点或模型", async () => {
  const runtime = fakeRuntime(), gate = deferred();
  const api = createPageApi({ runtime: runtime.runtime });
  let updates = 0;
  const reader = createReader({ api, video: first, position: async () => null, onTranscript: () => { updates++; } }, () => "zh");
  const stop = reader.listen();
  runtime.reply("card.transcript", async (request, attempt) => {
    if ((request as { mode: string }).mode === "local") return { ok: false, code: "NOT_CACHED" };
    if (attempt >= 3) await gate.promise;
    return failed(first);
  });
  reader.show("transcript");
  await nextTurn();
  assert.deepEqual(reader.creator.value, []);
  await reader.read();
  assert.deepEqual(reader.creator.value, chapters);
  assert.equal(updates, 0);
  reader.show("overview");
  reader.show("transcript");
  await nextTurn();
  assert.deepEqual(reader.creator.value, chapters);
  const pending = reader.read();
  assert.deepEqual(reader.creator.value, []);
  runtime.broadcast({ type: "data.cleared", scope: "cache" });
  gate.resolve();
  await pending;
  await nextTurn();
  assert.deepEqual(reader.creator.value, []);
  assert.equal(runtime.sent.every(item => item.type === "card.transcript"), true);
  assert.equal(runtime.sent.filter(item => (item.req as { mode: string }).mode === "read").length, 2);
  stop();
});

test("新一轮选择字幕失败只影响这一次，仍可看当前有效分段。新证据矛盾或平台拒绝时收回跳转", async () => {
  const runtime = fakeRuntime();
  const api = createPageApi({ runtime: runtime.runtime });
  const reader = createReader({ api, video: first, position: async () => null, onTranscript: () => {} }, () => "zh");
  const stop = reader.listen();
  const present = transcript();
  runtime.reply("card.transcript", () => ({ ok: true, value: present }));
  await reader.read();
  assert.deepEqual(reader.creator.value, chapters);
  for (const code of ["NETWORK", "TIMEOUT", "SUBTITLE_TRACK_MISSING"] as const) {
    runtime.reply("card.transcript", () => ({ ok: false, code }));
    await reader.read("en");
    assert.deepEqual(reader.creator.value, chapters);
    assert.equal(reader.transcript.value?.transcript.ref.video, first);
  }
  for (const response of [
    failed(other),
    failed(first, { code: "NETWORK", rejected: true }),
    failed(first, { code: "NEED_LOGIN" }),
    failed(first, { code: "SUBTITLE_MISMATCH" }),
    failed(first, { info: { ...present.info, durationSec: 50 } }),
    failed(first, { info: { ...present.info, author: "不同作者" } }),
    failed(first, { chapters: [{ title: "另一个版本", start: 2, end: 10 }] }),
  ]) {
    runtime.reply("card.transcript", () => response);
    await reader.read("en");
    assert.deepEqual(reader.creator.value, []);
    if (response.chapterVideo === other) assert.equal(reader.readError.value?.code, "VIDEO_CHANGED");
  }
  stop();
});

test("分段结束时间可以有一秒取整差，跳转起点不能越过片尾", () => {
  const rounded = [chapters[0]!, { ...chapters[1]!, end: 19 }];
  assert.deepEqual(creatorSections(first, failed(first, { chapters: rounded })), rounded);
  assert.deepEqual(creatorSections(first, failed(first, { chapters: [{ title: "片尾", start: 18, end: 19 }] })), []);
  assert.deepEqual(creatorSections(first, failed(first, { chapters: [{ title: "片尾", start: 17, end: 19.1 }] })), []);
});

test("无字幕时后台检查本机记录，已有分段不会先消失。换了字幕文件才作废原分段", async () => {
  const runtime = fakeRuntime(), gate = deferred();
  const api = createPageApi({ runtime: runtime.runtime });
  const reader = createReader({ api, video: first, position: async () => null, onTranscript: () => {} }, () => "zh");
  const stop = reader.listen();
  runtime.reply("card.transcript", async (request) => {
    if ((request as { mode: string }).mode === "read") return failed(first);
    await gate.promise;
    return { ok: false, code: "NOT_CACHED" };
  });
  await reader.read();
  const shown = reader.readError.value;
  reader.show("transcript");
  assert.deepEqual(reader.creator.value, chapters);
  assert.equal(reader.readError.value, shown);
  gate.resolve();
  await nextTurn();
  assert.equal(reader.readError.value, shown);
  runtime.broadcast({ type: "transcript.changed", video: first });
  assert.deepEqual(reader.creator.value, []);
  await nextTurn();
  assert.equal(reader.readError.value, null);
  stop();
});

test("查本机时已有新字幕，原先的无字幕说明和旧分段一起撤下", async () => {
  const runtime = fakeRuntime();
  const api = createPageApi({ runtime: runtime.runtime });
  const reader = createReader({ api, video: first, position: async () => null, onTranscript: () => {} }, () => "zh");
  const stop = reader.listen();
  const cached = transcript(first, { fromCache: true, chapters: [] });
  runtime.reply("card.transcript", (_req, n) => n === 1 ? failed(first) : { ok: true, value: cached });
  await reader.read();
  assert.equal(reader.readError.value?.code, "NO_CAPTIONS");
  reader.show("transcript");
  await nextTurn();
  assert.equal(reader.readError.value, null);
  assert.equal(reader.origin.value, "local");
  assert.deepEqual(reader.creator.value, []);
  assert.deepEqual(reader.transcript.value, cached);
  stop();
});
