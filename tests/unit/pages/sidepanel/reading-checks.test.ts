import assert from "node:assert/strict";
import { test } from "node:test";
import { chapterChecks, contrastingChapter, missingPercent } from "../../../../src/pages/sidepanel/reading-checks.ts";
import { readingPlan } from "../../../../src/pages/sidepanel/reading-time.ts";

const chapters = [
  { startSec: 1, title: "样本", summary: "约 35 万人" },
  { startSec: 8, title: "增幅", summary: "增加 3 个百分点" },
];
const lines = [
  { start: 0, text: "35 万人" }, { start: 1.1, text: "35 million people" },
  { start: 8, text: "35 万人，增加 3%" },
];

test("只核对完整同源字幕，后章和开头不能替前章背书，缺少对应量纲时不猜", () => {
  assert.deepEqual(chapterChecks(chapters, lines, true), [
    { claim: "35 万人", source: "35 million people" },
    { claim: "3 个百分点", source: "3%" },
  ]);
  assert.deepEqual(chapterChecks(chapters, lines, false), []);
  assert.deepEqual(chapterChecks(chapters, [...lines].reverse(), true), []);
  assert.deepEqual(chapterChecks([...chapters].reverse(), lines, true), []);
  assert.deepEqual(chapterChecks(chapters, [{ start: 2, text: "35 million kg" }], true), [undefined, undefined]);
  assert.equal(chapterChecks(chapters, [{ start: 2, text: "35 million people and 350,000 people" }], true)[0], undefined);
});

test("两项耗时即使数值都在字幕中也有可能指错对象，旧字幕切开的前导零不能变成整秒", () => {
  const pair = [{ startSec: 0, title: "运行", summary: "甲 0.004 秒，乙 8 秒" }];
  const segments = [{ start: 1, text: "8 seconds and 0." }, { start: 3, text: "004 seconds" }];
  assert.deepEqual(chapterChecks(pair, segments, true), ["timings"]);
  assert.deepEqual(chapterChecks(pair, [{ start: 1, text: "8 seconds" }], true), [undefined]);
});

test("章节与摘要重复了无出处的百分比时，直接查原字幕，跳过旧字幕和官方提纲", () => {
  const analysis = { chapters: [{ timestampSeconds: 0, summary: "快了 75%" }], verdict: { summary: "快了 75%" } };
  assert.equal(missingPercent(analysis, lines, true), "75%");
  assert.equal(missingPercent(analysis, lines, false), "");
  assert.equal(missingPercent(analysis, [{ start: 1, text: "75 percent" }], true), "");
  const decimal = { verdict: { summary: "一项系数为 0.4，每增加 1%，对应减少 0.4%。" } };
  assert.equal(missingPercent(decimal, [{ start: 2, text: "coefficient 0.4, per 1 percent" }], true), "");
  assert.equal(missingPercent({ verdict: { summary: "提升了 0.4%" } }, [{ start: 2, text: "0.4 seconds" }], true), "0.4%");
  assert.equal(missingPercent({ ...analysis, verdict: { ...analysis.verdict, source: "official" } }, lines, true), "");
});

test("短档优先保留与结论相关的条件，待核数字在细读里保留提示", () => {
  const rows = [
    { title: "时间", summary: "运行 0.004 秒", key: true, quote: "", notice: "请核实" },
    { title: "说明", summary: "如果录音断开则重连", key: false, quote: "" },
    { title: "范围", summary: "只有本地缓存启用才减少请求", key: false, quote: "" },
    { title: "结论", summary: "缓存可省去重复查询", key: true, quote: "" },
  ];
  const plan = (time: 30 | 180 | 600) => readingPlan(rows, "本地缓存能减少请求", time);
  assert.deepEqual([...plan(30).selected], [3, 2]);
  assert.ok(!plan(180).selected.has(0));
  assert.ok(plan(600).selected.has(0));
});

test("三分钟档给相关前提留位置，同时保留课程的原理和例证", () => {
  const chapter = (title: string, summary: string, key = false) => ({ title, summary, key, quote: "" });
  const rows = [
    chapter("核心结果", "批量导入减少等待。" + "甲".repeat(85), true),
    chapter("应用范围", "只有批量导入相同结构的数据才可合并处理。" + "乙".repeat(60)),
    chapter("处理原理", "每批只提交一次。" + "丙".repeat(60)),
    chapter("实验记录", "对照两种提交方式。" + "丁".repeat(60)),
    ...Array.from({ length: 12 }, (_, i) => chapter("无关条件" + i, "若未开始则等待。" + "戊".repeat(60) + i)),
  ];
  const lead = "批量导入能减少等待。";
  assert.ok(!readingPlan(rows, lead, 30).selected.has(1));
  const medium = readingPlan(rows, lead, 180, "数据库公开课");
  assert.ok([0, 1, 2, 3].every(i => medium.selected.has(i)));
  assert.equal(medium.sections.get(1), "limits");
});

test("同一对象和动作在结论与章名里肯否相反时可回看，其他对象、问句和推测不报", () => {
  const compare = (summary: string, title: string) => contrastingChapter({
    verdict: { summary }, chapters: [{ title, timestampSeconds: 27 }],
  });
  assert.equal(compare("缓存预热可以消除请求延迟。", "缓存预热无法消除请求延迟")?.at, 27);
  assert.equal(compare("快取無法消除請求延遲", "快取可以消除請求延遲")?.at, 27);
  assert.equal(compare("Caching can prevent duplicate reads.", "Caching cannot prevent duplicate reads")?.at, 27);
  assert.equal(compare("缓存可以消除请求延迟", "索引不能消除请求延迟"), undefined);
  assert.equal(compare("缓存可以消除请求延迟", "缓存不能减少网络流量"), undefined);
  assert.equal(compare("缓存可能消除请求延迟", "缓存不能消除请求延迟"), undefined);
  assert.equal(compare("缓存是否可以消除请求延迟", "缓存不能消除请求延迟"), undefined);
  assert.equal(compare("Caching can prevent duplicate reads.", "Caching can prevent duplicate reads"), undefined);
});

test("核对完整对象，不把相同的动作开头当成同一件事", () => {
  const compare = (summary: string, title: string, detail = "") => contrastingChapter({
    verdict: { summary }, chapters: [{ title, summary: detail, timestampSeconds: 10 }],
  });
  assert.equal(compare("缓存可以减少网络延迟。", "缓存不能减少网络流量"), undefined);
  assert.equal(compare("Caching can prevent duplicate reads.", "Caching cannot prevent duplicate writes."), undefined);
  assert.equal(compare("本地缓存可以减少网络流量", "远端缓存不能减少网络流量"), undefined);
  assert.equal(compare("缓存可以减少网络延迟", "缓存不能减少网络延迟")?.kind, "contrast");
  assert.equal(compare("本地缓存可以减少网络延迟", "本地缓存无法减少网络延迟峰值",
    "需要同时调整连接池才能减少网络延迟。")?.kind, "condition");
});

test("摘要分写两个百分数时，字幕里共享百分号的区间也能对上", () => {
  const analysis = { verdict: { summary: "效率为 12% 到 24%" } };
  for (const text of ["12-24%", "12%-24%", "12 – 24 percent", "12 to 24%", "１２～２４％", "12至24%", "12到24%"]) {
    assert.equal(missingPercent(analysis, [{ start: 1, text }], true), "", text);
  }
  const claim = (summary: string, text: string) => missingPercent({ verdict: { summary } }, [{ start: 1, text }], true);
  assert.equal(claim("12.5% 到 24.2%", "12.5—24.2%"), "");
  assert.equal(claim("12% 到 25%", "12-24%"), "25%");
  assert.equal(claim("18%", "12-24%"), "18%");
  assert.equal(claim("24%", "12-24 percentage points"), "24%");
  assert.equal(claim("12%", "12 至 24 秒"), "12%");
  assert.equal(claim("-24%", "12%-24%"), "-24%");
  assert.equal(claim("-24%", "-36% to -24%"), "");
  assert.equal(claim("12%", "v2.12-24%"), "12%");
});
