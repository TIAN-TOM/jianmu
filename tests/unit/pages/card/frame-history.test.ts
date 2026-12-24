// 卡片中的画面解释：只有用户确认后才发送。换片、收起或清空时，旧的请求和广播不能重新显示内容。
import assert from "node:assert/strict";
import { test } from "node:test";
import { fail, ok } from "../../../../src/core/errors.ts";
import { createCardFrameHistory } from "../../../../src/pages/card/frame-history.ts";
import { CONFIRM_ARM_MS } from "../../../../src/pages/card/model.ts";
import { createPageApi } from "../../../../src/pages/shared/api.ts";
import type { CardFrameEntry } from "../../../../src/shared/messages/frame.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { BROWSER_ERRORS, fakeRuntime } from "../../../helpers/fake-runtime.ts";
import { manualTimers } from "../../../helpers/manual-timers.ts";
import { SAMPLE_KEY as VIDEO, SAMPLE_VIDEO_KEY as OTHER } from "../../../helpers/sample-videos.ts";

const NOW = 1_000;
const done: CardFrameEntry = {
  id: "answer", state: "done", phase: "finished", canStop: false, expiresAt: NOW + 30_000, atSec: 4, explanation: "横轴是时间。",
};
const running: CardFrameEntry = { id: "active", state: "running", phase: "checking", expiresAt: NOW + 31_000, canStop: true };

function setup() {
  const runtime = fakeRuntime();
  const api = createPageApi({ runtime: runtime.runtime, sleep: async () => undefined });
  const timers = manualTimers(NOW);
  let entries: readonly CardFrameEntry[] = [];
  let visible = true;
  runtime.reply("frame.cardRecent", () => ok({ video: VIDEO, entries }));
  runtime.reply("frame.cardExplain", () => {
    entries = [running, ...entries];
    return ok({ video: VIDEO, entry: running });
  });
  runtime.reply("frame.cardCancel", () => {
    entries = [{ ...running, canStop: false, state: "failed", phase: "finished", error: "TASK_CANCELED" }];
    return ok({});
  });
  const history = createCardFrameHistory({
    api, video: VIDEO, visible: () => visible, now: timers.now,
    after(ms, run) {
      const handle = timers.setTimeout(run, ms);
      return () => timers.clearTimeout(handle);
    },
  });
  return {
    runtime, timers, history, state: () => history.state.peek(),
    changed: () => runtime.broadcast({ type: "frame.changed", tabId: 3 }),
    entries: (rows: readonly CardFrameEntry[]) => { entries = rows; },
    visible: (value: boolean) => { visible = value; },
  };
}

test("收起时不读不发；展开只读本片，确认按钮防连点，脚本点击、后台和未就绪都不发送", async () => {
  const h = setup();
  h.changed();
  await h.history.send(true, true);
  assert.deepEqual(h.runtime.sent.slice(), []);
  h.history.watch();
  await nextTurn();
  h.timers.advance(CONFIRM_ARM_MS);
  await h.history.send(true, true);
  assert.equal(h.state().armed, false, "只看历史不会进入发送确认");
  h.history.prepare();
  await nextTurn();
  assert.deepEqual(h.runtime.sent.slice(), [{ type: "frame.cardRecent", req: { video: VIDEO } }]);
  h.timers.advance(CONFIRM_ARM_MS - 1);
  assert.equal(h.state().armed, false);
  await h.history.send(true, true);
  h.timers.advance(1);
  assert.equal(h.state().armed, true);
  await h.history.send(false, true);
  await h.history.send(true, null);
  await h.history.send(true, false);
  h.visible(false);
  await h.history.send(true, true);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 0);
  h.visible(true);
  await Promise.all([h.history.send(true, true), h.history.send(true, true)]);
  await nextTurn();
  assert.equal(h.runtime.attempts("frame.cardExplain"), 1);
  assert.deepEqual(h.runtime.sent.find(({ type }) => type === "frame.cardExplain")?.req, { video: VIDEO });
  assert.equal(h.state().entries[0]?.canStop, true);
  h.timers.advance(CONFIRM_ARM_MS);
  await h.history.send(true, true);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 1, "正在解释时不能另起一次");
  h.history.close();
  assert.equal(h.timers.pending(), 0);
});

test("后台广播更新进度和结果；主动停止只传当前视频和自己的记录编号，连点不多发", async () => {
  const h = setup();
  h.entries([{ ...running, canStop: false }]);
  h.history.prepare();
  await nextTurn();
  await h.history.cancel(true, running.id);
  h.entries([running]);
  h.changed();
  await nextTurn();
  await h.history.cancel(false, running.id);
  await h.history.cancel(true, "unknown");
  assert.equal(h.runtime.attempts("frame.cardCancel"), 0);
  await Promise.all([h.history.cancel(true, running.id), h.history.cancel(true, running.id)]);
  await nextTurn();
  assert.deepEqual(h.runtime.sent.filter(({ type }) => type === "frame.cardCancel"), [{
    type: "frame.cardCancel", req: { video: VIDEO, id: running.id },
  }]);
  assert.equal(h.state().entries[0]?.error, "TASK_CANCELED");
  assert.equal(h.state().stopping, null);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 0);
});

test("刚打开收到的旧记录迟到，不能覆盖随后广播读到的新记录；清空缓存同步撤下", async () => {
  const h = setup();
  const gate = deferred();
  h.runtime.reply("frame.cardRecent", async (_req, n) => {
    if (n === 1 || n === 3) await gate.promise;
    return ok({ video: VIDEO, entries: n === 2 ? [done] : [running] });
  });
  h.history.prepare();
  h.changed();
  await nextTurn();
  assert.deepEqual(h.state().entries, [done]);
  h.changed();
  h.runtime.broadcast({ type: "data.cleared", scope: "cache" });
  gate.resolve();
  await nextTurn();
  assert.deepEqual(h.state().entries, []);
  assert.equal(h.state().open, false);
  assert.equal(h.timers.pending(), 0);
  h.changed();
  assert.equal(h.runtime.attempts("frame.cardRecent"), 3);
});

test("切走、撤销同意或停用本网站后，迟到的确认回复不再回显或触发读取", async () => {
  for (const event of [null, { type: "activation.changed", confirmed: false }, { type: "site.changed", platform: "bilibili", enabled: false }]) {
    const h = setup(), gate = deferred();
    h.runtime.reply("frame.cardExplain", async () => {
      await gate.promise;
      return ok({ video: VIDEO, entry: running });
    });
    h.history.prepare();
    h.runtime.broadcast({ type: "site.changed", platform: "youtube", enabled: false });
    await nextTurn();
    h.timers.advance(CONFIRM_ARM_MS);
    const pending = h.history.send(true, true);
    assert.equal(h.state().sending, true);
    if (event) h.runtime.broadcast(event);
    else h.history.close();
    gate.resolve();
    await pending;
    h.changed();
    assert.equal(h.state().open, false);
    assert.deepEqual(h.state().entries, []);
    assert.equal(h.runtime.attempts("frame.cardRecent"), 1);
    assert.equal(h.timers.pending(), 0);
  }
});

test("错片回复不展示也不会发新请求；手动重试只读历史，网络断开后不重发付费操作", async () => {
  const h = setup();
  h.runtime.reply("frame.cardRecent", (_req, n) => ok({ video: n === 1 ? OTHER : VIDEO, entries: [done] }));
  h.runtime.reply("frame.cardExplain", () => { throw new Error(BROWSER_ERRORS.portClosed); });
  h.history.prepare();
  h.timers.advance(CONFIRM_ARM_MS);
  await nextTurn();
  assert.deepEqual(h.state().entries, []);
  assert.equal(h.state().readError, "VIDEO_CHANGED");
  await h.history.send(true, true);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 0);
  await h.history.reload();
  assert.deepEqual(h.state().entries, [done]);
  await h.history.send(true, true);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 0, "重试读历史后立刻连点不会变成发送画面");
  h.timers.advance(CONFIRM_ARM_MS);
  await h.history.send(true, true);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 1);
  assert.equal(h.state().actionError, "BACKGROUND_DROPPED");
  assert.equal(h.runtime.attempts("options.open"), 0);
});

test("发送回复还没回来时收起又展开，不会再发送一次，也不会接受上次打开时的迟到结果", async () => {
  const h = setup(), gate = deferred();
  h.runtime.reply("frame.cardExplain", async () => {
    await gate.promise;
    return ok({ video: VIDEO, entry: running });
  });
  h.history.prepare();
  await nextTurn();
  h.timers.advance(CONFIRM_ARM_MS);
  const sending = h.history.send(true, true);
  h.history.close();
  h.history.prepare();
  await nextTurn();
  h.timers.advance(CONFIRM_ARM_MS);
  assert.equal(h.state().sending, true);
  const second = h.history.send(true, true);
  gate.resolve();
  await Promise.all([sending, second]);
  await nextTurn();
  assert.equal(h.runtime.attempts("frame.cardExplain"), 1);
  assert.equal(h.state().sending, false);
  assert.deepEqual(h.state().entries, []);
});

test("确认途中断线，后台已经开始处理，重读到进度后不再把断线当作发送失败", async () => {
  const h = setup();
  h.runtime.reply("frame.cardExplain", () => {
    h.entries([running]);
    throw new Error(BROWSER_ERRORS.portClosed);
  });
  h.history.prepare();
  await nextTurn();
  h.timers.advance(CONFIRM_ARM_MS);
  await h.history.send(true, true);
  await nextTurn();
  assert.deepEqual(h.state().entries, [running]);
  assert.equal(h.state().actionError, null);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 1);
});

test("超过有效期就收起对应记录；其他记录保持原顺序，不额外读取", async () => {
  const h = setup();
  h.entries([done, { ...done, id: "older", expiresAt: NOW + 100 }, { ...done, id: "expired", expiresAt: NOW - 1 }]);
  h.history.prepare();
  await nextTurn();
  assert.deepEqual(h.state().entries.map(({ id }) => id), [done.id, "older"]);
  h.timers.advance(100);
  assert.deepEqual(h.state().entries, [done]);
  h.timers.advance(30_000);
  assert.deepEqual(h.state().entries, []);
  assert.equal(h.runtime.attempts("frame.cardRecent"), 1);
  assert.equal(h.timers.pending(), 0);
});

test("读历史遇到后台拒绝或限频，保留错误码，不把服务原话和标签页信息给页面", async () => {
  const h = setup();
  h.runtime.reply("frame.cardExplain", () => fail("FRAME_RATE_LIMITED", "服务原话"));
  h.history.prepare();
  h.timers.advance(CONFIRM_ARM_MS);
  await nextTurn();
  await h.history.send(true, true);
  assert.equal(h.state().actionError, "FRAME_RATE_LIMITED");
  h.entries([done]);
  h.changed();
  await nextTurn();
  h.runtime.reply("frame.cardRecent", () => fail("NOT_ENABLED", "原始详情"));
  h.changed();
  await nextTurn();
  assert.deepEqual(h.state().entries, []);
  assert.equal(h.state().readError, "NOT_ENABLED");
  assert.doesNotMatch(JSON.stringify(h.state()), /服务原话|原始详情|tabId/);
});

test("丢了完成广播，下一次核对只重读历史，不重新解释", async () => {
  const h = setup();
  h.entries([running]);
  h.history.prepare();
  await nextTurn();
  h.entries([done]);
  h.timers.advance(10_000);
  await nextTurn();
  assert.deepEqual(h.state().entries, [done]);
  assert.equal(h.runtime.attempts("frame.cardExplain"), 0);
  h.history.close();
  assert.equal(h.timers.pending(), 0);
});

test("等待很久后停止或完成，原来停止按钮的位置也不会因连点立即再次发送", async () => {
  for (const stopped of [true, false]) {
    const h = setup();
    h.entries([running]);
    h.history.prepare();
    await nextTurn();
    h.timers.advance(2_000);
    if (stopped) await h.history.cancel(true, running.id);
    else {
      h.entries([done]);
      h.changed();
      await nextTurn();
    }
    assert.equal(h.state().armed, false);
    await h.history.send(true, true);
    assert.equal(h.runtime.attempts("frame.cardExplain"), 0);
    h.timers.advance(CONFIRM_ARM_MS);
    assert.equal(h.state().armed, true);
    h.history.close();
  }
});
