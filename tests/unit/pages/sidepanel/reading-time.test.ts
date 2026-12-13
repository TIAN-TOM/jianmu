import assert from "node:assert/strict";
import { test } from "node:test";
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
