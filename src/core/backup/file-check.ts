// v2 下载文件的可选校验字段。核对文件内容意外变化，不充当签名或身份验证。
// 分批哈希，避免再拼接一份完整备份。输入只来自导出白名单或待检查的本机文件。
import { isRecord } from "../../shared/guards.ts";
import { sha256Hex } from "../task-keys.ts";
import { RECORD_KINDS, type RecordKind } from "./records.ts";

export function fileCheck() {
  const counts = { notes: 0, overviews: 0, qa: 0, translations: 0 };
  const hashes: Promise<string>[] = [];
  let batch = "";
  function flush() {
    if (batch) hashes.push(sha256Hex(batch));
    batch = "";
  }
  return {
    add(kind: RecordKind, item: unknown) {
      counts[kind]++;
      batch += JSON.stringify([kind, item]) + "\n";
      if (batch.length >= 262144) flush();
    },
    async finish(kind: string, version: number, exportedAt: string) {
      flush();
      const blocks = await Promise.all(hashes);
      const digest = await sha256Hex(JSON.stringify([kind, version, exportedAt, counts, blocks]));
      return { counts, digest };
    },
  };
}

export async function verifiedFile(raw: unknown): Promise<boolean> {
  if (!isRecord(raw) || !Object.hasOwn(raw, "fileCheck")) return true;
  const check = raw.fileCheck;
  if (
    !isRecord(check) ||
    !isRecord(check.counts) ||
    typeof raw.kind !== "string" ||
    typeof raw.version !== "number" ||
    typeof raw.exportedAt !== "string"
  )
    return false;
  const proof = fileCheck();
  for (const kind of RECORD_KINDS) {
    const items = raw[kind];
    if (!Array.isArray(items) || items.length !== check.counts[kind]) return false;
    for (const item of items) proof.add(kind, item);
  }
  return (await proof.finish(raw.kind, raw.version, raw.exportedAt)).digest === check.digest;
}
