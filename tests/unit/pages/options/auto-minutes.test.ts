// 设置页「打开就出结论」的分钟数：填的数被规整时就地说改成了多少、为什么，正常值不说。
import assert from "node:assert/strict";
import { test } from "node:test";
import { autoMinutesHint, settleAutoMinutes } from "../../../../src/pages/options/auto-minutes.ts";
import { AUTO_OVERVIEW_MINUTES } from "../../../../src/shared/settings-schema.ts";

const { min, max } = AUTO_OVERVIEW_MINUTES;

test("范围说明取设置结构里的上下限，并说清 0 是什么意思", () => {
  assert.equal(autoMinutesHint("zh"), `请输入 ${min} 至 ${max} 的整数。填 0 表示不限制视频时长。`);
});

test("超过上限：存上限，说最多多少", () => {
  assert.deepEqual(settleAutoMinutes("99999", "zh"), { minutes: max, note: `最多 ${max} 分钟，已改成 ${max}。` });
});

test("低于下限：存下限，说最少多少", () => {
  assert.deepEqual(settleAutoMinutes("-5", "zh"), { minutes: min, note: `最少 ${min} 分钟，已改成 ${min}。` });
});

test("选英文时说明和提示是英文", () => {
  assert.equal(autoMinutesHint("en"), `Enter a whole number from ${min} to ${max}. Enter 0 to remove the minimum length.`);
  assert.deepEqual(settleAutoMinutes("99999", "en"), { minutes: max, note: `The maximum is ${max} minutes, so it's been set to ${max}.` });
});

test("带小数：四舍五入成整数，说只能填整数", () => {
  assert.deepEqual(settleAutoMinutes("2.5", "zh"), { minutes: 3, note: "只能填整数，已改成 3。" });
  assert.deepEqual(settleAutoMinutes("7.2", "zh"), { minutes: 7, note: "只能填整数，已改成 7。" });
});

test("又超范围又带小数：按范围说", () => {
  assert.deepEqual(settleAutoMinutes("200.5", "zh"), { minutes: max, note: `最多 ${max} 分钟，已改成 ${max}。` });
});

test("0 和正常值照存，不提示", () => {
  assert.deepEqual(settleAutoMinutes("0", "zh"), { minutes: 0, note: null });
  assert.deepEqual(settleAutoMinutes("25", "zh"), { minutes: 25, note: null });
  assert.deepEqual(settleAutoMinutes(String(max), "zh"), { minutes: max, note: null });
  assert.deepEqual(settleAutoMinutes(" 30 ", "zh"), { minutes: 30, note: null });
});

test("清空或填不成数：填回原来的数，不存也不提示", () => {
  assert.equal(settleAutoMinutes("", "zh"), null);
  assert.equal(settleAutoMinutes("   ", "zh"), null);
  assert.equal(settleAutoMinutes("abc", "zh"), null);
});
