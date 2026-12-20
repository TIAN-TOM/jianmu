// 章节列表的重点规则、章节小标题。
import assert from "node:assert/strict";
import { test } from "node:test";
import { sharedTextOf } from "../../../../../src/pages/shared/text.ts";
import { chapterHeading, chapterMatches, keyDuration, keyFlags, keyStartSet } from "../../../../../src/pages/shared/ui/chapters.ts";

test("重点时长带原片单位，区别于时间点和阅读时间，不把不足一分钟的片段四舍五入", () => {
  const zh = sharedTextOf("zh").chapters;
  const hant = sharedTextOf("zh-Hant").chapters;
  const en = sharedTextOf("en").chapters;
  assert.equal(zh.watchTime(0, 55), "原片 55 秒");
  assert.equal(zh.watchTime(18, 13), "原片 18分13秒");
  assert.equal(zh.watchTime(60, 0), "原片 60 分钟");
  assert.equal(hant.watchTime(2, 0), "原片 2 分鐘");
  assert.equal(en.watchTime(0, 1), "1s of video");
  assert.equal(en.watchTime(1, 0), "1m of video");
  assert.equal(en.watchTime(18, 13), "18m 13s of video");
});

test("标题和摘要都能命中，保留原下标和原文字，搜索不改变目录", () => {
  const chapters = [{ title: "简介" }, { title: "SQL 讲堂" }, { title: "补充", summary: "İstanbul 的 Sql 示例" }];
  assert.equal(chapterMatches(chapters, "  "), null);
  const hits = chapterMatches(chapters, " sql ");
  assert.equal(hits?.[0], null);
  assert.equal(hits?.[1]?.title.find((part) => part.hit)?.text, "SQL");
  assert.equal(hits?.[2]?.summary.find((part) => part.hit)?.text, "Sql");
  assert.equal(chapters[2]?.summary, "İstanbul 的 Sql 示例");
  assert.deepEqual(chapterMatches(chapters, "[.]*"), [null, null, null]);
});

test("有重点时小标题写重点几章，没有重点时只写章节数", () => {
  assert.equal(chapterHeading(6, 2, "zh"), "共 6 章，2 章是重点");
  assert.equal(chapterHeading(6, 0, "zh"), "共 6 章");
  assert.equal(chapterHeading(1, 1, "en"), "1 chapter");
  assert.equal(chapterHeading(6, 6, "zh"), "共 6 章");
});

test("重点按整秒匹配，每一章对应一个标记；没有字段、空数组、坏值都按没有重点", () => {
  const chapters = [{ startSec: 0 }, { startSec: 95 }, { startSec: 240 }];
  assert.deepEqual(keyFlags(chapters, [0, 240]), [true, false, true]);
  assert.deepEqual(keyFlags(chapters, [96]), [false, false, false]);
  assert.deepEqual(keyFlags(chapters, undefined), [false, false, false]);
  assert.deepEqual(keyFlags(chapters, []), [false, false, false]);
  const junk = [Number.NaN, -1, "95", null] as unknown as number[];
  assert.deepEqual([...keyStartSet(junk)], []);
});

test("重点合计按原章节的边界算，非重点的片段不算进去", () => {
  const chapters = [{ startSec: 0 }, { startSec: 20 }, { startSec: 70 }, { startSec: 100 }];
  assert.equal(keyDuration(chapters, [true, false, true, false], undefined), 50);
  assert.equal(keyDuration(chapters, [false, true, false, true], 180), 130);
  assert.equal(keyDuration([{ startSec: 9, endSec: 19 }, { startSec: 25 }], [true, false], null), 10);
  assert.equal(keyDuration([{ startSec: 0.7 }, { startSec: 5.3 }, { startSec: 8 }], [true, false, true], 10.6)?.toFixed(1), "7.2");
});

test("无重点、结尾未知、乱序、重叠或越界时不报合计时长", () => {
  const chapters = [{ startSec: 0 }, { startSec: 50 }];
  assert.equal(keyDuration(chapters, [], 60), null);
  assert.equal(keyDuration(chapters, [false, true], null), null);
  assert.equal(keyDuration(chapters, [true, false], 30), null);
  for (const startSec of [-2, 0, NaN, Infinity]) {
    assert.equal(keyDuration([{ startSec: 0 }, { startSec }], [false, true], 60), null);
  }
  assert.equal(keyDuration([{ startSec: 0, endSec: 22 }, { startSec: 20 }], [true, true], 60), null);
  assert.equal(keyDuration([{ startSec: 30, endSec: 70 }], [true], 60), null);
});

test("章节起点带小数时按整秒对：结论里记的是舍去小数的秒数", () => {
  const chapters = [{ startSec: 0 }, { startSec: 95.6 }, { startSec: 240.2 }];
  assert.deepEqual(keyFlags(chapters, [95]), [false, true, false]);
  assert.deepEqual(keyFlags(chapters, [96, 241]), [false, false, false], "不往上取整，也不猜最近的");
});
