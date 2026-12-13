import assert from "node:assert/strict";
import { test } from "node:test";
import { readingExcerpts } from "../../../../src/pages/sidepanel/reading-excerpts.ts";
import { readingPlan, readingSeconds, type ReadingChapter } from "../../../../src/pages/sidepanel/reading-time.ts";

const chapter = (title: string, summary = "", key = false, quote = ""): ReadingChapter => ({ title, summary, key, quote });

test("阅读时间按实际中英文混排计数，编号和小数不拆成许多词", () => {
  assert.equal(readingSeconds("字".repeat(300)), 60);
  assert.equal(readingSeconds("word ".repeat(200)), 60);
  assert.equal(readingSeconds("测试".repeat(75) + "word ".repeat(100)), 60);
  assert.equal(readingSeconds("整體提升 12.5%"), 2);
  assert.equal(readingSeconds("3.45 test-only we're"), 1);
  assert.equal(readingSeconds(" … "), 0);
});

test("保留更正和重点，时长增加时已选章不丢，完整段落和摘录均计入预算", () => {
  const rows = Array.from({ length: 140 }, (_, i) => chapter("步骤" + i, "实测".repeat(22), i === 32, "来自第" + i + "步的原话。"));
  rows[104] = chapter("更正", "仅适用于同一批订单。");
  const lead = "一次查询从三秒降到二十毫秒。";
  const short = readingPlan(rows, lead, 30);
  assert.ok(short.selected.has(104) && short.selected.has(32));
  let previous = short;
  for (const time of [30, 180, 600] as const) {
    const plan = readingPlan(rows, lead, time);
    for (const index of previous.selected) assert.ok(plan.selected.has(index));
    assert.ok(plan.seconds <= time);
    assert.ok(plan.selected.size < rows.length);
    if (time !== 30) assert.ok(plan.selected.has(0) && plan.selected.has(139));
    if (time === 600) assert.ok(plan.quotes.has(32));
    else assert.equal(plan.quotes.size, 0);
    let counted = readingSeconds(lead);
    for (const index of plan.selected) {
      const row = rows[index]!;
      counted += 1 + readingSeconds(row.title + " " + row.summary);
    }
    for (const index of plan.quotes) {
      assert.ok(plan.selected.has(index));
      counted += 1 + readingSeconds(rows[index]!.quote);
    }
    assert.equal(counted, plan.seconds);
    previous = plan;
  }
});

test("同级重点按原顺序，长段读不完时先找能放下的整章，不改原数据", () => {
  const rows = [chapter("重点甲", "字".repeat(200), true), chapter("重点乙", "字".repeat(80), true), chapter("重点丙", "字".repeat(80), true)];
  const snapshot = JSON.stringify(rows);
  assert.deepEqual([...readingPlan(rows, "结论", 30).selected], [1]);
  assert.equal(readingPlan(rows, "结论", 180).selected.size, 3);
  assert.equal(JSON.stringify(rows), snapshot);
});

test("不足目标时长不凑字数，重复摘录只读一次，摘要里已有的原话不重放", () => {
  const rows = [chapter("甲", "测量", false, "原话"), chapter("乙", "比较", false, "原话"), chapter("丙", "已有这句", false, "这句")];
  const plan = readingPlan(rows, "结论", 600);
  assert.equal(plan.quotes.size, 1);
  assert.equal(plan.selected.size, 3);
  assert.ok(plan.seconds < 30);
});

test("超长核心结论不截句。没有结论又放不下第一章时，按真实长度显示", () => {
  const rows = [chapter("第一章", "字".repeat(400))];
  const lead = readingPlan(rows, "长".repeat(170), 30);
  assert.equal(lead.selected.size, 0);
  assert.equal(lead.seconds, 34);
  const only = readingPlan(rows, "", 30);
  assert.ok(only.seconds > 30 && only.selected.has(0));
  assert.equal(readingPlan([], "", 30).selected.size, 0);
});

test("速览至多两项，先给出重点和限制；梳理按作用分组，细读恢复原片顺序", () => {
  const rows = [
    chapter("背景", "问题来自订单系统。"),
    chapter("结果", "减少扫描次数。", true),
    chapter("验证", "检查索引。", true),
    chapter("例子", "例如，查询已支付的订单。"),
    chapter("边界", "仅当有索引。"),
    chapter("补充", "前提是数据可比。"),
  ];
  const short = readingPlan(rows, "结论。", 30);
  assert.deepEqual(short.indices, [1, 4]);
  const medium = readingPlan(rows, "结论。", 180);
  assert.deepEqual(medium.indices, [4, 5, 1, 2, 3, 0]);
  assert.deepEqual([...medium.sections], [[4, "limits"], [1, "points"], [3, "examples"], [0, "context"]]);
  const deep = readingPlan(rows, "结论。", 600);
  assert.deepEqual(deep.indices, [0, 1, 2, 3, 4, 5]);
  assert.equal(deep.sections.size, 0);
});

test("没有重点时可借助中英文例子和更正组织阅读，单组不加空标题", () => {
  const rows = [chapter("背景"), chapter("Correction: 30 ms"), chapter("對比組"), chapter("For instance")];
  const plan = readingPlan(rows, "结论", 180);
  assert.deepEqual(plan.indices, [1, 2, 3, 0]);
  assert.equal(plan.sections.get(2), "examples");
  assert.equal(readingPlan(rows.slice(0, 1), "", 180).sections.size, 0);
});

test("细读用完整目录约束原文，优先已有摘录，找不到相关字幕时留空", () => {
  const chapters = [
    { title: "调整联合索引", summary: "减少扫描行数", startSec: 0 },
    { title: "第二章", summary: "原有摘录", startSec: 60 },
    { title: "Query plan", summary: "Review the access type", startSec: 90 },
    { title: "结尾", summary: "独立话题", startSec: 120 },
  ];
  const quotes = [[], [{ quote: "原有摘录", timestampSeconds: 67 }, { quote: "另一条摘录", timestampSeconds: 68 }]];
  const lines = [
    { start: 0, text: "大家好" },
    { start: 6.8, text: "这个联合索引减少了扫描行数。" },
    { start: 60, text: "调整联合索引，减少扫描行数。" },
    { start: 70, text: "This query plan shows the access type." },
    { start: 93, text: "Review the access type in this plan." },
    { start: 125, text: "欢迎关注" },
  ];
  const excerpts = readingExcerpts(chapters, quotes, lines, true);
  assert.deepEqual(excerpts[0], { quote: lines[1]!.text, timestampSeconds: 6, source: "transcript" });
  assert.deepEqual(excerpts[1], { quote: "另一条摘录", timestampSeconds: 68, source: "quote" });
  assert.equal(excerpts[2]?.timestampSeconds, 93);
  assert.equal(excerpts[3], undefined);
  assert.deepEqual(readingExcerpts(chapters, quotes, lines, false).map((item) => item?.source), [undefined, "quote", undefined, undefined]);
  assert.ok(readingExcerpts(chapters, [], lines.slice().reverse(), true).every((item) => !item));
  assert.ok(readingExcerpts(chapters.slice().reverse(), [], lines, true).every((item) => !item));
});

test("超长原文不切半句，重复内容不挤占预算，也不跨越章节边界", () => {
  const topics = [{ title: "如何检查索引", summary: "检查索引的执行计划", startSec: 30 }, { title: "总结", summary: "", startSec: 60 }];
  const segments = [
    { start: 29, text: "如何检查索引？" },
    { start: 31, text: "检查索引的执行计划" },
    { start: 40, text: "检查索引".repeat(100) },
    { start: 60, text: "检查索引的方法" },
  ];
  assert.equal(readingExcerpts(topics, [], segments, true)[0], undefined);
});
