// 速览补空白只借用已读同版的视频资料。没有唯一分 P、作者或片长的证据就保持原样。
import assert from "node:assert/strict";
import { test } from "node:test";
import { displayFromCache } from "../../../../src/background/services/batch/watch-later-metadata.ts";
import type { TriageItem } from "../../../../src/core/triage/state.ts";
import { videoKey } from "../../../../src/core/video-ref.ts";
import type { TranscriptView } from "../../../../src/shared/messages/transcript.ts";

const video = videoKey({ platform: "bilibili", videoId: "BV1Sample001", segment: 1 });
const other = videoKey({ platform: "bilibili", videoId: "BV1Sample001", segment: 2 });
const channel = { platform: "bilibili", channelId: "9001" } as const;
const item: TriageItem = { videoKey: video, available: true, paidChecked: true, channel, mediaVersion: "7003", duration: 600, pageCount: 1 };
const view: TranscriptView = {
  video, fromCache: true, tracks: [], chapters: [],
  transcript: { ref: { video, fingerprint: "a", kind: "human", lang: "zh" }, label: "中文", trackId: "zh", cues: [], segments: [] },
  info: { title: " 一节课 ", author: " 老师 ", description: "不能补的简介", durationSec: 600, channel, segments: [{ index: 1, title: "课程", durationSec: 600 }] },
};
const labels = (fields: Partial<TriageItem>, source = view) => displayFromCache({ ...item, ...fields }, 42, source);

test("只补空白标题、作者。昵称或标题变化不作为身份冲突，非空资料仍以列表为准", () => {
  const identity = { listAt: 42, mediaVersion: "7003", channelId: "9001" };
  assert.deepEqual(labels({}), { ...identity, title: "一节课", ownerName: "老师" });
  assert.deepEqual(labels({ title: "新版", ownerName: " " }), { ...identity, ownerName: "老师" });
  assert.deepEqual(labels({ ownerName: "新昵称" }), { ...identity, title: "一节课" });
  assert.equal(labels({ title: "已知", ownerName: "新昵称" }), null);
  assert.equal(labels({}, { ...view, info: { ...view.info, title: "", author: " " } }), null);
});

test("只在可用、已核实免费、同一 BV 唯一一 P、CID 可靠且 MID 和片长匹配时借用", () => {
  for (const fields of [
    { available: false }, { paidChecked: false }, { pageCount: 2 }, { pageCount: 0 }, { duration: 599 }, { mediaVersion: "0" },
    { mediaVersion: "unknown" }, { videoKey: other }, { channel: { ...channel, channelId: "6789" } },
    { channel: { platform: "youtube", channelId: channel.channelId } },
  ] as const) assert.equal(labels(fields), null, JSON.stringify(fields));
  const { channel: _channel, ...without } = item;
  assert.equal(displayFromCache(without, 42, view), null);
  const { channel: _source, ...info } = view.info;
  assert.equal(labels({}, { ...view, info }), null);
  const { mediaVersion: _cid, ...missing } = item;
  assert.equal(displayFromCache(missing, 42, view), null);
  assert.equal(labels({ videoKey: other }, { ...view, video: other, transcript: { ...view.transcript, ref: { ...view.transcript.ref, video: other } } }), null);
});

test("导入文件、异常时间轴、错片、旧内存记录和多 P 资料都不能用来填速览", () => {
  for (const patch of [
    { fromCache: false }, { subtitleMismatch: true }, { refreshMismatched: true }, { video: other },
    { transcript: { ...view.transcript, ref: { ...view.transcript.ref, video: other } } },
    { transcript: { ...view.transcript, ref: { ...view.transcript.ref, kind: "imported" } } },
    { info: { ...view.info, segments: [] } },
    { info: { ...view.info, segments: [{ index: 2, title: "", durationSec: 600 }] } },
    { info: { ...view.info, segments: [{ index: 1, title: "", durationSec: 590 }] } },
    { info: { ...view.info, segments: [view.info.segments![0]!, { index: 2, title: "", durationSec: 600 }] } },
  ] as const) assert.equal(labels({}, { ...view, ...patch }), null);
});
