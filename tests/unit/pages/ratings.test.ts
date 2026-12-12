import assert from "node:assert/strict";
import { test } from "node:test";
import { createPageApi } from "../../../src/pages/shared/api.ts";
import { createRatingState } from "../../../src/pages/shared/ratings.ts";
import { deferred, nextTurn } from "../../helpers/deferred.ts";
import { fakeRuntime } from "../../helpers/fake-runtime.ts";
import { SAMPLE_VIDEO_KEY as video } from "../../helpers/sample-videos.ts";

const target = { video, tabId: 12, kind: "course" } as const;
const answer = (stars: number | null) => ({ ok: true, value: { stars, adjustment: 0, channelMatch: false, kindMatch: false } });

function setup() {
  const fake = fakeRuntime();
  const api = createPageApi({ runtime: fake.runtime, sleep: async () => {} });
  const model = createRatingState(api, target);
  return { fake, model };
}

test("换视频或清除全部数据，读写的迟到回复都不能重新显示之前的评分", async () => {
  for (const cleanup of ["stop", "clear"]) {
    const { fake, model } = setup();
    const pause = deferred();
    fake.reply("ratings.get", () => pause.promise.then(() => answer(5)));
    const stop = model.start();
    if (cleanup === "stop") stop();
    else fake.broadcast({ type: "data.cleared", scope: "all" });
    pause.resolve();
    await nextTurn();
    assert.equal(model.view.value, null);
    if (cleanup === "clear") stop();
    fake.broadcast({ type: "ratings.changed" });
    assert.equal(fake.attempts("ratings.get"), 1);
  }
});

test("刷新信号不带评分或视频，两个读取逆序到达只用后一个", async () => {
  const { fake, model } = setup();
  const slow = deferred();
  fake.reply("ratings.get", (_, attempt) => attempt === 1 ? slow.promise.then(() => answer(4)) : answer(1));
  const stop = model.start();
  fake.broadcast({ type: "ratings.changed", video, stars: 2 });
  assert.equal(fake.attempts("ratings.get"), 1);
  fake.broadcast({ type: "ratings.changed" });
  await nextTurn();
  assert.equal(model.view.value?.stars, 1);
  slow.resolve();
  await nextTurn();
  assert.equal(model.view.value?.stars, 1);
  stop();
});

test("连点不重复写，写入期间另一个页面清空，随后读回最新记录。消息不含视频内容", async () => {
  const { fake, model } = setup();
  const slow = deferred();
  fake.reply("ratings.get", () => answer(null));
  fake.reply("ratings.set", () => slow.promise.then(() => answer(5)));
  const stop = model.start();
  await nextTurn();
  const first = model.rate(5);
  await model.rate(5);
  fake.broadcast({ type: "ratings.changed" });
  assert.deepEqual(fake.sent, [
    { type: "ratings.get", req: target },
    { type: "ratings.set", req: { ...target, stars: 5 } },
  ]);
  slow.resolve();
  await first;
  await nextTurn();
  assert.equal(fake.attempts("ratings.get"), 2);
  assert.equal(model.view.value?.stars, null);
  stop();
});

test("写满或会话中断时提示未保存，不伪造成功或自动重发。会话就绪后可重试", async () => {
  const { fake, model } = setup();
  fake.reply("ratings.get", (_, attempt) => attempt === 1 ? { ok: false, code: "SESSION_NOT_FOUND" } : answer(2));
  fake.reply("ratings.set", () => ({ ok: false, code: "STORAGE_FULL" }));
  const stop = model.start();
  await nextTurn();
  assert.equal(model.failure.value, "read");
  fake.broadcast({ type: "session.changed", tabId: 12, session: { video } });
  await nextTurn();
  assert.equal(model.failure.value, null);
  await model.rate(4);
  assert.equal(model.failure.value, "write");
  assert.equal(model.view.value?.stars, 2);
  assert.equal(fake.attempts("ratings.set"), 1);
  stop();
});
