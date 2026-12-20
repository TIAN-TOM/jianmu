// 卡片只在本机预览，确认前没有写入。测试用合成文件和真实的页面消息客户端。
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_FILE_BYTES } from "../../../src/core/transcript/import-file.ts";
import { videoKey } from "../../../src/core/video-ref.ts";
import { createReader } from "../../../src/pages/card/reader.ts";
import { createPageApi } from "../../../src/pages/shared/api.ts";
import type { TranscriptView } from "../../../src/shared/messages/transcript.ts";
import { deferred, nextTurn } from "../../helpers/deferred.ts";
import { BROWSER_ERRORS, fakeRuntime } from "../../helpers/fake-runtime.ts";

const video = videoKey({ platform: "bilibili", videoId: "BV1Sample001", segment: 2 });
const other = videoKey({ platform: "bilibili", videoId: "BV1Sample001", segment: 1 });
const normal = "1\n00:00:01,000 --> 00:12:00,000\n示例字幕\n";
const tooShort = "WEBVTT\n\n00:02.000 --> 00:05.000\n开头\n";
const details = { title: "制作一段字幕", durationSec: 780 };
const file = (text = normal, name = "本片.srt") => new File([text], name);
const source = (imported = true, name = "原字幕.srt", id = "old"): TranscriptView => ({
  video, info: { ...details, author: "作者", description: "", segments: [
    { index: 1, title: "另一集", durationSec: 100 }, { index: 2, title: "第二讲", durationSec: 780 },
  ] },
  transcript: {
    ref: { video, kind: imported ? "imported" : "human", lang: "zh", fingerprint: "1122334455667788" },
    ...(imported ? { fileName: name, importId: id } : {}),
    trackId: "track", label: "字幕", cues: [{ start: 1, duration: 699, text: "先前的字幕" }], segments: [],
  },
  fromCache: true, tracks: [], chapters: [],
});
const prior = { fileName: "原字幕.srt", fingerprint: "1122334455667788", importId: "old" };

async function setup(initial: TranscriptView | null = null) {
  const fake = fakeRuntime();
  const api = createPageApi({ runtime: fake.runtime });
  const reader = createReader({ api, video, position: async () => 10, onTranscript() {} }, () => "zh");
  const stop = reader.listen();
  fake.reply("card.transcript", () => initial ? { ok: true, value: initial } : { ok: false, code: "NOT_CACHED" });
  fake.reply("imports.add", () => ({ ok: true, value: { fileName: "本片.srt", entries: 1 } }));
  fake.reply("imports.remove", () => ({ ok: true, value: {} }));
  reader.show("transcript");
  await nextTurn();
  assert.deepEqual(fake.sent, [{ type: "card.transcript", req: { video, mode: "local" } }]);
  fake.sent.length = 0;
  return { reader, fake, stop };
}

test("无风险的文件选完即导入，原本只有平台字幕也无需确认；未知片长不向平台查询", async () => {
  for (const [view, info] of [[source(false), undefined], [null, details], [null, undefined]] as const) {
    const { reader, fake } = await setup(view);
    await reader.changeFile(file(), info);
    assert.equal(reader.importPreview.value, null);
    assert.deepEqual(fake.sent, [
      { type: "imports.add", req: { video, fileName: "本片.srt", text: normal, expect: null } },
      { type: "card.transcript", req: { video, mode: "local" } },
    ]);
    assert.equal(fake.ports.length, 0);
  }
});

test("长视频字幕只到开头时显示当前分 P 与字幕首尾；取消后可重新选择，双击只提交一次", async () => {
  const { reader, fake } = await setup();
  const selected = file(tooShort, "片头.vtt");
  await reader.changeFile(selected, details);
  const first = reader.importPreview.value;
  assert.deepEqual(first, {
    previous: null, name: "片头.vtt", part: 2, title: details.title, duration: 780,
    range: { start: 2, end: 5 }, mismatch: "undercoverage",
  });
  reader.cancelImport();
  await reader.changeFile(selected, details);
  await reader.confirmImport(first);
  assert.deepEqual(fake.sent, []);
  const second = reader.importPreview.value!;
  assert.notEqual(first, second);
  await Promise.all([reader.confirmImport(second), reader.confirmImport(second)]);
  assert.deepEqual(fake.sent, [
    { type: "imports.add", req: { video, fileName: "片头.vtt", text: tooShort, expect: null } },
    { type: "card.transcript", req: { video, mode: "local" } },
  ]);
});

test("替换时保留旧文件的版本和时间，即便字幕末条重叠也使用最晚结束时间；两个风险只确认一次", async () => {
  const { reader, fake } = await setup(source());
  const text = "1\n00:01:00,000 --> 01:02:03,400\n较长\n\n2\n00:01:01,000 --> 00:01:10,000\n重叠";
  await reader.changeFile(file(text, "原字幕.srt"), { ...details, durationSec: 3600 });
  const shown = reader.importPreview.value!;
  assert.deepEqual(shown, {
    previous: { name: prior.fileName, range: { start: 1, end: 700 } }, name: "原字幕.srt", part: 2,
    title: "第二讲", duration: 780, range: { start: 60, end: 3723.4 }, mismatch: "overrun",
  });
  assert.deepEqual(fake.sent, []);
  await reader.confirmImport(shown);
  assert.deepEqual(fake.sent[0], { type: "imports.add", req: { video, fileName: "原字幕.srt", text, expect: prior } });
  assert.equal(reader.importPreview.value, null);
  assert.equal(fake.attempts("imports.remove"), 0);
});

test("只有替换风险也要确认。无导入编号的旧版按文件名和时间指纹交给后台，不把它当空位", async () => {
  const old = source();
  const { importId: _id, ...body } = old.transcript;
  const { reader, fake } = await setup({ ...old, transcript: body });
  await reader.changeFile(file());
  const preview = reader.importPreview.value!;
  assert.equal(preview.mismatch, "");
  assert.equal(preview.previous?.name, prior.fileName);
  assert.deepEqual(fake.sent, []);
  await reader.confirmImport(preview);
  assert.deepEqual(fake.sent[0], { type: "imports.add", req: {
    video, fileName: "本片.srt", text: normal, expect: { fileName: prior.fileName, fingerprint: prior.fingerprint },
  } });
});

test("移除只提交当前看到的版本，平台字幕不能误发移除请求", async () => {
  const { reader, fake } = await setup(source());
  await reader.changeFile(null);
  assert.deepEqual(fake.sent[0], { type: "imports.remove", req: { video, expect: prior } });
  const platform = await setup(source(false));
  await platform.reader.changeFile(null);
  assert.deepEqual(platform.fake.sent, []);
});

test("错误扩展名、空文件、超限、无字幕条目都留在卡片提示，不弹出确认，也不向后台提交", async () => {
  const { reader, fake } = await setup(source());
  for (const invalid of [file(normal, "file.ass"), file(""), file(" ".repeat(MAX_FILE_BYTES + 1)), file("读不出来")]) {
    await reader.changeFile(invalid);
    assert.ok(reader.fileError.value);
    assert.equal(reader.changing.value, false);
    assert.equal(reader.importPreview.value, null);
    assert.deepEqual(fake.sent, []);
  }
});

test("另一个分 P 的通知不影响预览。本片有变动、清理、换页、离开或重新读取后不能确认旧预览", async () => {
  for (const action of ["change", "all", "cache", "switch", "stop", "read", "new-file"]) {
    const { reader, fake, stop } = await setup(source());
    await reader.changeFile(file());
    const priorPreview = reader.importPreview.value!;
    fake.broadcast({ type: "transcript.changed", video: other });
    assert.equal(reader.importPreview.value, priorPreview);
    if (action === "change") fake.broadcast({ type: "transcript.changed", video });
    if (action === "cache" || action === "all") fake.broadcast({ type: "data.cleared", scope: action });
    if (action === "switch") { reader.show("overview"); reader.show("transcript"); }
    if (action === "stop") stop();
    if (action === "read") await reader.read();
    if (action === "new-file") await reader.changeFile(file(normal, "另一份.srt"));
    await nextTurn();
    assert.notEqual(reader.importPreview.value, priorPreview, action);
    assert.equal(!!reader.fileError.value, action === "change", action);
    await reader.confirmImport(priorPreview);
    assert.equal(fake.attempts("imports.add"), 0, action);
  }
});

test("读文件时切走、收起、清理或字幕变了，迟到的正文也不能自动导入或重开确认", async () => {
  for (const action of ["stop", "cache", "change", "switch", "fold"]) {
    const { reader, fake, stop } = await setup();
    const hold = deferred();
    const selected = file();
    Object.defineProperty(selected, "text", { value: async () => { await hold.promise; return normal; } });
    const preparing = reader.changeFile(selected, details);
    assert.equal(reader.changing.value, true);
    if (action === "stop") stop();
    if (action === "cache") fake.broadcast({ type: "data.cleared", scope: "cache" });
    if (action === "switch") { reader.show("overview"); reader.show("transcript"); }
    if (action === "change") fake.broadcast({ type: "transcript.changed", video });
    if (action === "fold") reader.cancelImport();
    hold.resolve();
    await preparing;
    assert.equal(reader.importPreview.value, null, action);
    assert.equal(reader.changing.value, false, action);
    assert.equal(fake.attempts("imports.add"), 0, action);
  }
});

test("版本冲突或写入回复丢失，只重读本机，不能重新发送；即便先收到字幕变更也能恢复", async () => {
  for (const outcome of ["dropped", "stale"]) {
    const { reader, fake } = await setup(source());
    await reader.changeFile(file());
    const latest = source(true, "别处导入.srt", "newer");
    fake.reply("card.transcript", () => ({ ok: true, value: latest }));
    fake.reply("imports.add", () => {
      fake.broadcast({ type: "transcript.changed", video });
      if (outcome === "dropped") throw new Error(BROWSER_ERRORS.portClosed);
      return { ok: false, code: "IMPORT_CHANGED" };
    });
    await reader.confirmImport(reader.importPreview.value!);
    assert.ok(reader.fileError.value);
    assert.equal(reader.transcript.value?.transcript.fileName, "别处导入.srt");
    assert.deepEqual(fake.sent.map(({ type }) => type), ["imports.add", "card.transcript"]);
    assert.deepEqual(fake.sent[1]?.req, { video, mode: "local" });
  }
});

test("确认后的通知不能让同一个写入重发；如果随后清空，旧回复不再重读或改动卡片", async () => {
  const { reader, fake } = await setup(source());
  const hold = deferred();
  fake.reply("imports.add", async () => { await hold.promise; return { ok: true, value: {} }; });
  await reader.changeFile(file());
  const pending = reader.confirmImport(reader.importPreview.value!);
  fake.broadcast({ type: "transcript.changed", video });
  reader.cancelImport();
  assert.ok(reader.changing.value);
  fake.broadcast({ type: "data.cleared", scope: "all" });
  hold.resolve();
  await pending;
  assert.equal(reader.section.value, "overview");
  assert.equal(reader.transcript.value, null);
  assert.equal(reader.changing.value, false);
  assert.deepEqual(fake.sent.map(({ type }) => type), ["imports.add"]);
});

test("同一视频的另一张卡片导入时，未打开字幕页签也只查本机，首次进入无需重复读取", async () => {
  const fake = fakeRuntime();
  const api = createPageApi({ runtime: fake.runtime });
  const seen: string[] = [];
  const reader = createReader({ api, video, position: async () => null, onTranscript: view => seen.push(view.transcript.fileName!) }, () => "zh");
  const stop = reader.listen();
  fake.reply("card.transcript", () => ({ ok: true, value: source() }));
  fake.broadcast({ type: "transcript.changed", video, local: true });
  await nextTurn();
  reader.show("transcript");
  await nextTurn();
  assert.deepEqual(seen, [prior.fileName]);
  assert.deepEqual(fake.sent, [{ type: "card.transcript", req: { video, mode: "local" } }]);
  assert.deepEqual(fake.ports, []);
  stop();
});

test("文件确认与付费确认相互独立。打开文件预览撤销原字幕的发送确认，处理中不更换字幕", async () => {
  const value = source();
  const { reader, fake } = await setup(value);
  const model = reader.languages;
  model.choose("translated");
  const fingerprint = value.transcript.ref.fingerprint;
  fake.ports[0]!.push({ type: "translate.done", state: "completed", totalBatches: 0, failedBatches: 0, target: "en", pending: 1, fingerprint });
  model.arm(true, 1000);
  assert.ok(model.armed.peek());
  await reader.changeFile(file(), details);
  const review = reader.importPreview.peek();
  assert.ok(review);
  assert.equal(model.armed.peek(), null);
  model.confirm(true, undefined, 1600);
  assert.equal(fake.ports.length, 1);
  reader.cancelImport();
  model.arm(true, 2000);
  model.confirm(true, undefined, 2600);
  assert.equal(fake.ports.length, 2);
  await reader.confirmImport(review);
  await reader.changeFile(file(), details);
  await reader.changeFile(null);
  assert.equal(reader.importPreview.peek(), null);
  assert.deepEqual(fake.sent, []);
  assert.equal(reader.sourceBusy(), true);
});
