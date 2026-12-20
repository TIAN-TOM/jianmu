// 粗筛页的状态行、确认的几行和导出按界面语言写：不给语言时是中文，选英文时是英文，导出的清单和文件名也跟着。数据都是自造的。
import assert from "node:assert/strict";
import { test } from "node:test";
import { videoKey } from "../../../../src/core/video-ref.ts";
import type { UiLang } from "../../../../src/pages/shared/ui-lang.ts";
import { createTriageState } from "../../../../src/pages/triage/state.ts";
import { officialRecordText } from "../../../../src/pages/triage/status.ts";
import { TRIAGE_HANT } from "../../../../src/pages/triage/text-hant.ts";
import { triageTextOf } from "../../../../src/pages/triage/text.ts";
import type { TriageSnapshot } from "../../../../src/shared/messages/batch.ts";

const KEY = videoKey({ platform: "bilibili", videoId: "BV1Sample001" });
const SNAPSHOT: TriageSnapshot = {
  list: { fetchedAt: 0, count: 1, items: [{ videoKey: KEY, title: "样例标题", ownerName: "样例作者", duration: 60, progress: 0, finished: false, pageCount: 1, available: true }] },
  official: {},
  verdicts: {},
  running: null,
};

function setup(lang: UiLang) {
  const downloads: { filename: string; text: string }[] = [];
  const api = {
    send: async () => ({ ok: true, value: SNAPSHOT }),
    connect: () => ({ post: () => true, close() {}, isOpen: () => true }),
  };
  const state = createTriageState({
    api: api as never,
    videoUrl: () => "",
    videoBase: () => "https://video.example/",
    download: (filename, text) => void downloads.push({ filename, text }),
    now: () => 0,
    lang: () => lang,
  });
  return { state, downloads };
}

test("简体时状态行、确认和导出都是中文", async () => {
  const { state, downloads } = setup("zh");
  await state.load();
  assert.match(state.listStatus.value?.text ?? "", /^共 1 个视频，读取于 .+。重新读取可查看最新列表。$/);
  assert.equal(state.officialStatus.value?.text, "0 个有官方总结，1 个尚未查询。");
  state.askOfficial();
  assert.equal(state.pending.value?.lines[0], "会逐个请求 1 个视频的 B 站官方总结。");
  state.exportMarkdown();
  assert.match(downloads[0]?.filename ?? "", /^简幕-稍后再看-\d{12}\.md$/);
  assert.ok(downloads[0]?.text.startsWith("# 稍后再看速览\n"));
});

test("选英文时状态行、确认和导出都是英文", async () => {
  const { state, downloads } = setup("en");
  await state.load();
  assert.match(state.listStatus.value?.text ?? "", /^1 video, read .+\. To see the latest list, read it again\.$/);
  assert.equal(state.officialStatus.value?.text, "0 with an official summary, 1 not fetched yet.");
  state.askOfficial();
  assert.deepEqual(state.pending.value?.lines, [
    "Jianmu will check 1 video for official summaries on Bilibili.",
    "This step doesn’t use the model or any API credit. Jianmu checks one video at a time, at least 1 second apart. Allow about 1 minute, or longer on a slow connection.",
    "You can stop at any time. Closing this page stops it too.",
  ]);
  state.exportMarkdown();
  assert.match(downloads[0]?.filename ?? "", /^jianmu-watch-later-\d{12}\.md$/);
  assert.ok(downloads[0]?.text.startsWith("# Watch Later overview\n"));
});

test("视频行上官方总结的状态按语言写", () => {
  const item = SNAPSHOT.list?.items[0];
  assert.ok(item);
  assert.equal(officialRecordText(undefined, item, "zh"), "尚未获取官方总结");
  assert.equal(officialRecordText(undefined, item, "en"), "Official summary not fetched yet");
  assert.equal(officialRecordText({ status: "queued" } as never, item, "en"), "Bilibili has no official summary for this video yet. You can come back to it later");
});

test("英文确认区分一个和多个视频，说明费用和不会发送的内容", () => {
  const text = triageTextOf("en");
  for (const [n, videos] of [[1, "1 video"], [2, "2 videos"]] as const) {
    assert.equal(text.askOfficial.request(2, n), `Jianmu will check 2 videos for official summaries on Bilibili. It will skip ${videos} already checked or unavailable.`);
    assert.equal(text.askVerdict.skipWritten(n), `Jianmu will skip ${videos} with an existing takeaway.`);
    assert.equal(text.askVerdict.skipNoOfficial(n), `Jianmu will skip ${videos} without an official summary.`);
  }
  assert.match(text.askVerdict.cost(2), /API credit.*doesn’t send subtitles or watch progress.*2 videos/);
});

test("选繁体时状态行和确认是繁体", async () => {
  const { state } = setup("zh-Hant");
  await state.load();
  assert.match(state.listStatus.value?.text ?? "", /^共 1 部影片，讀取於 .+。重新讀取可查看最新清單。$/);
  assert.equal(state.officialStatus.value?.text, "0 部有官方總結，尚未查詢 1 部。");
  state.askOfficial();
  assert.equal(state.pending.value?.lines[0], "會逐一請求 1 部影片的 B 站官方總結。");
  assert.equal(officialRecordText(undefined, SNAPSHOT.list?.items[0] as never, "zh-Hant"), "尚未取得官方總結");
  assert.equal(triageTextOf("zh-Hant"), TRIAGE_HANT);
});

test("同一视频的缓存作者不符和列表本身已变，分别指向再次获取总结和重读列表", () => {
  const item = SNAPSHOT.list!.items[0]!;
  const changed = { status: "failed", reason: "VIDEO_CHANGED" };
  for (const lang of ["zh", "zh-Hant", "en"] as const) {
    const { record } = triageTextOf(lang);
    assert.equal(officialRecordText(changed, item, lang), record.listChanged);
    assert.equal(officialRecordText({ ...changed, skipTranscriptCache: true }, item, lang), record.creatorChanged);
    assert.equal(officialRecordText({ ...changed, reason: "TRIAGE_LIST_CHANGED", skipTranscriptCache: true }, item, lang), record.listChanged);
    assert.notEqual(record.listChanged, record.creatorChanged);
  }
});
