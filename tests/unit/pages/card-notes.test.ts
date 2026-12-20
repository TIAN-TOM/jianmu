// 播放页只取当前视频的笔记。草稿、播放时间、分页和导出各有自己的失效边界。
import assert from "node:assert/strict";
import { test } from "node:test";
import { videoKey, type VideoKey } from "../../../src/core/video-ref.ts";
import { createCardNotes, readAllCardNotes } from "../../../src/pages/card/notes-pane-model.ts";
import { notesPaneText } from "../../../src/pages/card/notes-pane-text.ts";
import { createPageApi } from "../../../src/pages/shared/api.ts";
import { setUiLanguage } from "../../../src/pages/shared/ui-lang.ts";
import { NOTE_TEXT_MAX, type NoteItemView, type NoteListView } from "../../../src/shared/messages/notes.ts";
import { deferred, nextTurn } from "../../helpers/deferred.ts";
import { fakeRuntime } from "../../helpers/fake-runtime.ts";
import { until } from "../../helpers/wait-until.ts";

const video = videoKey({ platform: "bilibili", videoId: "BV1Sample001", segment: 1 });
const other = videoKey({ platform: "bilibili", videoId: "BV1Sample001", segment: 2 });
const note = (id: string, atSec: number, owner: VideoKey = video): NoteItemView => ({
  id, atSec, video: owner, kind: "note", origin: "user", text: "笔记 " + id, url: "", createdAt: 1, updatedAt: 1,
  snapshot: { title: "本机样例", author: "" },
});
const page = (notes: readonly NoteItemView[], options: Partial<NoteListView> = {}) =>
  ({ ok: true, value: { notes, snapshot: "original", ...options } });
const first = note("first", 3);
const second = note("second", 19);
const after: [number, string] = [3, "first"];

function setup(position: () => Promise<number | null> = async () => 17.75) {
  const fake = fakeRuntime();
  fake.reply("notes.list", () => page([first, second]));
  const api = createPageApi({ runtime: fake.runtime, sleep: async () => undefined });
  const model = createCardNotes({ api, video, position });
  const stop = model.start();
  const state = () => model.state.peek();
  return { fake, api, model, state, stop };
}

test("打开笔记才读取，收起后不刷新。重新挂载保留手写内容和原来的时间", async () => {
  let calls = 0;
  const { fake, model, state, stop } = setup(async () => { calls++; return 19.9; });
  assert.equal(fake.sent.length, 0);
  await model.setActive(true);
  assert.equal(calls, 0);
  model.input("第一笔");
  model.input("第一笔继续");
  await nextTurn();
  assert.deepEqual(state().draft, { text: "第一笔继续", atSec: 19 });
  await model.setActive(false);
  fake.broadcast({ type: "notes.changed", video, id: first.id });
  assert.equal(fake.attempts("notes.list"), 1);
  assert.equal(await model.save(), false);
  await model.setActive(true);
  assert.equal(fake.attempts("notes.list"), 2);
  assert.equal(calls, 1);
  assert.deepEqual(state().draft, { text: "第一笔继续", atSec: 19 });
  stop();
  fake.broadcast({ type: "notes.changed", video });
  assert.equal(fake.sent.length, 2);
  assert.equal(state().draft.text, "");
});

test("读不到时间不猜片头，时间为零却可以保存。手写只发本片正文，不请求模型", async () => {
  let seconds: number | null = null;
  const { fake, model, state } = setup(async () => seconds);
  await model.setActive(true);
  model.input(" 我写的第一句 ");
  await nextTurn();
  assert.equal(state().notice, "noTime");
  assert.equal(await model.save(), false);
  seconds = 0;
  await model.capture();
  fake.reply("notes.save", () => ({ ok: true, value: { note: note("new", 0) } }));
  assert.equal(await model.save(), true);
  assert.equal(state().draft.text, "");
  assert.deepEqual(fake.sent.filter(({ type }) => type !== "notes.list"), [
    { type: "notes.save", req: { video, text: "我写的第一句", atSec: 0 } },
  ]);
});

test("放弃后迟到的播放时间不能覆盖下一条摘录。相同摘录只接收一次", async () => {
  const wait = deferred();
  const { model, state } = setup(async () => { await wait.promise; return 45; });
  await model.setActive(true);
  model.input("原文");
  const quote = { text: "从字幕带来的句子", atSec: 9.5, id: 1 };
  assert.equal(model.seed(quote), false);
  assert.equal(model.seed(quote), false);
  assert.equal(state().waiting, 1);
  model.cancel();
  wait.resolve();
  await nextTurn();
  assert.deepEqual(state().draft, { text: quote.text, atSec: 9 });
  assert.equal(state().waiting, 0);
  assert.equal(state().timing, false);
});

test("还没写字就收到明确带时刻的摘录，不必等旧时间返回，也不会卡在一份空草稿后面", async () => {
  const pending = deferred();
  const { model, state } = setup(async () => { await pending.promise; return null; });
  await model.setActive(true);
  const timing = model.capture();
  const quote = { id: 4, text: "刚摘下的原文", atSec: 24 };
  assert.ok(model.seed(quote));
  pending.resolve();
  await timing;
  assert.deepEqual(state().draft, { text: quote.text, atSec: 24 });
  assert.equal(state().waiting, 0);
  assert.equal(state().timing, false);
  assert.equal(state().notice, undefined);
});

test("先写的草稿、临时修改的旧笔记和新摘录互不覆盖，修改带上原片编号", async () => {
  const { fake, model, state } = setup();
  await model.setActive(true);
  model.input("写到这里");
  await nextTurn();
  assert.equal(model.edit(note("other", 4, other)), false);
  assert.equal(model.edit(first), true);
  model.input("更新原来那条");
  assert.equal(model.seed({ id: 42, text: "新摘录", atSec: 8 }), false);
  assert.equal(state().waiting, 2);
  fake.reply("notes.update", () => ({ ok: true, value: { note: { ...first, text: "更新原来那条" } } }));
  assert.equal(await model.save(), true);
  assert.deepEqual(fake.sent.find((m) => m.type === "notes.update")?.req, { id: first.id, video, text: "更新原来那条" });
  assert.deepEqual(state().draft, { text: "写到这里", atSec: 17 });
  model.cancel();
  assert.deepEqual(state().draft, { text: "新摘录", atSec: 8 });
});

test("并发保存只发一次。收起期间保存完成，下次打开显示排队的摘录，旧种子不重放", async () => {
  const { fake, model, state } = setup();
  const pending = deferred();
  const quote = { id: 2, atSec: 42.2, text: "下一条" };
  fake.reply("notes.save", async () => {
    await pending.promise;
    return { ok: true, value: { note: first } };
  });
  await model.setActive(true);
  model.seed({ id: 1, atSec: first.atSec, text: first.text });
  const saving = model.save();
  assert.equal(await model.save(), false);
  assert.equal(model.seed(quote), false);
  await model.setActive(false);
  pending.resolve();
  assert.equal(await saving, true);
  assert.equal(fake.attempts("notes.save"), 1);
  assert.equal(fake.attempts("notes.list"), 1);
  await model.setActive(true);
  model.seed(quote);
  assert.deepEqual(state().draft, { text: "下一条", atSec: 42 });
  assert.equal(state().waiting, 0);
});

test("同一秒的其他正文不算保存成功，写满时也保留用户输入。过长的摘录不截断", async () => {
  const { fake, model, state } = setup();
  await model.setActive(true);
  model.seed({ id: 1, atSec: 3, text: "不同于原文" });
  fake.reply("notes.save", () => ({ ok: true, value: { note: first, duplicate: true } }));
  assert.equal(await model.save(), false);
  assert.equal(state().notice, "duplicate");
  assert.equal(state().draft.text, "不同于原文");
  fake.reply("notes.save", () => ({ ok: false, code: "STORAGE_FULL" }));
  assert.equal(await model.save(), false);
  assert.equal(state().notice, "STORAGE_FULL");
  assert.equal(state().draft.text, "不同于原文");
  model.input("  ");
  assert.equal(await model.save(), false);
  model.cancel();
  model.seed({ id: 2, atSec: 15, text: "长".repeat(NOTE_TEXT_MAX + 1) });
  assert.equal(await model.save(), false);
  assert.equal(fake.attempts("notes.save"), 2);
  assert.equal(state().draft.text.length, NOTE_TEXT_MAX + 1);
});

test("别人修改同一条时保留未提交文字但不覆盖，收到删除通知则移除编辑器和这一条", async () => {
  const { fake, model, state } = setup();
  await model.setActive(true);
  model.edit(first);
  model.input("我的修改");
  fake.broadcast({ type: "notes.changed", video: other, id: first.id });
  assert.equal(state().draft.stale, undefined);
  fake.broadcast({ type: "notes.changed", video, id: first.id });
  assert.equal(state().draft.text, "我的修改");
  assert.equal(state().draft.stale, true);
  assert.equal(await model.save(), false);
  assert.equal(fake.attempts("notes.update"), 0);
  fake.reply("notes.list", () => page([second]));
  fake.broadcast({ type: "notes.changed", video, id: first.id, deleted: true });
  assert.equal(state().draft.text, "");
  await nextTurn();
  assert.deepEqual(state().rows.notes, [second]);
});

test("单独清缓存保留笔记和草稿，清笔记或全部资料清空待办，还在返回的保存结果也作废", async () => {
  for (const scope of ["notes", "all"] as const) {
    const { fake, model, state } = setup();
    await model.setActive(true);
    const seed = { text: "待保存", atSec: 7, id: 1 };
    const queued = { text: "排队中", atSec: 8, id: 2 };
    model.seed(seed);
    model.seed(queued);
    fake.broadcast({ type: "data.cleared", scope: "cache" });
    await nextTurn();
    assert.equal(state().waiting, 1);
    assert.equal(state().draft.text, seed.text);
    assert.equal(state().rows.notes.length, 2);
    const pending = deferred();
    fake.reply("notes.save", async () => { await pending.promise; return { ok: true, value: { note: first } }; });
    const saving = model.save();
    await model.setActive(false);
    fake.reply("notes.list", () => page([]));
    if (scope === "notes") fake.broadcast({ type: "notes.changed", deleted: true });
    else fake.broadcast({ type: "data.cleared", scope });
    pending.resolve();
    assert.equal(await saving, false);
    await model.setActive(true);
    assert.equal(model.seed(queued), false);
    assert.equal(model.seed(seed), false, "较旧的摘录也不能在清理后重新出现");
    assert.equal(state().draft.text, "");
    assert.equal(state().waiting, 0);
    assert.deepEqual(state().rows.notes, []);
    assert.equal(state().notice, undefined);
  }
});

test("没有有效时间不能手动保存。快速重取时间只用最后一次结果，失败时保留文字", async () => {
  const slow = deferred();
  let calls = 0;
  const { model, state } = setup(async () => {
    switch (++calls) {
      case 1: await slow.promise; return 22;
      case 2: return 7;
      case 3: throw new Error("页面已关闭");
      default: return -1;
    }
  });
  await model.setActive(true);
  model.input("等时间");
  await model.capture();
  slow.resolve();
  await nextTurn();
  assert.equal(state().draft.atSec, 7);
  for (let i = 0; i < 2; i++) {
    await model.capture();
    assert.deepEqual(state().draft, { text: "等时间", atSec: null });
    assert.equal(state().notice, "noTime");
    assert.equal(await model.save(), false);
  }
});

test("退出视频时，之前请求的时间、读取结果和种子不能再进入新状态", async () => {
  const pending = deferred();
  const { model, state, stop } = setup(async () => { await pending.promise; return 77; });
  await model.setActive(true);
  model.input("暂时写到这里");
  stop();
  pending.resolve();
  await nextTurn();
  assert.equal(model.seed({ id: 77, atSec: 8, text: "旧摘录" }), false);
  assert.deepEqual(state().draft, { text: "", atSec: null });
  assert.deepEqual(state().rows.notes, []);
});

test("正在读的列表不能把刚清空的内容带回来", async () => {
  const { model, fake, state } = setup();
  const pending = deferred();
  fake.reply("notes.list", async () => { await pending.promise; return page([first]); });
  const reading = model.setActive(true);
  fake.broadcast({ type: "notes.changed", deleted: true });
  pending.resolve();
  await reading;
  assert.deepEqual(state().rows.notes, []);
  assert.equal(state().loading, false);
});

test("搜索跨过首个空页。重新搜索时迟到的旧结果不能覆盖新结果", async () => {
  const { model, fake, state } = setup();
  await model.setActive(true);
  const pending = deferred();
  fake.reply("notes.list", async (raw) => {
    const req = raw as { video: string; query?: string; after?: [number, string] };
    assert.equal(req.video, video);
    if (req.query === "旧的") {
      await pending.promise;
      return page([first]);
    }
    return req.after ? page([second]) : page([], { after });
  });
  model.search("旧的");
  assert.ok(await until(() => fake.attempts("notes.list") > 1));
  model.search("second");
  assert.ok(await until(() => !state().loading));
  pending.resolve();
  await nextTurn();
  assert.deepEqual(state().rows.notes, [second]);
  assert.deepEqual(fake.sent.at(-1)?.req, { video, query: "second", after });
});

test("学习稿从第一页读取全部本片笔记，按时间排序；真正的空列表与失败有别", async () => {
  const { api, fake } = setup();
  fake.reply("notes.list", (_req, n) => n === 1 ? page([second], { after }) : page([first]));
  assert.deepEqual(await readAllCardNotes(api, video, () => true), [first, second]);
  assert.deepEqual(fake.sent, [
    { type: "notes.list", req: { video } },
    { type: "notes.list", req: { video, after } },
  ]);
  fake.reply("notes.list", () => page([]));
  assert.deepEqual(await readAllCardNotes(api, video, () => true), []);
  assert.equal(await readAllCardNotes(api, video, () => false), null);
  assert.equal(fake.attempts("notes.list"), 3);
});

test("跨片、缺页、跳过坏记录、恢复未完成或游标不动时，都不能生成部分导出", async () => {
  const replies = [
    page([note("wrong", 5, other)]),
    page([second], { skipped: 1 }),
    page([second], { incomplete: true }),
    page([second], { snapshot: null }),
    page([second], { snapshot: "restored" }),
    page([second], { after }),
    { ok: false, code: "BACKGROUND_FAILED" },
  ];
  for (const reply of replies) {
    const { api, fake } = setup();
    fake.reply("notes.list", (_req, n) => n === 1 ? page([first], { after }) : reply);
    assert.equal(await readAllCardNotes(api, video, () => true), null);
    assert.equal(fake.attempts("notes.list"), 2);
  }
});

test("笔记页签从未打开，导出途中也能察觉本片变更、资料清空和切换视频；其他片的修改不影响", async () => {
  for (const event of ["other", "edited", "restored", "cleared", "switch"] as const) {
    const fake = fakeRuntime();
    const api = createPageApi({ runtime: fake.runtime });
    const pending = deferred();
    let live = true;
    fake.reply("notes.list", async () => { await pending.promise; return page([first]); });
    const reading = readAllCardNotes(api, video, () => live);
    if (event === "switch") live = false;
    else if (event === "cleared") fake.broadcast({ type: "data.cleared", scope: "cache" });
    else if (event === "restored") fake.broadcast({ type: "notes.changed" });
    else fake.broadcast({ type: "notes.changed", video: event === "other" ? other : video, id: "first" });
    pending.resolve();
    assert.deepEqual(await reading, event === "other" ? [first] : null);
    api.stop();
  }
});

test("列表搜索不限制导出内容，收起卡片或切换视频后不触发下载", async () => {
  const { fake, model, state, stop } = setup();
  await model.setActive(true);
  fake.reply("notes.list", (raw) => (raw as { query?: string }).query ? page([second]) : page([first, second]));
  model.search("second");
  assert.ok(await until(() => !state().loading));
  assert.deepEqual(state().rows.notes, [second]);
  const files: string[][] = [];
  const save = (notes: readonly NoteItemView[]): void => { files.push(notes.map((n) => n.id)); };
  await model.exportNotes(save);
  assert.deepEqual(files, [["first", "second"]]);
  for (const action of ["hide", "stop"]) {
    const pending = deferred();
    fake.reply("notes.list", async () => { await pending.promise; return page([second]); });
    const exporting = model.exportNotes(save);
    if (action === "hide") await model.setActive(false);
    else stop();
    pending.resolve();
    await exporting;
    assert.equal(files.length, 1);
    if (action === "hide") await model.setActive(true);
  }
});

test("导出期间收到变化，自动刷新列表不能把未导出的提示冲掉", async () => {
  for (const event of [{ type: "notes.changed", video, id: first.id }, { type: "data.cleared", scope: "cache" }]) {
    const { model, fake, state } = setup();
    await model.setActive(true);
    const pending = deferred();
    fake.reply("notes.list", async (_req, attempt) => {
      if (attempt === 2) await pending.promise;
      return page([first]);
    });
    const work = model.exportNotes(() => assert.fail("更新期间不能导出旧笔记"));
    fake.broadcast(event);
    pending.resolve();
    await work;
    await nextTurn();
    assert.equal(state().exporting, false);
    assert.equal(state().notice, "cannotExport");
    assert.deepEqual(state().rows.notes, [first]);
    await model.retry();
    assert.equal(state().notice, undefined);
  }
});

test("清空和取消编辑只弃掉当前一份，既不删除已存笔记，也不丢弃后面的草稿", async () => {
  const { model, fake, state } = setup();
  await model.setActive(true);
  model.seed({ id: 1, text: "先写的", atSec: 7 });
  model.seed({ id: 2, text: "后来摘的", atSec: 9 });
  assert.equal(model.edit(first), true);
  model.input("准备放弃的修改");
  model.cancel();
  assert.equal(state().draft.text, "先写的");
  assert.equal(state().waiting, 1);
  model.cancel();
  assert.deepEqual(state().draft, { text: "后来摘的", atSec: 9 });
  assert.deepEqual(state().rows.notes, [first, second]);
  assert.deepEqual(fake.sent, [{ type: "notes.list", req: { video } }]);
});

test("保存提示只属于刚保存的那一笔，旧提示到期不能抹掉新提示或报错", async () => {
  const { model, fake, state } = setup();
  await model.setActive(true);
  model.seed({ id: 1, text: first.text, atSec: first.atSec });
  model.seed({ id: 2, text: second.text, atSec: second.atSec });
  fake.reply("notes.save", (_req, n) => ({ ok: true, value: { note: n === 1 ? first : second } }));
  await model.save();
  assert.equal(state().draft.text, second.text);
  assert.equal(state().recentId, first.id);
  await model.save();
  model.dismissSaved(first.id);
  assert.equal(state().recentId, second.id);
  assert.equal(state().notice, "saved");
  model.dismissSaved(second.id);
  assert.equal(state().notice, undefined);
  assert.equal(state().recentId, undefined);
  model.edit(second);
  model.input("新内容");
  fake.reply("notes.update", () => ({ ok: true, value: { note: second } }));
  await model.save();
  assert.equal(state().notice, "updated");
  await model.capture();
  model.input("再写一条");
  fake.reply("notes.save", () => ({ ok: false, code: "STORAGE_FULL" }));
  await model.save();
  model.dismissSaved(second.id);
  assert.equal(state().notice, "STORAGE_FULL");
});

test("三种语言都能在读不到时间时指出同一个按钮名，英语区分一条和多条等待中的草稿", () => {
  for (const lang of ["zh", "zh-Hant", "en"] as const) {
    setUiLanguage(lang, "en");
    const t = notesPaneText();
    assert.ok(t.noTime.includes(t.pin));
    assert.ok(t.stale.includes(t.cancelEdit), "冲突提示引用当前语言的取消编辑按钮");
    assert.ok(t.edit("4:05").includes("4:05"));
    assert.ok(t.waiting(2).includes("2"));
    if (lang === "en") assert.match(t.waitingOne, /one more draft\b/i);
  }
  setUiLanguage("zh", "zh");
});

test("没有引用的回答不能默认记在片头，排队后仍须手动定位，真正的片头可以保存", async () => {
  const { fake, model, state } = setup(async () => 21.25);
  await model.setActive(true);
  assert.ok(model.seed({ id: 1, text: "片头原话", atSec: 0 }));
  assert.equal(state().draft.atSec, 0);
  model.seed({ id: 2, text: "概括性回答", atSec: null });
  model.cancel();
  assert.deepEqual(state().draft, { atSec: null, text: "概括性回答" });
  assert.equal(await model.save(), false);
  assert.equal(fake.attempts("notes.save"), 0);
  await model.capture();
  assert.deepEqual(state().draft, { atSec: 21, text: "概括性回答" });
});

test("全部清除后可以在同一页重新记笔记，旧摘录不会复活", async () => {
  const { fake, model, state } = setup();
  await model.setActive(true);
  const quote = { id: 1, atSec: 9, text: "上一条" };
  model.seed(quote);
  fake.broadcast({ type: "data.cleared", scope: "all" });
  assert.equal(model.seed(quote), false);
  assert.deepEqual(state().draft, { atSec: null, text: "" });
  assert.equal(model.seed({ id: 2, atSec: 46, text: "新的摘录" }), true);
  assert.deepEqual(state().draft, { atSec: 46, text: "新的摘录" });
});
