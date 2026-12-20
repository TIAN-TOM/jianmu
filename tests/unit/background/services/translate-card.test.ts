// 卡片任务只处理当前的本机快照。用真实的任务队列和译文仓储控制读、登记、写入三处的先后顺序。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CardTranslation } from "../../../../src/background/services/translate-input.ts";
import { ok, type ErrorCode } from "../../../../src/core/errors.ts";
import type { TranscriptView } from "../../../../src/shared/messages/transcript.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { cue, echo, page, transcriptView, translateHarness, VIDEO, type TranslateHarness } from "../../../helpers/translate-service.ts";

const input = () => transcriptView([cue(0, "第一句"), cue(10, "第二句")], "zh-CN");

function cardFor(h: TranslateHarness, view: TranscriptView, overrides: Partial<CardTranslation> = {}) {
  let problem: ErrorCode | null = null;
  let admits = 0;
  const card: CardTranslation = {
    pending: view.transcript.segments.length,
    tabId: 7,
    snapshot: async () => ok({ view, target: "en" as const, generation: 0 }),
    current: () => !problem,
    check: async () => problem,
    invalidate: (reason) => { problem = reason; },
    admit: () => { admits++; return true; },
    ...overrides,
  };
  const listener = { ...page("test-card"), card };
  const start = (storedOnly = false) => h.service.start(VIDEO, { origin: "card", listener, tabId: 7, storedOnly });
  return { listener, start, admissions: () => admits };
}

test("卡片可以复用旧版中没变化的段，仅读取不顺带改写本机译文", async () => {
  const original = await input();
  const h = translateHarness(original);
  await h.translate();
  assert.equal(h.requests(), 1);
  const updated = await transcriptView([cue(0, "第一句"), cue(10, "第二句已变")]);
  h.show(updated);
  const { listener, start, admissions } = cardFor(h, updated);
  await start(true);
  assert.equal(admissions(), 0);
  assert.equal(listener.of("translate.done")[0]?.pending, 1);
  assert.deepEqual(Object.keys(listener.translated()), ["s0"]);
  assert.equal(h.requests(), 1);
  assert.equal((await h.store.all()).length, 1);
  assert.equal(await h.store.find(updated.transcript.ref, "en"), null, "只读不新建记录");
});

test("无法读取已经付费的批次时拒绝计费，不能按全空重新发一遍", async () => {
  const view = await input();
  for (const read of ["find", "byVideo"]) {
    const h = translateHarness(view, {
      wrapDriver: (driver) => ({
        ...driver,
        ...(read === "find" ? { get: async () => { throw new Error("不可读"); } } :
          { getAllByIndex: async () => { throw new Error("不可读"); } }),
      }),
    });
    const { listener, start, admissions } = cardFor(h, view);
    await start();
    assert.equal(listener.of("translate.refused")[0]?.failure.code, "BACKGROUND_FAILED");
    assert.equal(h.requests(), 0);
    assert.equal(admissions(), 0);
    assert.deepEqual(h.tasks.list(), []);
  }
});

test("经过任务登记的异步准备后，卡片停止或离开都不能再消耗限频或发出请求", async (t) => {
  for (const action of ["stop", "leave", "navigate"]) {
    const view = await input();
    const h = translateHarness(view);
    const { listener, start, admissions } = cardFor(h, view);
    const waiting = deferred();
    const resume = deferred();
    const register = h.tasks.register.bind(h.tasks);
    t.mock.method(h.tasks, "register", async (...args: Parameters<typeof register>) => {
      waiting.resolve();
      await resume.promise;
      return register(...args);
    });
    const pending = start();
    await waiting.promise;
    if (action === "navigate") h.service.tabChanged(7, null);
    else if (action === "leave") h.service.leave(listener.id);
    else h.service.stop(listener.id);
    resume.resolve();
    await pending;
    assert.equal(admissions(), 0);
    assert.equal(h.requests(), 0);
    assert.deepEqual(h.tasks.list(), []);
  }
});

test("卡片在登记期间接到其他任务，排队时点停止也不能取消原任务", async (t) => {
  const view = await input();
  const first = deferred();
  const h = translateHarness(view, { reply: async (req) => { await first.promise; return echo()(req); } });
  const panel = page("origin");
  const owner = h.translate(panel);
  assert.ok(await h.requested(1));
  const waiting = deferred();
  const resume = deferred();
  const register = h.tasks.register.bind(h.tasks);
  t.mock.method(h.tasks, "register", async (...args: Parameters<typeof register>) => {
    const result = await register(...args);
    waiting.resolve();
    await resume.promise;
    return result;
  });
  const observer = cardFor(h, view);
  const attached = observer.start();
  await waiting.promise;
  h.service.stop(observer.listener.id);
  resume.resolve();
  await attached;
  h.service.stop(observer.listener.id);
  assert.equal(observer.admissions(), 0);
  assert.equal(observer.listener.of("translate.done")[0]?.state, "canceled");
  assert.equal(h.tasks.list()[0]?.state, "running");
  first.resolve();
  await owner;
  assert.equal(panel.of("translate.done")[0]?.state, "completed");
  assert.equal(h.requests(), 1);
});

test("已经登记后再换代，发送前的检查不依赖界面端口仍然连着", async (t) => {
  const view = await input();
  const h = translateHarness(view);
  const { listener, start } = cardFor(h, view);
  const wait = deferred();
  const begin = deferred();
  const register = h.tasks.register.bind(h.tasks);
  t.mock.method(h.tasks, "register", async (...args: Parameters<typeof register>) => {
    const result = await register(...args);
    begin.resolve();
    await wait.promise;
    return result;
  });
  const pending = start();
  await begin.promise;
  h.bumpGeneration();
  wait.resolve();
  await pending;
  assert.equal(h.requests(), 0);
  assert.equal(listener.of("translate.segments").length, 0);
  assert.deepEqual(await h.store.all(), []);
});

test("等待写入期间换字幕，已经返回的批次也不写入或推给卡片", async () => {
  const view = await input();
  const begin = deferred();
  const wait = deferred();
  let reads = 0;
  const h = translateHarness(view, {
    wrapDriver: (driver) => ({
      ...driver,
      async get(key) {
        if (++reads === 2) {
          begin.resolve();
          await wait.promise;
        }
        return driver.get(key);
      },
    }),
  });
  const { listener, start } = cardFor(h, view);
  const pending = start();
  await begin.promise;
  h.bumpGeneration();
  wait.resolve();
  await pending;
  await nextTurn();
  assert.equal(h.requests(), 1);
  assert.deepEqual(await h.store.all(), []);
  assert.equal(listener.of("translate.segments").length, 0);
});

test("侧边栏接上同一份卡片翻译的瞬间离开其标签页，不能取消发起标签页的任务", async (t) => {
  for (const action of ["leave-tab", "stop"]) {
    const view = await input();
    const hold = deferred();
    const registering = deferred();
    const proceed = deferred();
    const h = translateHarness(view, { reply: async (req) => { await hold.promise; return echo()(req); } });
    const card = cardFor(h, view);
    const active = card.start();
    assert.ok(await h.requested(1));
    const register = h.tasks.register.bind(h.tasks);
    t.mock.method(h.tasks, "register", async (...args: Parameters<typeof register>) => {
      const result = await register(...args);
      registering.resolve();
      await proceed.promise;
      return result;
    });
    const panel = page("observing-panel");
    const attaching = h.service.start(VIDEO, { origin: "user", listener: panel, tabId: 11 });
    await registering.promise;
    if (action === "leave-tab") h.service.tabChanged(11, null);
    else h.service.stop(panel.id);
    proceed.resolve();
    await attaching;
    hold.resolve();
    await active;
    assert.equal(card.listener.of("translate.done").at(-1)?.state, "completed", action);
    assert.equal(panel.of("translate.done").at(-1)?.state, "canceled", action);
    assert.deepEqual(panel.translated(), {});
    assert.equal(h.requests(), 1);
  }
});

test("本来就是英文的短句可以原样保存，下一次补译不再计费", async () => {
  const view = await transcriptView([cue(0, "OK")], "zh-CN");
  const h = translateHarness(view, { reply: echo("") });
  const card = cardFor(h, view);
  await card.start();
  await card.start();
  assert.equal(card.listener.of("translate.done").at(-1)?.pending, 0);
  assert.equal(h.requests(), 1);
});
