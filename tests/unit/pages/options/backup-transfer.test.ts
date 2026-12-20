// 设置页这头的备份传输：后台中途断开、说了原因再断开、条数对不上、回的段号不对，都判失败，不会一直等，也不把失败当成功。
import {transferProof} from "../../../../src/core/backup/integrity.ts";
import {splitBackup} from "../../../../src/core/backup/parts.ts";
import {exportBackupFile} from "../../../../src/pages/options/backup-transfer.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ImportedBackup } from "../../../../src/core/backup/records.ts";
import { fail, type ErrorCode } from "../../../../src/core/errors.ts";
import type { NoteRecord } from "../../../../src/core/notes/records.ts";
import { backupFailureText, importSummary, receiveBackup, withBackupImport } from "../../../../src/pages/options/backup-transfer.ts";
import type { PageApi, PortHandlers } from "../../../../src/pages/shared/api.ts";
import { SAMPLE_KEY as VIDEO } from "../../../helpers/sample-videos.ts";


const note = (index: number): NoteRecord => ({
  id: `note_${index}`,
  kind: "note",
  origin: "user",
  video: VIDEO,
  snapshot: { title: "样例", author: "作者" },
  atSec: index,
  text: `笔记 ${index}`,
  createdAt: 1,
  updatedAt: 2,
});

interface Script {
  /** 页面每发一条，后台怎么回：发事件、断开，或者什么都不做。 */
  readonly onPost: (message: { readonly type: string; readonly seq?: number }, reply: Reply) => void;
}

interface Reply {
  event(event: unknown): void;
  close(code?: ErrorCode): void;
}

/** 造一个只接一条长连接的消息客户端，后台那头按脚本回；事件另起一轮送到，和浏览器一样。 */
function fakeApi(script: Script): { readonly api: Pick<PageApi, "connect">; readonly posted: unknown[]; closedByPage: () => boolean } {
  const posted: unknown[] = [];
  let pageClosed = false;
  const api: Pick<PageApi, "connect"> = {
    connect: (_name, handlers: PortHandlers<never>) => {
      let open = true;
      const reply: Reply = {
        event: (event) => setImmediate(() => open && handlers.onEvent(event as never)),
        close: (code = "BACKGROUND_DROPPED") =>
          setImmediate(() => {
            if (!open) return;
            open = false;
            handlers.onClose?.(code);
          }),
      };
      return {
        post(message) {
          if (!open) return false;
          posted.push(message);
          script.onPost(message as never, reply);
          return true;
        },
        close() {
          open = false;
          pageClosed = true;
        },
        isOpen: () => open,
      };
    },
  };
  return { api, posted, closedByPage: () => pageClosed };
}

const COUNTS = { notes: 2, overviews: 0, qa: 0, translations: 0 };

test("导出：报完条数、发完各段再报完才算成功，页面关掉连接", async () => {
  const proof=transferProof();
  for(const n of [1,2])proof.add({kind:"notes",records:[note(n)]});
  const end=await proof.end();
  const fake = fakeApi({
    onPost(_message, reply) {
      reply.event({ type: "head", exportedAt: "2026-11-19T00:00:00.000Z", counts: COUNTS });
      reply.event({ type: "part", seq:0,part: { kind: "notes", records: [note(1)] } });
      reply.event({ type: "part", seq:1,part: { kind: "notes", records: [note(2)] } });
      reply.event({ type: "end",...end });
    },
  });
  const result = await receiveBackup(fake.api);
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual(result.value.notes.map(({ id }) => id), ["note_1", "note_2"]);
  assert.deepEqual(Object.keys(result.value), ["kind", "version", "exportedAt", "notes", "overviews", "qa", "translations"]);
  assert.deepEqual(fake.posted, [{ type: "start" }]);
  assert.equal(fake.closedByPage(), true);
});

test("导出：中途断开、说了原因再断开、条数和开头报的对不上，都判失败", async () => {
  const cases: [string, Script["onPost"], ErrorCode][] = [
    [
      "发了一段就断开",
      (_message, reply) => {
        reply.event({ type: "head", exportedAt: "x", counts: COUNTS });
        reply.event({ type: "part", seq:0,part: { kind: "notes", records: [note(1)] } });
        reply.close();
      },
      "BACKGROUND_DROPPED",
    ],
    ["开头之前就说了原因", (_message, reply) => (reply.event({ type: "port.error", code: "BACKGROUND_FAILED" }), reply.close("BACKGROUND_FAILED")), "BACKGROUND_FAILED"],
    [
      "少了一段就报完",
      (_message, reply) => {
        reply.event({ type: "head", exportedAt: "x", counts: COUNTS });
        reply.event({ type: "part", seq:0,part: { kind: "notes", records: [note(1)] } });
        reply.event({ type: "end" });
      },
      "BACKGROUND_DROPPED",
    ],
  ];
  for (const [label, onPost, code] of cases) {
    assert.deepEqual(await receiveBackup(fakeApi({ onPost }).api), { ok: false, code }, label);
  }
});

const imported = (notes: readonly NoteRecord[]): ImportedBackup => ({
  format: "jianmu",
  contents: { notes, overviews: [], qa: [], translations: [] },
  skipped: { notes: 1, overviews: 0, qa: 0, translations: 0 },
  promptsDropped: false,
});

test("导入：一段回了才发下一段；计数按主键去重，页面读时跳过的和后台跳过的加在一起", async () => {
  const fake = fakeApi({
    onPost(message, reply) {
      // 同一条在后面一段又补过：仍算新增一条。
      reply.event({ type: "merged", seq: message.seq, added: ["note_1"], updated: message.seq ? ["note_1"] : [], skipped: 1 });
    },
  });
  const notes = Array.from({ length: 3 }, (_, index) => ({ ...note(1), text: "很长的笔记".repeat(2_000_000) + index }));
  const result = await withBackupImport(fake.api, (send) => send(imported(notes)));
  assert.ok(result.ok, JSON.stringify(result));
  assert.ok(fake.posted.length > 1, "切成了好几段");
  assert.deepEqual(fake.posted.map((message) => (message as { seq: number }).seq), [...fake.posted.keys()]);
  assert.deepEqual(result.value.counts.notes, { added: 1, updated: 0, skipped: 1 + fake.posted.length });
  assert.equal(fake.closedByPage(), true);
});

test("导入：后台说了原因、中途断开、回的段号不对，都判失败，不再发下一段", async () => {
  const notes = [note(1), note(2)];
  const cases: [string, Script["onPost"], ErrorCode][] = [
    ["存储写满", (_message, reply) => (reply.event({ type: "port.error", code: "STORAGE_FULL" }), reply.close("STORAGE_FULL")), "STORAGE_FULL"],
    ["清除过", (_message, reply) => (reply.event({ type: "port.error", code: "LOCAL_DATA_CLEARED" }), reply.close("LOCAL_DATA_CLEARED")), "LOCAL_DATA_CLEARED"],
    ["没回就断开", (_message, reply) => reply.close(), "BACKGROUND_DROPPED"],
    ["回的段号不对", (message, reply) => reply.event({ type: "merged", seq: (message.seq ?? 0) + 1, added: [], updated: [], skipped: 0 }), "BACKGROUND_DROPPED"],
  ];
  for (const [label, onPost, code] of cases) {
    const fake = fakeApi({ onPost });
    assert.deepEqual(await withBackupImport(fake.api, (send) => send(imported(notes))), { ok: false, code }, label);
    assert.equal(fake.posted.length, 1, `${label}：不再发下一段`);
  }
});

test("导入：文件里一条都没有就不发记录，计数是读文件时跳过的", async () => {
  const fake = fakeApi({ onPost: () => assert.fail("不该发记录") });
  const result = await withBackupImport(fake.api, (send) => send(imported([])));
  assert.deepEqual(result.ok && result.value.counts.notes, { added: 0, updated: 0, skipped: 1 });
});

test("导入完那一句和失败那一句：缺省中文，选英文时是英文；没有译文就不提，有跳过的照实说", () => {
  const count = (added: number, updated = 0, skipped = 0) => ({ added, updated, skipped });
  const reply = { counts: { notes: count(3, 1), overviews: count(0), qa: count(2), translations: count(0) }, promptsDropped: false };
  assert.equal(importSummary(reply, "zh"), "合并完成：笔记新增 3 条、更新 1 条，概览新增 0 份、更新 0 份，问答新增 2 条。");
  assert.equal(importSummary(reply, "en"), "Merge complete. Notes: 3 added, 1 updated. Overviews: 0 added, 0 updated. Q&A: 2 added.");
  const skipped = { ...reply, counts: { ...reply.counts, notes: count(0, 0, 1), translations: count(1, 2) } };
  assert.equal(
    importSummary(skipped, "en"),
    "Merge complete. Notes: 0 added, 0 updated. Overviews: 0 added, 0 updated. Q&A: 2 added. Translations and tidied subtitles: 1 added, 2 filled in. Jianmu skipped 1 note because the backup was incomplete or merging could remove local content.",
  );
  const reason = () => "原因";
  assert.equal(backupFailureText(fail("BACKGROUND_DROPPED"), "export", reason, "zh"), "导出时与简幕后台的连接中断，未生成文件。请再次点击「导出备份」。");
  assert.equal(backupFailureText(fail("AI_NETWORK_ERROR"), "import", reason, "en"), "Restore failed: 原因");
});

test("跨包译文核对顺序、总包数和摘要，漏段、重放和改字均不能生成下载",async()=>{
  const transcript={video:VIDEO,kind:"auto" as const,lang:"en",fingerprint:"tag"};
  const segments=Object.fromEntries(Array.from({length:12},(_,i)=>[i.toString(16).padStart(8,"0"),"z".repeat(128)]));
  const parts=splitBackup({notes:[],qa:[],overviews:[],translations:[{id:VIDEO+"|tag|en",video:VIDEO,target:"en",transcript,segments,derived:{basis:{source:"legacy-unknown"}},updatedAt:1}]},640);
  assert.ok(parts.length>=3);
  const proof=transferProof();
  const packets=parts.map(part=>({type:"part",seq:proof.add(part),part}));
  const end=await proof.end();
  for(const fault of ["none","missing","last","replay","change"]){
    const copy=structuredClone(packets);
    if(fault==="missing")copy.splice(1,1);
    if(fault==="last")copy.pop();
    if(fault==="replay")copy.splice(1,0,copy[0]!);
    if(fault==="change")copy[1]!.part=parts[0]!;
    const fake=fakeApi({onPost(_,reply){
      reply.event({type:"head",counts:{notes:0,overviews:0,qa:0,translations:1},exportedAt:"2026-01-01T00:00:00Z"});
      for(const packet of copy)reply.event(packet);
      reply.event({type:"end",...end,skipped:0});
    }});
    const files:string[]=[];
    const status=await exportBackupFile(fake.api,(_,chunks)=>files.push(chunks.join("")),"stamp",String,"zh");
    assert.equal(files.length,fault==="none"?1:0,fault);
    if(fault==="none")assert.deepEqual(JSON.parse(files[0]!).translations[0].segments,segments);
    else assert.equal(status.tone,"error");
  }
});

test("译文超过容量时，三种语言均警告实际漏段数且提示保留备份",()=>{
  const counts={notes:{added:0,updated:0,skipped:0},qa:{added:0,updated:0,skipped:0},overviews:{added:0,updated:0,skipped:0},translations:{added:0,updated:1,skipped:0,omittedSegments:17}};
  for(const lang of ["zh","zh-Hant","en"] as const){
    assert.match(importSummary({counts,promptsDropped:false},lang),/17.*(备份|備份|backup)/);
  }
});
