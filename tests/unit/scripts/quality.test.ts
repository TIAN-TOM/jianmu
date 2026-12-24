import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { readingLead, readingPlan } from "../../../src/pages/sidepanel/reading-time.ts";
import { matchFacts, measure } from "../../quality/measure.ts";
import { compare, runSuite, totals } from "../../quality/suite.ts";
import type { Sample } from "../../quality/samples.ts";

const [example] = JSON.parse(readFileSync(new URL("../../fixtures/quality-example.json", import.meta.url), "utf8")) as [Sample];

test("质量基线：正常、长片和错误对照分开核对，不能靠总分掩盖漏项", async () => {
  const result = await runSuite();
  assert.equal(result.rows.length, 63);
  for (const track of ["short", "long", "fault"]) {
    const rows = result.rows.filter(row => row.track === track);
    const stats = totals(rows);
    assert.equal(rows.length, 21);
    assert.equal(stats.requests?.calls, track === "long" ? 147 : 42);
    assert.ok(stats.requests!.inputChars <= (track === "long" ? 1187558 : 102874));
    assert.equal(stats.material, 63);
    assert.ok(stats.matched >= (track === "long" ? 19 : 21));
    for (const r of rows) {
      assert.equal(r.requests?.calls, track === "long" ? 7 : 2);
      assert.equal(r.usage, null);
      assert.equal(r.review, null);
      assert.equal(r.hits.wrong.length, track === "fault" ? 1 : 0);
      if (track === "fault") {
        assert.deepEqual(r.hits.wrong, ["result"]);
        continue;
      }
      assert.equal(r.hits.covered.length, 2, r.id);
      assert.equal(r.quantityWarning, false);
      let previous: number[] = [];
      for (const v of r.views) {
        assert.equal(v.hits.covered.length, 3, r.id);
        assert.equal(v.hits.wrong.length, 0, r.id);
        assert.ok(!v.over && previous.every(i => v.indices.includes(i)), r.id);
        previous = v.indices;
      }
    }
    if (track === "fault") assert.ok(stats.warnings >= 8);
    else assert.ok(stats.views[0]!.seconds <= 218);
  }
});

test("标注支持同义短语、错误优先和独立人工核对，不能把 120 当成 20", () => {
  const result = measure(example);
  assert.equal(result.completeness, 2 / 3);
  assert.equal(result.knownPrecision, 1);
  assert.equal(result.review?.correctPerMinute, 4);
  assert.equal(result.usage?.cost, 0.0118);
  assert.deepEqual(matchFacts(example.facts, "耗时20秒。耗时200秒。").wrong, ["speed"]);
  const facts = [{ id: "n", accept: ["20 ms"], reject: [] }];
  assert.deepEqual(matchFacts(facts, "120 ms").missed, ["n"]);
  assert.equal(measure({ ...example, summary: "", detail: "" }).knownPrecision, null);
  assert.throws(() => measure({ ...example, facts: [] }));
  assert.throws(() => measure({ ...example, chapters: [{ at: -2, title: "test", summary: "" }] }));
  assert.throws(() => measure({ ...example, usage: { ...example.usage!, inputTokens: -1 } }));
  assert.throws(() => measure({ ...example, review: { ...example.review!, correct: 4 } }));
});

test("对照时只接受相同任务和标注，回报遗漏、新错、费用和阅读退步", async () => {
  const baseline = await runSuite([example]);
  assert.deepEqual(compare(baseline, baseline).map(r => r.regression), [false]);
  const changed = await runSuite([{ ...example, summary: "耗时200秒。", usage: { ...example.usage!, calls: 3, inputTokens: 6000 } }]);
  const [row] = compare(baseline, changed);
  assert.ok(row?.regression && row.cost! > 0);
  assert.deepEqual(row.errors, ["speed"]);
  assert.throws(() => compare(baseline, { ...baseline, dataset: "other" }));
  await assert.rejects(runSuite([example, example]));
  await assert.rejects(runSuite([]));
});

test("结论和收获没有标点时，速览和评测保留同一条新信息", () => {
  const summary = "导出用时20秒";
  const detail = "先预热缓存";
  const chapters = [summary, detail, "保存到了桌面"].map((text, i) => ({
    at: i * 60, title: "章节" + i, summary: text, key: i !== 2, quote: "",
  }));
  const result = measure({ ...example, summary, detail, chapters, facts: [{ id: "location", accept: ["保存到了桌面"], reject: [] }] });
  const shown = readingPlan(chapters, readingLead(summary, detail), 30, example.title);
  assert.deepEqual(shown.indices, [2]);
  assert.deepEqual(result.views[0]?.indices, shown.indices);
  assert.deepEqual(result.views[0]?.hits.covered, ["location"]);
  assert.equal(readingLead(" 结论 ", "结论"), "结论");
  assert.equal(readingLead(" ", "收获"), "");
});

test("重点数相同也要分别发现漏选与误选，未标注的示范不作判断", async () => {
  const chapters = [true, false, null].map((label, i) => ({
    at: i * 60, title: "小节" + i, summary: "示例", key: i !== 1,
    ...(label === null ? {} : { expectedKey: label }),
  }));
  const baseline = await runSuite([{ ...example, chapters }]);
  const changed = await runSuite([{ ...example, chapters: chapters.map((c, i) => ({ ...c, key: i !== 0 })) }]);
  assert.deepEqual(changed.rows[0]?.highlights, { required: 1, excluded: 1, missed: [0], extra: [60] });
  const issues = compare(baseline, changed)[0]!.regressions;
  assert.ok(issues.includes("重点漏选") && issues.includes("重点误选"));
  const different = await runSuite([{ ...example, chapters: chapters.map(c => ({ ...c, expectedKey: true })) }]);
  assert.throws(() => compare(baseline, different));
});
