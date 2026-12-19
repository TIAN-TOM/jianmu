import assert from "node:assert/strict";
import { test } from "node:test";
import { generate, seal, unseal, verify, identity, token } from "../../../src/background/study/cipher.ts";
import { STUDY_STEPS } from "../../../src/platform/study-db.ts";
import { STUDY_TABLES, STUDY_MARKER, STUDY_CLEAR } from "../../../src/shared/names.ts";
import { STUDY_PLAN } from "../../../src/shared/storage-plan.ts";

test("学习资料表和恢复标记都有清除归属，第一版结构保持独立", () => {
  assert.equal(STUDY_STEPS.length, 2);
  assert.deepEqual(Object.keys(STUDY_PLAN).sort(), [...STUDY_TABLES, STUDY_MARKER, STUDY_CLEAR].sort());
});
test("密钥用途和来源独立，不能导出、换位、删段或悄悄改动内容", async (t) => {
  Object.defineProperty(globalThis, "location", { value: { origin: "https://example.test" }, configurable: true });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "location");
  });
  const keys = await generate(),
    other = await generate();
  await verify(keys);
  await assert.rejects(verify({ ...keys, index: other.index }));
  await assert.rejects(verify({ ...keys, content: other.content }));
  for (const key of [keys.content, keys.index]) await assert.rejects(crypto.subtle.exportKey("raw", key));
  const id = await token(keys, "key", "notes", "same");
  assert.notEqual(id, await token(keys, "key", "qa", "same"));
  const fields = ["notes", "revision", "video", 0];
  const payload = { text: "笔记😀".repeat(150000) };
  const box = await seal(keys, id, fields, payload);
  assert.ok(box.parts.length > 1);
  const second = await seal(keys, id, fields, payload);
  assert.notDeepEqual(second.parts[0]?.iv, box.parts[0]?.iv);
  assert.deepEqual(await unseal(keys, box, id, fields), payload);
  await assert.rejects(unseal(keys, box, id, ["qa", ...fields.slice(1)]));
  await assert.rejects(unseal(keys, box, id, ["notes", "revision", "other", 0]));
  await assert.rejects(unseal(keys, { ...box, id: "moved" }, "moved", fields));
  await assert.rejects(unseal(other, box, id, fields));
  await assert.rejects(unseal(keys, { ...box, parts: box.parts.slice(1) }, id, fields));
  await assert.rejects(unseal(keys, { ...box, parts: [...box.parts].reverse() }, id, fields));
  const bytes = new Uint8Array(box.parts[0]!.data);
  bytes[0] = bytes[0]! ^ 1;
  await assert.rejects(unseal(keys, box, id, fields));
});
test("原件格式错误不能被列表过滤后当作已成功迁移", () => {
  assert.throws(() => identity("notes", { id: "original", text: "missing video" }));
  assert.throws(() => identity("imports", { videoKey: "youtube:example", cues: [] }));
  assert.throws(() => identity("jianmu_ratings", [{ video: "unexpected", stars: 5 }]));
});

import { intact } from "../../../src/core/backup/integrity.ts";
test("字段丢失不能靠记录总数相等通过，安全白名单仍过滤陌生字段", () => {
  const video = "youtube:sample";
  const qa = {
    id: "qa_sample",
    video,
    question: "问题",
    answer: "回答",
    citations: [{ startSeconds: 2, quote: "原句" }],
    clickable: [2],
    createdAt: 1,
  };
  assert.equal(intact("qa", { ...qa, untrusted: "extra" }), true);
  assert.equal(intact("qa", { ...qa, citations: [...qa.citations, { startSeconds: "3", quote: "不能漏掉" }] }), false);
  const overview = {
    videoKey: video,
    analysis: { chapters: [{ timestampSeconds: 0, title: "开头", summary: "A".repeat(1501) }] },
    updatedAt: 2,
  };
  assert.equal(intact("overviews", overview), false);
});

import { nextBatch } from "../../../src/background/study/migration.ts";
test("迁移遇瞬时拥堵会让出时间，恢复后在条数与字节上限内逐步提速", () => {
  let limit = 48;
  for (let i = 0; i < 8; i++) limit = nextBatch(limit, 40, 48);
  assert.equal(limit, 1);
  assert.equal(nextBatch(1, 25, 48), 1);
  for (let i = 0; i < 12; i++) limit = nextBatch(limit, 10, 48);
  assert.equal(limit, 48);
  assert.equal(nextBatch(4, 7, 5), 5);
  assert.equal(nextBatch(1, 1, 1), 1);
});
