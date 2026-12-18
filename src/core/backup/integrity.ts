import type { LearningAnalysis } from "../notes/records.ts";
import { sha256Hex } from "../task-keys.ts";
import type { BackupPart } from "./parts.ts";
import { checkNote, checkOverview, checkQa, checkTranslation, type RecordKind } from "./records.ts";
import { isRecord } from "../../shared/guards.ts";

// 校验业务字段，不透传未知字段，也不把过滤后的记录数当作内容一致的证明。
function preserved(raw: unknown, safe: unknown): boolean {
  if (raw === undefined || raw === safe) return true;
  if (Array.isArray(raw)) return Array.isArray(safe) && raw.length === safe.length && raw.every((item, i) => preserved(item, safe[i]));
  if (!isRecord(raw) || !isRecord(safe)) return false;
  return Object.entries(raw).every(([k, v]) => k === "timestamp" || v === undefined || preserved(v, safe[k]));
}
export function meaningful(analysis: LearningAnalysis) {
  const verdict = analysis.verdict;
  return Boolean(
    analysis.chapters?.some((ch) => typeof ch.title === "string" && ch.title.trim()) ||
    analysis.keyQuotes?.some((item) => typeof item.quote === "string" && item.quote.trim()) ||
    [verdict?.summary, verdict?.reason, verdict?.value].some((text) => typeof text === "string" && text.trim()),
  );
}

const checked = { notes: checkNote, qa: checkQa, overviews: checkOverview, translations: checkTranslation };
const fields: Record<RecordKind, string[]> = {
  notes: ["id", "kind", "origin", "video", "snapshot", "atSec", "text", "quote", "derived", "createdAt", "updatedAt"],
  qa: ["id", "video", "question", "answer", "citations", "clickable", "truncated", "derived", "createdAt"],
  overviews: ["videoKey", "snapshot", "analysis", "analysisFailures", "parts", "updatedAt"],
  translations: ["id", "video", "transcript", "target", "segments", "derived", "updatedAt"],
};

export function intact(kind: RecordKind, raw: unknown): boolean {
  try {
    if (!isRecord(raw)) return false;
    if (kind === "overviews" && !importable(kind, raw)) return false;
    const safe = checked[kind](raw);
    if (!safe) return false;
    return fields[kind].every((k) => preserved(raw[k], Reflect.get(safe, k)));
  } catch {
    return false;
  }
}

// 两端独立累计，终帧同时核对分段数、顺序和内容。同一份译文可能跨多个消息。
export function transferProof() {
  let seq = 0;
  let tail = Promise.resolve("");
  return {
    add(part: BackupPart) {
      const n = seq++;
      const digest = sha256Hex(JSON.stringify([n, part]));
      tail = Promise.all([tail, digest]).then(([before, current]) => sha256Hex(before + current));
      return n;
    },
    async end() {
      return { packets: seq, digest: await tail };
    },
    async matches(end: { packets: number; digest: string }) {
      return seq === end.packets && (await tail) === end.digest;
    },
  };
}

// 兼容旧文件的生成信息和判断值转换，但不允许正文、引语或译文在合并前被静默裁掉。
export function importable(kind: RecordKind, raw: unknown): boolean {
  try {
    if (!isRecord(raw)) return false;
    if (kind === "translations") {
      const safe = checkTranslation(raw);
      return !!safe && preserved(raw.segments, safe.segments);
    }
    if (kind === "qa") {
      const safe = checkQa(raw);
      return !!safe && preserved(raw.citations, safe.citations) && preserved(raw.clickable, safe.clickable);
    }
    if (kind === "overviews") {
      const safe = checkOverview(raw);
      if (!safe || !isRecord(raw.analysis) || !meaningful(safe.analysis)) return false;
      const input = raw.analysis;
      const verdict = isRecord(input.verdict) ? input.verdict : undefined;
      if (verdict?.comments !== undefined && !preserved(verdict.comments, Reflect.get(safe.analysis.verdict ?? {}, "comments"))) return false;
      for (const field of ["summary", "value", "reason", "criteria", "translatedTitle"] as const) {
        if (verdict?.[field] !== undefined && verdict[field] !== "" && !preserved(verdict[field], safe.analysis.verdict?.[field]))
          return false;
      }
      return preserved(input.chapters ?? [], safe.analysis.chapters) && preserved(input.keyQuotes ?? [], safe.analysis.keyQuotes);
    }
    const safe = checkNote(raw);
    return !!safe && preserved(raw.quote, safe.quote);
  } catch {
    return false;
  }
}
