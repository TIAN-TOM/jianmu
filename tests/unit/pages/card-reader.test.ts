// 卡片阅读按视频创建。单独核对迟到回复、清理和从草稿进入下一步时不会多发请求。
import assert from "node:assert/strict";
import { test } from "node:test";
import { evidenceText } from "../../../src/pages/card/evidence-text.ts";
import { createReader } from "../../../src/pages/card/reader.ts";
import { readerText } from "../../../src/pages/card/reader-text.ts";
import { cardText } from "../../../src/pages/card/text.ts";
import { readingText } from "../../../src/pages/shared/reading-text.ts";
import { setUiLanguage, uiLang } from "../../../src/pages/shared/ui-lang.ts";
import { INITIAL, transcriptPatch } from "../../../src/pages/card/view.ts";
import { createPageApi } from "../../../src/pages/shared/api.ts";
import type { TranscriptView } from "../../../src/shared/messages/transcript.ts";
import { deferred, nextTurn } from "../../helpers/deferred.ts";
import { fakeRuntime } from "../../helpers/fake-runtime.ts";
import { SAMPLE_KEY as video, SAMPLE_VIDEO_KEY as other } from "../../helpers/sample-videos.ts";

test("卡片选读：英语章节数按视频总章数区分单复数", () => {
  const previous = uiLang.peek();
  try {
    setUiLanguage("en", "en");
    const { readCount } = readerText();
    assert.equal(readCount(1, 1), "1/1 chapter");
    assert.equal(readCount(1, 2), "1/2 chapters");
    assert.equal(readCount(2, 16), "2/16 chapters");
  } finally {
    setUiLanguage(previous, previous);
  }
});

test("选读说明讲清章数，字幕提示区分尚未读取和没有字幕", () => {
  const previous = uiLang.peek();
  try {
    for (const [lang, selection] of [
      ["zh", "共 16 章，选读 2 章"],
      ["zh-Hant", "共 16 章，選讀 2 章"],
      ["en", "2 of 16 chapters"],
    ] as const) {
      setUiLanguage(lang, lang);
      assert.equal(readingText().selection(2, 16), selection);
      assert.ok(cardText().notRead.includes(readerText().load));
      assert.equal(evidenceText().missing, {
        zh: "这个视频没有可用的字幕。",
        "zh-Hant": "這部影片沒有可用的字幕。",
        en: "No subtitles are available for this video.",
      }[lang]);
    }
  } finally {
    setUiLanguage(previous, previous);
  }
});

function transcript(fingerprint: string): TranscriptView {
  return {
    video, info: { title: "例子", author: "作者", description: "", durationSec: 18 },
    transcript: {
      ref: { video, fingerprint, kind: "human", lang: "zh" }, trackId: "first", label: "中文",
      segments: [{ id: "s1", start: 2, text: "例句", texts: ["例句"] }],
      cues: [{ start: 2, duration: 1, text: "例句" }],
    },
    tracks: [], chapters: [], fromCache: true,
  };
}

function setup() {
  const fake = fakeRuntime();
  const api = createPageApi({ runtime: fake.runtime });
  const seen: string[] = [];
  const reader = createReader({ api, video, position: async () => 5, onTranscript: (v) => { seen.push(v.transcript.ref.fingerprint); } }, () => "zh");
  const stop = reader.listen();
  return { reader, seen, fake, stop };
}

test("初次显示概览和切换字幕页签不会向平台或模型发请求", async () => {
  const { reader, fake, seen } = setup();
  assert.equal(fake.sent.length, 0);
  fake.reply("card.transcript", (_req, attempt) => attempt === 1 ? { ok: false, code: "NOT_CACHED" } : { ok: true, value: transcript("A") });
  reader.show("transcript");
  await nextTurn();
  assert.deepEqual(fake.sent, [{ type: "card.transcript", req: { video, mode: "local" } }]);
  assert.equal(reader.readError.value, null);
  await Promise.all([reader.read(), reader.read()]);
  assert.deepEqual(seen, ["A"]);
  assert.deepEqual(fake.sent[1], { type: "card.transcript", req: { video, mode: "read" } });
  reader.show("overview");
  reader.show("transcript");
  await nextTurn();
  assert.equal(fake.sent.length, 2);
});

test("本地字幕、观看状态和历史不接收其他视频的结果", async () => {
  const { reader, fake, seen } = setup();
  fake.reply("card.transcript", () => ({ ok: true, value: { ...transcript("A"), video: other } }));
  await reader.read();
  assert.equal(reader.readError.value?.code, "VIDEO_CHANGED");
  const wrong = transcript("B");
  fake.reply("card.transcript", () => ({ ok: true, value: { ...wrong, transcript: { ...wrong.transcript, ref: { ...wrong.transcript.ref, video: other } } } }));
  await reader.read();
  assert.deepEqual(seen, []);
  assert.equal(reader.transcript.value, null);
  fake.reply("qa.history", () => ({ ok: true, value: { entries: [{ video: other }, { video, createdAt: 2 }, { video, createdAt: 8 }] } }));
  await reader.readHistory();
  assert.deepEqual(reader.history.value.map((entry) => entry.createdAt), [8, 2]);
});

test("换了字幕或清缓存时，较早的读请求不能把旧字幕放回来", async () => {
  const { reader, fake, seen } = setup();
  const late = deferred();
  fake.reply("card.transcript", async (_req, attempt) => {
    if (attempt === 1) await late.promise;
    if (attempt === 3) return { ok: false, code: "NOT_CACHED" };
    return { ok: true, value: transcript(String(attempt)) };
  });
  reader.show("transcript");
  fake.broadcast({ type: "transcript.changed", video: other });
  assert.equal(fake.sent.length, 1);
  fake.broadcast({ type: "transcript.changed", video });
  await nextTurn();
  late.resolve();
  await nextTurn();
  assert.deepEqual(seen, ["2"]);
  fake.broadcast({ type: "data.cleared", scope: "cache" });
  await nextTurn();
  assert.equal(reader.transcript.value, null);
  assert.equal(reader.reading.value, false);
  assert.deepEqual(fake.sent[2], { type: "card.transcript", req: { video, mode: "local" } });
});

test("全清隔开在途的文件、问答和草稿。停用实例后不会提交还没读完的文件", async () => {
  for (const action of ["clear", "stop"]) {
    const { reader, fake, stop } = setup();
    const late = deferred();
    fake.reply("qa.history", async () => {
      await late.promise;
      return { ok: true, value: { entries: [{ video, createdAt: 1 }] } };
    });
    const file = new File(["subtitle"], "example.srt");
    Object.defineProperty(file, "text", { value: async () => { await late.promise; return "旧文件"; } });
    const change = reader.changeFile(file);
    reader.question.value = "尚未发送";
    reader.suggested.value = "选中的一句";
    reader.show("questions");
    if (action === "stop") stop();
    else fake.broadcast({ type: "data.cleared", scope: "all" });
    late.resolve();
    await change;
    await nextTurn();
    assert.equal(fake.attempts("imports.add"), 0);
    assert.deepEqual(reader.history.value, []);
    if (action === "clear") {
      assert.equal(reader.question.value, "");
      assert.equal(reader.suggested.value, "");
      assert.equal(reader.section.value, "overview");
    }
  }
});

test("主动读到字幕后恢复提问，不抹掉独立的保存失败提示", () => {
  const next = transcript("A");
  const notice = { text: "暂时没存下", tone: "warn" as const };
  assert.equal(transcriptPatch({ ...INITIAL, phase: "loaded", notice }, next).notice, undefined);
  const ready = transcriptPatch({ ...INITIAL, needLogin: true, noCaptions: true, notRead: true, notice }, next);
  assert.deepEqual([ready.phase, ready.canAsk, ready.notRead, ready.noCaptions, ready.needLogin, ready.notice, ready.transcriptFingerprint], ["loaded", true, false, false, false, null, "A"]);
});

test("清缓存时问答页签重读本机仍保存的历史，清除前的在途结果不能覆盖", async () => {
  const { reader, fake } = setup();
  const late = deferred();
  fake.reply("qa.history", async (_req, attempt) => {
    if (attempt === 1) await late.promise;
    return { ok: true, value: { entries: [{ video, createdAt: attempt }] } };
  });
  reader.show("questions");
  fake.broadcast({ type: "data.cleared", scope: "cache" });
  await nextTurn();
  assert.equal(reader.historyReady.value, true);
  late.resolve();
  await nextTurn();
  assert.deepEqual(reader.history.value.map((entry) => entry.createdAt), [2]);
});

test("翻译或整理过程中保留字幕源和停止入口。停止后才可切换或导入", async () => {
  const { reader, fake } = setup();
  fake.reply("card.transcript", () => ({ ok: true, value: transcript("first") }));
  await reader.read();
  reader.languages.choose("tidy");
  fake.ports[0]!.push({ type: "translate.done", state: "completed", totalBatches: 0, failedBatches: 0, target: "tidy", pending: 1, fingerprint: "first" });
  reader.languages.arm(true, 1000);
  reader.languages.confirm(true, undefined, 1600);
  const port = fake.ports[1]!;
  assert.equal(reader.sourceBusy(), true);
  await reader.read("en");
  await reader.changeFile(new File(["abc"], "captions.srt"));
  await reader.changeFile(null);
  assert.equal(fake.attempts("card.transcript"), 1);
  assert.equal(fake.attempts("imports.remove"), 0);
  assert.equal(fake.attempts("imports.add"), 0);
  assert.equal(port.closedByPage, false);
  reader.show("overview");
  reader.languages.tidy.stop();
  assert.equal(reader.sourceBusy(), true);
  port.push({ type: "translate.done", state: "canceled", totalBatches: 0, failedBatches: 0 });
  assert.equal(reader.sourceBusy(), false);
  await reader.read("en");
  assert.equal(fake.attempts("card.transcript"), 2);
});
