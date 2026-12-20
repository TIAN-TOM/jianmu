import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STORAGE_KEY,
  emptyState,
  findItem,
  normalizeState,
  withList,
  withOfficial,
  type OfficialRecord,
  type TriageItem,
} from "../../../../src/core/triage/state.ts";
import { videoKey, type VideoKey } from "../../../../src/core/video-ref.ts";

const keyOf = (name: string): VideoKey =>
  videoKey({ platform: "bilibili", videoId: `BV1Sample${name.padStart(3, "0")}` });

const item = (name: string): TriageItem => ({
  videoKey: keyOf(name),
  title: `标题 ${name}`,
  ownerName: "UP 主",
  duration: 600,
  progress: 0,
  finished: false,
  pageCount: 1,
  available: true,
});

const OK = (summary = "官方总摘要"): OfficialRecord => ({
  status: "ok",
  summary,
  outline: [{ title: "第一段", timestamp: 0, points: [] }],
});

test("存储键以 jianmu_ 开头", () => {
  assert.equal(STORAGE_KEY, "jianmu_triage");
});

test("换一份列表时，不在新列表里的视频连同官方总结一起清掉", () => {
  const old = withList(emptyState(), { items: [item("A"), item("GON")], fetchedAt: 2 });
  const before = withOfficial(withOfficial(old, keyOf("A"), OK()), keyOf("GON"), { status: "none" });
  const after = withList(before, { items: [item("A"), item("B")], count: 2, fetchedAt: 9 });
  assert.deepEqual(Object.keys(after.official), [keyOf("A")]);
  assert.deepEqual(after.list?.items.map((video) => video.videoKey), [keyOf("A"), keyOf("B")]);
  assert.equal(after.list?.fetchedAt, 9);
  assert.equal(findItem(after, keyOf("B"))?.videoKey, keyOf("B"));
  assert.equal(findItem(after, keyOf("GON")), null);
});

test("同一编号换过媒体、作者不一致或已不可用：旧总结不跟进新列表，观看进度变化不影响", () => {
  const old = { ...item("A"), mediaVersion: "v1", paidChecked: true, channel: { platform: "bilibili" as const, channelId: "123" } };
  const before = withOfficial(withList(emptyState(), { items: [old], fetchedAt: 2 }), old.videoKey, OK());
  const updated = (next: TriageItem) => withList(before, { items: [next], fetchedAt: 3 }).official[old.videoKey];
  assert.deepEqual(updated({ ...old, progress: 42 }), OK());
  assert.equal(updated({ ...old, mediaVersion: "v2" }), undefined);
  assert.equal(updated({ ...old, channel: { platform: "bilibili", channelId: "222" } }), undefined);
  assert.equal(updated({ ...old, available: false }), undefined);
  assert.equal(updated({ ...old, paidChecked: false }), undefined);
  assert.equal(updated(item("A")), undefined);
  assert.deepEqual(before.official[old.videoKey], OK(), "不改传入的旧快照");
});

test("存储读出来是坏的也能用：缺字段、类型不对都回到空状态", () => {
  assert.deepEqual(normalizeState(null), emptyState());
  assert.deepEqual(normalizeState("坏数据"), emptyState());
  const state = normalizeState({
    list: { items: [item("A"), null, { title: "没有视频键" }] },
    official: { [keyOf("A")]: OK(), [keyOf("B")]: "坏记录" },
  });
  assert.deepEqual(state.list?.items.map((video) => video.videoKey), [keyOf("A")]);
  assert.deepEqual(Object.keys(state.official), [keyOf("A")]);
});

test("缺作者编号的中间列表不能把甲的总结转给乙；同一 MID 的昵称变化不作冲突", () => {
  const unknown = { ...item("A"), mediaVersion: "7003", paidChecked: true };
  const first = { ...unknown, channel: { platform: "bilibili" as const, channelId: "101" } };
  const second = { ...first, channel: { ...first.channel, channelId: "202" } };
  const initial = withOfficial(withList(emptyState(), { items: [first] }), first.videoKey, OK());
  assert.deepEqual(withList(initial, { items: [{ ...first, ownerName: "新名字" }] }).official[first.videoKey], OK());
  const missing = withList(initial, { items: [unknown] });
  assert.deepEqual(withList(missing, { items: [second] }).official, {});
});
