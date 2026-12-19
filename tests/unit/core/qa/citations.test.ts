import assert from "node:assert/strict";
import { test } from "node:test";
import { answerDisplayParts, citationLabel, groundQaAnswer, splitAnswerByTimestamps } from "../../../../src/core/qa/citations.ts";

test("问答的按钮按时分秒显示，区间的两端分别换算，原文和跳转的秒数保留", () => {
  const [part] = splitAnswerByTimestamps("[59:59-1000:30]");
  assert.equal(citationLabel(part!.text), "59:59-16:40:30");
  assert.equal(part!.text, "59:59-1000:30");
  assert.equal(part!.seconds, 3599);
  assert.equal(citationLabel("238:00"), "3:58:00");
});

test("splitAnswerByTimestamps：单点、区间、混合与无时间戳", () => {
  assert.deepEqual(splitAnswerByTimestamps("结论 [0:11-0:23] 收尾"), [
    { text: "结论 " },
    { text: "0:11-0:23", seconds: 11 },
    { text: " 收尾" },
  ]);
  assert.deepEqual(splitAnswerByTimestamps("没有时间戳"), [
    { text: "没有时间戳" },
  ]);
  const mixed = splitAnswerByTimestamps("[1:00]和[1:30-2:00]");
  assert.deepEqual(
    mixed.filter((segment) => segment.seconds != null).map((s) => s.seconds),
    [60, 90],
  );
});

test("splitAnswerByTimestamps：四位分钟照认，秒不是两位或超过 59 的不算时间点，区间取起点", () => {
  assert.deepEqual(splitAnswerByTimestamps("见 [1000:30] 处"), [
    { text: "见 " },
    { text: "1000:30", seconds: 60030 },
    { text: " 处" },
  ]);
  assert.deepEqual(splitAnswerByTimestamps("见 [3:5] 处"), [{ text: "见 [3:5] 处" }]);
  assert.deepEqual(splitAnswerByTimestamps("见 [1:75] 处"), [{ text: "见 [1:75] 处" }]);
  assert.deepEqual(splitAnswerByTimestamps("见 [2:00-1000:30] 处"), [
    { text: "见 " },
    { text: "2:00-1000:30", seconds: 120 },
    { text: " 处" },
  ]);
});

test("短引在不同位置重复时只认确实相符的起点；没写原文或引错的要点不能借另一条出处过关", () => {
  const rows = [{ start: 12, text: "船已经靠岸。" }, { start: 97, text: "船已经靠岸。请带好行李。" }];
  const result = groundQaAnswer([
    "靠岸了。【0:30|船已经靠岸】",
    "请带行李。【0:12|请带好行李】",
    "第二次靠岸。【1:37|船已经靠岸】",
    "又问了一遍。[0:12]",
    "有一条是真的。【0:12|船已经靠岸】【1:37|船已经离岸】",
  ].join("\n"), rows);
  assert.equal(result.answer, "请带行李。[1:37]\n第二次靠岸。[1:37]");
  assert.deepEqual(result.citations, [{ startSeconds: 97, quote: "船已经靠岸。请带好行李。" }]);
});

test("只有出处或标点的行不构成回答，也不把它的时间点挂到别的结论上", () => {
  const rows = [{ start: 4, text: "河岸" }, { start: 8, text: "涨水" }];
  assert.deepEqual(groundQaAnswer("前一句没有依据。\n【0:04|河岸】。", rows), { answer: "", citations: [] });
  assert.deepEqual(groundQaAnswer("【0:04|河岸】\n涨水了。【0:08|涨水】", rows), {
    answer: "涨水了。[0:08]", citations: [{ startSeconds: 8, quote: "涨水" }],
  });
  assert.equal(groundQaAnswer("8【0:08|涨水】", rows).answer, "8[0:08]");
});

test("相邻的相同时间只显示一次，不合并区间、不同落点或另一句的引用", () => {
  const parts = answerDisplayParts("甲[1:22][1:22] [1:22][1:23][1:23-1:24]\n乙[1:22]");
  assert.deepEqual(parts.map(part => part.text), ["甲", "1:22", "1:23", "1:23-1:24", "\n乙", "1:22"]);
  assert.deepEqual(answerDisplayParts("[1:22]\n[1:22]").map(part => part.text), ["1:22", "\n", "1:22"]);
});

test("已有出处的正文紧跟另一条独立短引时保留两个落点，不跨越未核实的正文", () => {
  const rows = [{ start: 15, text: "先入库" }, { start: 32, text: "再贴标" }];
  const line = "入库后再贴标。【0:15|先入库】";
  const extra = "【0:32|再贴标】";
  const result = groundQaAnswer(line + "\n" + extra, rows);
  assert.equal(result.answer, "入库后再贴标。[0:15]\n[0:32]");
  assert.deepEqual(result.citations.map(c => c.startSeconds), [15, 32]);
  for (const gap of ["", "另一条没有出处的说法", "假说。【0:15|不存在】"]) {
    assert.deepEqual(groundQaAnswer([line, gap, extra].join("\n"), rows).citations.map(c => c.startSeconds), [15]);
  }
});
