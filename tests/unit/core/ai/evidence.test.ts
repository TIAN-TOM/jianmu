import assert from "node:assert/strict";
import { test } from "node:test";
import { unmatchedQuantity } from "../../../../src/core/ai/quantities.ts";
import { coverageNotice, validateVerdict } from "../../../../src/core/ai/verdict.ts";
import { selectEvidence } from "../../../../src/core/ai/evidence.ts";
import { acrossTimeline } from "../../../../src/core/ai/coverage.ts";
import { mergeAnalyses } from "../../../../src/core/ai/chunking.ts";

const pick = (items: string[], n: number) => selectEvidence(items.map((quote) => ({ quote })), n).map((item) => item.quote);
const lesson = (summary: string, material: string, value = "") => ({
  chapters: [{ title: "结果", summary: material, timestampSeconds: 0 }],
  verdict: { summary, value },
});

test("取材优先保住更正、例外和明确条件，同时有开头、中段和结尾", () => {
  const items = Array.from({ length: 240 }, (_, i) => "材料" + i);
  const marks = [1, 34, 88, 192, 236, 238];
  const critical = ["更正为 9.2%", "除非样本足够", "僅適用於工作日", "限制在十次以内", "Only if enabled", "Correction: 150 ms"];
  marks.forEach((at, i) => { items[at] = critical[i]!; });
  const chosen = pick(items, 100);
  assert.equal(chosen.length, 100);
  for (const text of critical) assert.ok(chosen.includes(text), text);
  const positions = chosen.map((s) => items.indexOf(s));
  assert.equal(positions[0], 0);
  assert.equal(positions.at(-1), 239);
  assert.ok(positions.every((at, i) => !i || (at > positions[i - 1]! && at - positions[i - 1]! <= 4)));
  assert.deepEqual(pick(items, 100), chosen);
});

test("同一条例外反复出现不会耗尽优先名额，标记过多也不会挤掉整段后文", () => {
  const items = Array.from({ length: 500 }, (_, i) => i < 120 ? "例外" : "材料" + i);
  items[198] = "前提是两组可比";
  const chosen = pick(items, 50);
  assert.ok(chosen.includes(items[198]!));
  assert.ok(chosen.filter((s) => s === "例外").length < 16);
  const crowded = items.map((_, i) => i < 120 ? "更正" + i : "材料" + i);
  const spread = pick(crowded, 50);
  assert.equal(spread.length, 50);
  assert.ok(spread.filter((s) => s.startsWith("材料")).length >= 24);
  assert.equal(spread.at(-1), "材料499");
});

test("没有更正和限制时保持时间抽样，短目录全部保留", () => {
  const items = Array.from({ length: 150 }, (_, i) => "课程 " + i);
  for (const limit of [0, 1, 3, 50, 100, 150]) assert.deepEqual(pick(items, limit), acrossTimeline(items, limit));
  const small = ["结果", "勘误", "原话"];
  assert.deepEqual(pick(small, 100), small);
});

test("相同摘要优先让位给附近的新信息，位置远、否定不同或量级不同都不能当成重复", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ title: "第" + i + "章", summary: "重复介绍" }));
  rows[7]!.summary = "全部参与者都年满十八岁。";
  rows[12]!.summary = "需要打开开关。";
  rows[13]!.summary = "不需要打开开关。";
  rows[19]!.summary = "耗时 20 秒。";
  rows[20]!.summary = "耗时 200 秒。";
  const chosen = selectEvidence(rows, 10);
  assert.equal(chosen.length, 10);
  for (const i of [0, 7, 12, 13, 19, 20, 29]) assert.ok(chosen.includes(rows[i]!), String(i));
  assert.deepEqual(chosen, rows.filter((row) => chosen.includes(row)));
});

test("本机目录超过五百章也尽量留住中途勘误和末尾条件", () => {
  const chapters = Array.from({ length: 1000 }, (_, i) => ({ title: "材料" + i, timestampSeconds: i, summary: i === 1 ? "勘误" : i === 998 ? "仅当开关打开" : "" }));
  const result = mergeAnalyses([{ chapters }], 3000);
  assert.equal(result.sampled, true);
  assert.deepEqual(result.chapters.filter((c) => c.summary).map((c) => c.timestampSeconds), [1, 998]);
  assert.equal(result.chapters.length, 500);
});

test("核对百分比和时长，兼容千位分隔、全角、折算、负号和英文复数", () => {
  for (const [claim, source] of [
    ["达到 ９．２％。", "The result was 9.20 percent."],
    ["延迟降低至 1,500 ms。", "1.5 秒"],
    ["It took 2 hours.", "120 分鐘"],
    ["The 3-second delay", "3,000 milliseconds"],
    ["−5.2%", "下降，-5.2%"],
    ["took 27 mins", "0.45 小時"],
    ["降至 29 ms", "0.029 seconds"],
  ] as const) assert.equal(unmatchedQuantity(lesson(claim, source)), "", claim);
  assert.equal(unmatchedQuantity(lesson("延迟 5 秒", "耗时 5 毫秒")), "5 秒");
  assert.equal(unmatchedQuantity(lesson("录得 9.2%", "实为 -9.2%")), "9.2%");
  assert.equal(unmatchedQuantity(lesson("带来变化，98%", "占比 9.8％")), "98%");
  assert.equal(unmatchedQuantity(lesson("三件事", "最快 45 秒", "最快 4.5 秒")), "4.5 秒");
});

test("复合时长按总秒数双向对照，分量不能单独给结论作证", () => {
  for (const [parts, total] of [
    ["1 minute 30 seconds", "90 seconds"],
    ["1 小时 30 分钟", "1.5 小时"],
    ["1小時30分鐘", "90 minutes"],
    ["1分30秒", "1.5 分鐘"],
    ["1 hour 2 minutes and 3 seconds", "3723 秒"],
    ["2 秒 250 毫秒", "2.25 seconds"],
  ] as const) {
    assert.equal(unmatchedQuantity(lesson(parts, total)), "", parts);
    assert.equal(unmatchedQuantity(lesson(total, parts)), "", total);
  }
  assert.equal(unmatchedQuantity(lesson("30 秒", "耗时 1 分钟 30 秒")), "30 秒");
  assert.equal(unmatchedQuantity(lesson("1 minute 40 seconds", "90 seconds")), "1 minute 40 seconds");
  assert.equal(unmatchedQuantity(lesson("90 seconds", "从 1 分钟降至 30 秒")), "90 seconds");
  assert.equal(unmatchedQuantity(lesson("30 seconds", "from 1 minute to 30 seconds")), "");
  assert.equal(unmatchedQuantity(lesson("90 seconds", "1 minute. 30 seconds.")), "90 seconds");
  assert.equal(unmatchedQuantity(lesson("90 seconds", "1 minute\n30 seconds")), "90 seconds");
  assert.equal(unmatchedQuantity(lesson("3 seconds", "1 second 2 seconds")), "3 seconds");
  assert.equal(unmatchedQuantity(lesson("90%", "60% 30%")), "90%");
});

test("只和同类数字对照，金句可以印证。时间码、章节编号和回看评分不参与", () => {
  assert.equal(unmatchedQuantity(lesson("第 6 章从 1:20 开始，评分 5 星", "3 秒")), "");
  assert.equal(unmatchedQuantity(lesson("10%", "10 秒")), "");
  assert.equal(unmatchedQuantity({ ...lesson("90%", "85%"), keyQuotes: [{ quote: "上限 90%", timestampSeconds: 0 }] }), "");
  assert.equal(unmatchedQuantity({ ...lesson("90%", "85%"), chapters: [{ title: "上限 90%", summary: "最低 85%", timestampSeconds: 0 }] }), "");
  assert.equal(unmatchedQuantity(lesson("10% 也可能是 20%", "最低 50%")), "10%");
});

test("未核对到数字时，三语说明保留原有缺口提示。官方提纲不与字幕交叉比较", () => {
  const data = { ...lesson("40 秒", "40 毫秒"), sampled: true as const };
  assert.match(coverageNotice(data, "zh"), /可能不完整。.*40 秒.*核对原片/);
  assert.match(coverageNotice(data, "zh-Hant"), /可能不完整。.*40 秒.*核對原片/);
  assert.match(coverageNotice(data, "en"), /incomplete[.].*40 秒.*Check the video/);
  for (const source of ["official", "official-summary"]) {
    assert.equal(coverageNotice({ ...lesson("40 秒", "40 毫秒"), verdict: { summary: "40 秒", source } }, "zh"), "");
  }
});

test("收获先去掉完整重复的结论再限长，不能剪掉反例、不同小数和旧记录", () => {
  const detail = (summary: string, value: string, stored = false) => validateVerdict({ summary, value }, { lang: "zh", stored })?.value;
  const sentence = "示例".repeat(80) + "。";
  assert.equal(detail(sentence, sentence + "只对工作日成立。"), "只对工作日成立。");
  assert.equal(detail("增长 1.2%。", "增长 1.2%。"), "");
  assert.equal(detail("Result A.", "Result A. Sample B."), "Sample B.");
  assert.equal(detail("1.", "1.5 seconds."), "1.5 seconds.");
  assert.equal(detail("可用", "可用范围只含本地。"), "可用范围只含本地。");
  assert.equal(detail("结论。", "结论。限制。", true), "结论。限制。");
});

test("核对中英文数量级和百分点，单位不同的数字不能充当依据", () => {
  assert.equal(unmatchedQuantity(lesson("成交量 87 万公斤", "87 million kilograms")), "87 万公斤");
  assert.equal(unmatchedQuantity(lesson("成交量 1.25 亿公斤", "125 million kg")), "");
  assert.equal(unmatchedQuantity(lesson("達到 3 萬人", "30,000 people")), "");
  assert.equal(unmatchedQuantity(lesson("约 1 亿人", "100 thousand people")), "1 亿人");
  assert.equal(unmatchedQuantity(lesson("下降 8%", "8 percentage points")), "8%");
  assert.equal(unmatchedQuantity(lesson("下降 8 個百分點", "8%")), "8 個百分點");
  assert.equal(unmatchedQuantity(lesson("下降 8 个百分点", "8 percentage points")), "");
  assert.equal(unmatchedQuantity(lesson("4 万公斤", "4 亿人")), "");
});

test("长目录取材为成套操作留位置，仍保留首尾、更正和限制", () => {
  const chapters = Array.from({ length: 200 }, (_, i) => ({
    title: "内容" + i, summary: i === 81 ? "更正用量" : i === 83 ? "仅限室内" : String(i),
    role: i >= 55 && i <= 61 ? "step" : "other",
  }));
  const sample = selectEvidence(chapters, 20);
  assert.equal(sample.length, 20);
  for (const i of [0, 55, 56, 57, 58, 59, 60, 61, 81, 83, 199]) assert.ok(sample.includes(chapters[i]!));
});

test("只在比较口径中出现的限制也优先进入长片汇总", () => {
  const chapters = Array.from({ length: 150 }, (_, i) => ({
    title: "段落" + i, summary: "样本" + i, scope: i === 1 ? "仅限工作日" : "",
  }));
  const selected = selectEvidence(chapters, 10);
  assert.ok(selected.includes(chapters[1]!));
  assert.equal(selected.length, 10);
});
