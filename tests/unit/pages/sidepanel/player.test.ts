// 侧边栏的播放器指令：换了视频后第一次问没连上时，页面可能还在加载，隔一会儿再问几次；连上了就不再追问，换了视频旧的重问作废。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoKey } from "../../../../src/core/video-ref.ts";
import { createPlayer, POLL_MS, RECONNECT_MS } from "../../../../src/pages/sidepanel/player.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { until } from "../../../helpers/wait-until.ts";

const VIDEO = "youtube:jmSample0001" as VideoKey;
const OTHER = "youtube:jmSample0002" as VideoKey;

function setup(connectAfter: number) {
  let asks = 0;
  const pending: { run: () => void; ms: number }[] = [];
  const player = createPlayer({
    tabs: {
      async sendMessage() {
        asks += 1;
        if (asks <= connectAfter) throw new Error("Could not establish connection");
        return { ok: true, value: { status: "paused", atSec: 3, durationSec: 100 } };
      },
    },
    later: (run, ms) => void pending.push({ run, ms }),
  });
  return { player, pending, asks: () => asks };
}

test("暂停时仍轮询，只在位置或播放状态变化时通知订阅方", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let asks = 0;
  let state = { status: "paused", atSec: 42 };
  const player = createPlayer({
    tabs: {
      async sendMessage() {
        asks++;
        return { ok: true, value: { ...state, durationSec: 100 } };
      },
    },
  });
  const seen: unknown[] = [];
  const stop = player.position.subscribe((value) => seen.push(value));
  player.setPolling(true);
  player.watch(7, VIDEO);
  await nextTurn();
  for (const [status, atSec] of [["paused", 42], ["playing", 42], ["playing", 42.25], ["ad", 0], ["paused", 42.25]] as const) {
    state = { status, atSec };
    t.mock.timers.tick(POLL_MS);
    await nextTurn();
  }
  player.stop();
  stop();
  assert.equal(asks, 6);
  assert.deepEqual(seen, [
    null,
    { video: VIDEO, status: "paused", atSec: 42 },
    { video: VIDEO, status: "playing", atSec: 42 },
    { video: VIDEO, status: "playing", atSec: 42.25 },
    { video: VIDEO, status: "paused", atSec: 42.25 },
  ]);
});

test("第一次问没连上：隔 1、2、4、8 秒再问，连上了就停", async () => {
  const { player, pending, asks } = setup(2);
  player.watch(7, VIDEO);
  assert.ok(await until(() => player.connected.value === false));
  assert.equal(player.suggestReload.value, false, "页面可能还在加载，先等一次重连");
  assert.deepEqual(pending.map(({ ms }) => ms), [RECONNECT_MS[0]]);
  pending.shift()?.run();
  assert.ok(await until(() => pending.length === 1));
  assert.equal(player.suggestReload.value, true, "重连仍失败才提示刷新");
  assert.equal(pending[0]?.ms, RECONNECT_MS[1]);
  pending.shift()?.run();
  assert.ok(await until(() => player.connected.value === true));
  assert.equal(player.suggestReload.value, false);
  assert.equal(asks(), 3);
  assert.equal(pending.length, 0, "连上了不再追问");
  player.stop();
});

test("主动跳转时发现未连接立即提示刷新，切换视频后不沿用旧提示", async () => {
  const { player, pending } = setup(Number.POSITIVE_INFINITY);
  player.watch(7, VIDEO);
  assert.ok(await until(() => pending.length === 1));
  const reply = await player.send(7, "player.seek", { video: VIDEO, atSec: 1 });
  assert.deepEqual(reply, { ok: false, code: "UNREACHABLE" });
  assert.equal(player.suggestReload.value, true);
  player.watch(7, OTHER);
  await nextTurn();
  assert.equal(player.suggestReload.value, false);
  player.stop();
});

test("一直连不上：问完这几次就停；换了视频以后旧的重问作废", async () => {
  const { player, pending, asks } = setup(Number.POSITIVE_INFINITY);
  player.watch(7, VIDEO);
  for (const ms of RECONNECT_MS) {
    assert.ok(await until(() => pending.length === 1));
    assert.equal(pending[0]?.ms, ms);
    pending.shift()?.run();
  }
  assert.ok(await until(() => asks() === RECONNECT_MS.length + 1));
  assert.equal(pending.length, 0);

  player.watch(7, OTHER);
  assert.ok(await until(() => pending.length === 1));
  const stale = pending.shift();
  player.watch(8, VIDEO);
  // 新视频自己问过一次、排上了自己的重问以后，再让旧的那次到点。
  assert.ok(await until(() => pending.length === 1));
  const before = asks();
  stale?.run();
  await nextTurn();
  assert.equal(asks(), before, "作废的重问不再发");
  player.stop();
});

test("跳转后立即记笔记取新时间，不等待下一次字幕轮询", async () => {
  let atSec = 15;
  const player = createPlayer({ tabs: { async sendMessage() {
    return { ok: true, value: { status: "playing", atSec, durationSec: 99 } };
  } } });
  player.watch(7, VIDEO);
  await until(() => player.position.peek()?.atSec === 15);
  atSec = 41.25;
  assert.equal(await player.positionForNote(7, VIDEO), 41.25);
  assert.equal(await player.positionForNote(8, VIDEO), null);
  assert.equal(await player.positionForNote(7, OTHER), null);
  player.stop();
});

test("记笔记期间切走再返回、广告、播放失败或失联，都不能用过期位置", async () => {
  let state: unknown = { status: "paused", atSec: 5, durationSec: 100 };
  const player = createPlayer({ tabs: { async sendMessage() {
    if (state === null) throw new Error("disconnected");
    return { ok: true, value: state };
  } } });
  player.watch(7, VIDEO);
  await nextTurn();
  const pending = player.positionForNote(7, VIDEO);
  player.watch(7, OTHER);
  player.watch(7, VIDEO);
  assert.equal(await pending, null);
  for (state of [{ status:"ad" }, { status:"paused",atSec:0,durationSec:0 }, null])
    assert.equal(await player.positionForNote(7, VIDEO), null);
  player.stop();
});

test("同一标签页切换视频后，上一条迟到的回复不能使新页面提前可读", async () => {
  const old = deferred();
  let calls = 0;
  const player = createPlayer({
    tabs: { sendMessage: () => ++calls === 1 ? old.promise.then(() => ({ ok: true, value: { status: "paused", atSec: 1, durationSec: 20 } })) : Promise.resolve(undefined) },
    later: () => undefined,
  });
  player.watch(7, VIDEO);
  player.watch(7, OTHER);
  await nextTurn();
  old.resolve();
  await nextTurn();
  assert.equal(player.connected.value, false);
  player.stop();
});

test("重连用尽后，同一视频重新加载完成会重新探测，晚到的其他页事件不探测", async () => {
  const { player, pending, asks } = setup(RECONNECT_MS.length + 1);
  player.watch(7, VIDEO);
  for (const _ of RECONNECT_MS) {
    assert.ok(await until(() => pending.length === 1));
    pending.shift()?.run();
  }
  await nextTurn();
  assert.equal(player.connected.peek(), false);
  player.pageLoaded(8, VIDEO);
  player.pageLoaded(7, OTHER);
  assert.equal(asks(), RECONNECT_MS.length + 1);
  player.pageLoaded(7, VIDEO);
  assert.ok(await until(() => player.connected.peek() === true));
  player.stop();
});
