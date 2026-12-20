// 粗筛页的列表、官方总结和停止提示。这里只格式化现有结果，不发起读取。
import { errorCopy, type ErrorCode } from "../../core/errors.ts";
import { hasOfficialContent, isOfficialDone } from "../../core/triage/batch.ts";
import { formatDateTime } from "../../core/triage/export.ts";
import type { OfficialRecord, TriageItem } from "../../core/triage/state.ts";
import type { TriageSnapshot, TriageStop } from "../../shared/messages/batch.ts";
import type { UiLang } from "../shared/ui-lang.ts";
import { triageTextOf } from "./text.ts";

/** 官方总结没取成的原因：被限流单说一句，别的照错误码的说明。 */
export function officialRecordText(record: OfficialRecord | undefined, item: TriageItem, lang: UiLang): string {
  const t = triageTextOf(lang).record;
  if (item.available === false) return t.unavailable;
  if (!record) return t.notFetched;
  if (record.status === "ok" && !hasOfficialContent(record)) return t.none;
  switch (record.status) {
    case "none":
      return t.none;
    case "queued":
      return t.queued;
    case "unsupported":
      return t.unsupported;
    case "need-login":
      return t.needLogin;
    default:
      if (record.reason === "RATE_LIMITED") return t.rateLimited;
      if (record.reason === "TRIAGE_LIST_CHANGED") return t.listChanged;
      if (record.reason === "VIDEO_CHANGED") return record.skipTranscriptCache ? t.creatorChanged : t.listChanged;
      return t.failed(errorCopy((record.reason ?? "BACKGROUND_FAILED") as ErrorCode, undefined, lang).cause);
  }
}

/** 第一步取完以后的分类计数。 */
export function officialCounts(items: readonly TriageItem[], official: Readonly<Record<string, OfficialRecord | undefined>>, lang: UiLang): string {
  const t = triageTextOf(lang).counts;
  let ok = 0;
  let none = 0;
  let later = 0;
  let pending = 0;
  for (const item of items) {
    if (item.available === false) continue;
    const record = official[item.videoKey];
    if (!record) pending += 1;
    else if (hasOfficialContent(record)) ok += 1;
    else if (isOfficialDone(record)) none += 1;
    else later += 1;
  }
  const parts = [t.ok(ok)];
  if (none) parts.push(t.none(none));
  if (later) parts.push(t.later(later));
  if (pending) parts.push(t.pending(pending));
  return t.join(parts);
}

export function listSummary(snapshot: TriageSnapshot, lang: UiLang): string {
  const t = triageTextOf(lang).summary;
  const list = snapshot.list;
  if (!list) return "";
  const parts = [t.total(list.items.length, formatDateTime(list.fetchedAt))];
  if (list.count > list.items.length) parts.push(t.short(list.count, list.items.length));
  const unavailable = list.items.filter((item) => item.available === false).length;
  if (unavailable) parts.push(t.unavailable(unavailable));
  return parts.join("");
}

export function stopText(stop: TriageStop | undefined, done: number, total: number, again: string, lang: UiLang): string | null {
  const t = triageTextOf(lang).stopped;
  const tally = t.tally(done, total);
  switch (stop) {
    case "rate-limited":
      return t.rateLimited(tally, again);
    case "need-login":
      return t.needLogin(tally, again);
    case "source":
      return t.source(tally, again);
    case "stopped":
      return t.stopped(tally, again);
    default:
      return null;
  }
}
