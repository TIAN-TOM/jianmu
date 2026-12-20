import assert from "node:assert/strict";
import { test } from "node:test";
import { describe } from "../../../../src/core/errors.ts";
import { keyText } from "../../../../src/pages/shared/key-text.ts";
import { panelTextOf } from "../../../../src/pages/sidepanel/text.ts";
import { createToastClock, toastDuration } from "../../../../src/pages/sidepanel/toast.ts";

function setup(text = "已复制", action = false) {
  let at = 0;
  let closed = 0;
  const timers = new Map<() => void, number>();
  const clock = createToastClock(text, action, () => closed++, {
    now: () => at,
    after(ms, run) {
      timers.set(run, at + ms);
      return () => void timers.delete(run);
    },
  });
  const pass = (ms: number) => {
    at += ms;
    for (const [run, due] of [...timers]) {
      if (due <= at) {
        timers.delete(run);
        run();
      }
    }
  };
  return { clock, pass, timers, closed: () => closed };
}

test("短提示仍留四秒，带操作至少六秒，中等长度按字数延长", () => {
  for (const language of ["zh", "zh-Hant", "en"] as const) {
    const text = panelTextOf(language);
    assert.equal(toastDuration(text.copied, false), 4000);
    assert.equal(toastDuration(text.notes.deleted, false), 4000);
    assert.equal(toastDuration(text.transcript.imported("e".repeat(196) + ".srt"), false), null);
    assert.equal(toastDuration(text.remembered("A".repeat(300), true), true), null);
    assert.equal(toastDuration("OK", true), 6000);
    assert.equal(toastDuration(describe("BACKGROUND_DROPPED", undefined, language), false), null);
    assert.equal(toastDuration(describe("BACKGROUND_UNREACHABLE", undefined, language), false), null);
  }
  assert.equal(toastDuration(keyText("en").failed, true), 6300);
  assert.equal(toastDuration("字".repeat(45), false), 10_000);
  assert.equal(toastDuration("字".repeat(46), false), null);
  assert.equal(toastDuration("word ".repeat(30), false), 10_000);
  assert.equal(toastDuration("word ".repeat(31), false), null);
  assert.equal(toastDuration("word ".repeat(10) + "字幕", false), 4400);
});

test("只扣除能看到且未在操作的时间，离开时至少还留两秒", () => {
  const { clock, pass, timers, closed } = setup();
  pass(60_000);
  assert.equal(timers.size, 0);
  clock.setCounting(true);
  pass(1000);
  clock.setCounting(false);
  pass(60_000);
  clock.setCounting(true);
  pass(2999);
  assert.equal(closed(), 0);
  clock.setCounting(false);
  clock.setCounting(false);
  clock.setCounting(true);
  pass(1999);
  clock.setCounting(true);
  assert.equal(closed(), 0);
  pass(1);
  assert.equal(closed(), 1);
  clock.setCounting(true);
  assert.equal(timers.size, 0);
});

test("有按钮的短提示倒计时不会被旧回调提前结束，关闭后不再计时", () => {
  const { clock, pass, timers, closed } = setup("Done", true);
  clock.setCounting(true);
  const [stale] = timers.keys();
  assert.ok(stale);
  pass(5999);
  clock.setCounting(false);
  clock.setCounting(true);
  stale();
  assert.equal(closed(), 0);
  assert.equal(timers.size, 1);
  clock.dismiss();
  clock.dismiss();
  assert.equal(closed(), 1);
  assert.equal(timers.size, 0);
});

test("长提示不自动收起。实际出现滚动后，即使后来变宽也不会再倒计时", () => {
  for (const text of ["示例", describe("BACKGROUND_DROPPED", undefined, "en")]) {
    const { clock, pass, timers, closed } = setup(text);
    clock.setCounting(true);
    assert.equal(timers.size, text === "示例" ? 1 : 0);
    clock.keep();
    clock.setCounting(false);
    clock.setCounting(true);
    pass(60_000);
    assert.equal(timers.size, 0);
    assert.equal(closed(), 0);
    clock.dismiss();
    assert.equal(closed(), 1);
  }
});

test("消息替换或所属视频离开后，先前的关闭按钮和定时器都失效", () => {
  const { clock, timers, closed } = setup();
  clock.setCounting(true);
  const [late] = timers.keys();
  assert.ok(late);
  clock.stop();
  late();
  clock.dismiss();
  clock.setCounting(true);
  assert.equal(timers.size, 0);
  assert.equal(closed(), 0);
});
