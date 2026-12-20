// 端口用真正的 PageApi 与可控的后台回复。每一轮确认都要绑定实际展示的版本、语言和段数。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCardLanguages } from "../../../src/pages/card/languages.ts";
import { createPageApi } from "../../../src/pages/shared/api.ts";
import { fakeRuntime } from "../../helpers/fake-runtime.ts";
import { SAMPLE_KEY as video, SAMPLE_VIDEO_KEY as other } from "../../helpers/sample-videos.ts";

const fingerprint = "one";
const start = { type: "translate.start", video, fingerprint };
const done = { type: "translate.done", state: "completed", totalBatches: 0, failedBatches: 0 };
const stored = { type: "translate.segments", fingerprint, stored: true, translated: { a: "保存的结果" } };
const available = { ...done, fingerprint, target: "en", pending: 2 };
const running = { type: "translate.started", task: { id: "one" }, transcript: { video, fingerprint }, target: "en", joined: false, pending: 2 };

function setup() {
  const fake = fakeRuntime();
  const model = createCardLanguages(createPageApi({ runtime: fake.runtime }), video);
  model.bind(fingerprint);
  const latest = () => {
    const port = fake.ports.at(-1);
    assert.ok(port);
    assert.equal(port.name, "translate");
    return port;
  };
  const offer = () => {
    model.choose("bilingual");
    latest().push(stored);
    latest().push(available);
    model.arm(true, 1000);
  };
  return { model, fake, latest, offer };
}

test("显示方式只查本机，译文和双语共用结果，不接收没有确认目标的半份回复", () => {
  const { model, fake, latest } = setup();
  assert.equal(fake.ports.length, 0);
  model.choose("translated");
  assert.deepEqual(latest().posted, [{ ...start, storedOnly: true }]);
  latest().push(stored);
  assert.deepEqual(model.translate.lines.value, {});
  model.choose("bilingual");
  model.arm(true);
  model.confirm(true);
  assert.equal(fake.ports.length, 1);
  latest().push({ ...available, pending: 0 });
  assert.deepEqual(model.translate.lines.value, stored.translated);
  assert.ok(latest().closedByPage);
  model.arm(true);
  assert.equal(model.armed.value, null);
  assert.equal(model.translate.progress.value.phase, "finished");
  model.choose("original");
  assert.equal(fake.ports.length, 1);
  assert.deepEqual(fake.sent, []);
});

test("读取后只能通过两次独立的真实点击开始，语种、段数与版本原样回传。播放位置只影响先后", () => {
  const { model, fake, latest } = setup();
  model.choose("translated");
  latest().push(available);
  model.arm(false, 0);
  model.confirm(true, 18, 600);
  model.arm(true, 1000);
  model.confirm(true, 18, 1010);
  model.confirm(false, 18, 2000);
  assert.equal(fake.ports.length, 1);
  model.confirm(true, 18.9, 2000);
  model.confirm(true, 19, 3000);
  assert.equal(fake.ports.length, 2);
  assert.deepEqual(latest().posted, [{ ...start, fromSec: 18, target: "en", pending: 2 }]);
  latest().push(stored);
  latest().push(running);
  const batch = { type: "translate.segments", fingerprint, translated: { b: "新结果" } };
  latest().push(batch);
  latest().push(batch);
  assert.deepEqual(model.translate.lines.value, { ...stored.translated, b: "新结果" });
  assert.equal(model.translate.progress.value.done, 1);
  model.choose("original");
  assert.equal(model.running()?.kind, "translate");
  model.translate.stop();
  model.translate.stop();
  assert.deepEqual(latest().posted.slice(1), [{ type: "translate.stop" }]);
  latest().push({ ...done, state: "canceled", totalBatches: 1 });
  assert.equal(model.running(), null);
  assert.equal(model.translate.lines.value.b, "新结果");
  assert.equal(model.translate.progress.value.phase, "stopped");
});

test("换显示、版本、过期或手动取消都会撤回确认，旧端口的结果不能串到下一版", () => {
  for (const action of ["switch", "expire", "version", "discard", "refresh", "clear"]) {
    const { offer, model, latest, fake } = setup();
    offer();
    assert.ok(model.armed.value);
    if (action === "switch") model.choose("translated");
    if (action === "version") model.bind("two");
    if (action === "discard") model.disarm();
    if (action === "refresh") model.check();
    if (action === "clear") model.bind(null);
    model.confirm(true, undefined, action === "expire" ? 31_001 : 2500);
    assert.equal(model.armed.value, null);
    assert.equal(fake.ports.length, action === "refresh" ? 2 : 1);
    if (action === "version" || action === "clear") {
      latest().push(stored);
      assert.deepEqual(model.translate.lines.value, {});
      assert.equal(model.mode.value, "original");
    }
  }
});

test("整理和翻译始终分开，确认只允许本来的用途。准备阶段也能停止", () => {
  const { model, latest, fake } = setup();
  model.choose("tidy");
  assert.deepEqual(latest().posted, [{ ...start, storedOnly: true, purpose: "tidy" }]);
  latest().push(available);
  assert.equal(model.tidy.progress.value.phase, "failed");
  model.check();
  latest().push({ ...available, target: "tidy" });
  model.arm(true, 100);
  model.confirm(true, 0, 600);
  assert.deepEqual(latest().posted, [{ ...start, target: "tidy", purpose: "tidy", pending: 2 }]);
  assert.equal(model.running()?.kind, "tidy");
  model.tidy.stop();
  latest().push({ ...running, target: "tidy" });
  assert.equal(model.tidy.progress.value.phase, "stopping");
  model.choose("translated");
  latest().push(available);
  model.arm(true);
  assert.equal(model.armed.value, null);
  model.bind(null);
  assert.ok(fake.ports.every((p) => p.closedByPage));
  assert.equal(model.running(), null);
});

test("接上另一个页面的翻译只能查看，不能取消发起者的任务", () => {
  const { model, latest } = setup();
  model.choose("bilingual");
  latest().push({ ...running, joined: true });
  assert.equal(model.running()?.progress.value.observing, true);
  model.translate.stop();
  assert.deepEqual(latest().posted, [{ ...start, storedOnly: true }]);
  latest().push({ ...done, totalBatches: 1, saveFailed: true });
  assert.ok(model.translate.progress.value.saveFailed);
});

test("拒绝、其他视频、指纹不符、段数增加、端口断开或语言变更都不自动重发", () => {
  for (const event of [
    { type: "port.error", code: "NOT_ENABLED" },
    { ...running, transcript: { video: other, fingerprint } },
    { ...running, transcript: { video, fingerprint: "other" } },
    { ...running, target: "zh" },
    { ...running, pending: 3 },
    { ...stored, fingerprint: "other" },
    { type: "translate.refused", failure: { code: "NO_AI_CONFIG", said: "不应出现在界面上" } },
    null,
  ]) {
    const { model, latest, fake, offer } = setup();
    offer();
    model.confirm(true, undefined, 1500);
    if (event) latest().push(event);
    else latest().drop();
    assert.equal(model.translate.progress.value.phase, "failed");
    assert.equal(JSON.stringify(model.translate.progress.value).includes("不应出现在界面上"), false);
    assert.equal(model.translate.lines.value.a, "保存的结果");
    model.arm(true);
    assert.equal(model.armed.value, null);
    assert.equal(fake.ports.length, 2);
  }
});

test("刷新后接上本标签页发起的任务，仍能停止。观察其他页面的任务不能停止", () => {
  for (const canStop of [true, false]) {
    const { model, latest } = setup();
    model.choose("bilingual");
    latest().push({ ...running, joined: true, canStop });
    assert.equal(model.running()?.progress.value.observing, !canStop);
    model.translate.stop();
    assert.equal(latest().posted.length, canStop ? 2 : 1);
  }
});

test("已处理但没有存下的段落留在本页。切回双语只为缺的段数请求确认，不重复支付", () => {
  const { model, latest, offer } = setup();
  offer();
  model.confirm(true, undefined, 1600);
  latest().push(stored);
  latest().push(running);
  latest().push({ type: "translate.segments", fingerprint, translated: { b: "没有存下" }, saveFailed: true });
  latest().push({ ...done, totalBatches: 2, failedBatches: 1, saveFailed: true });
  model.choose("original");
  model.choose("bilingual");
  latest().push(stored);
  latest().push(available);
  assert.equal(model.translate.lines.value.b, "没有存下");
  assert.equal(model.translate.progress.value.saveFailed, true);
  assert.equal(model.translate.quote.value?.pending, 1);
  model.arm(true, 2000);
  model.confirm(true, undefined, 2600);
  assert.deepEqual(latest().posted, [{ ...start, target: "en", pending: 1, retained: ["b"] }]);
  latest().push(stored);
  latest().push({ ...running, pending: 1 });
  latest().push({ type: "translate.segments", fingerprint, translated: { c: "接下来的一句" } });
  latest().push({ ...done, totalBatches: 1 });
  assert.deepEqual(model.translate.lines.value, { ...stored.translated, b: "没有存下", c: "接下来的一句" });
  assert.equal(model.translate.progress.value.saveFailed, true);
  model.check();
  latest().push({ ...stored, translated: { ...stored.translated, b: "已经存好", c: "接下来的一句" } });
  latest().push({ ...available, pending: 0 });
  assert.equal(model.translate.progress.value.saveFailed, false);
  assert.equal(model.translate.quote.value, null);
  assert.equal(model.translate.lines.value.b, "已经存好");
});

test("整理结果和目标语言分别保留。断线后不追发，清空或切换字幕时移除临时副本", () => {
  for (const target of ["en", "tidy"]) {
    const { model, latest, fake } = setup();
    const operation = target === "tidy" ? model.tidy : model.translate;
    const mode = target === "tidy" ? "tidy" : "translated";
    model.choose(mode);
    latest().push({ ...available, pending: 1, target });
    model.arm(true, 1000);
    model.confirm(true, undefined, 1550);
    latest().push({ ...running, target, pending: 1 });
    latest().push({ type: "translate.segments", fingerprint, translated: { a: "只有这一份" } });
    latest().push({ ...done, saveFailed: true });
    model.choose("original");
    model.choose(mode);
    latest().drop();
    assert.ok(operation.progress.value.saveFailed);
    assert.equal(operation.lines.value.a, "只有这一份");
    assert.equal(fake.ports.length, 3);
    if (target === "en") {
      model.check();
      latest().push({ ...available, pending: 1, target: "zh" });
      assert.deepEqual(operation.lines.value, {});
      assert.equal(operation.quote.value?.pending, 1);
    }
    model.check();
    latest().push({ ...available, pending: 1, target });
    assert.equal(operation.quote.value, null);
    assert.equal(operation.lines.value.a, "只有这一份");
    assert.ok(operation.progress.value.saveFailed);
    model.bind(null);
    model.bind(fingerprint);
    model.choose(mode);
    latest().push({ ...available, pending: 1, target });
    assert.deepEqual(operation.lines.value, {});
    assert.ok(!operation.progress.value.saveFailed);
    assert.ok(operation.quote.peek());
  }
});
