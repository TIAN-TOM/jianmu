import { MODAL_HANT, NEGATIVE_HANT } from "../../core/ai/evidence-hant.ts";
import { readingTerms } from "./reading-excerpts.ts";
import { isOfficialVerdict } from "../../core/ai/verdict.ts";
import type { LearningAnalysis } from "../../core/notes/records.ts";
import { quantities, unmatchedQuantity } from "../../core/ai/quantities.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";

type Entry = { readonly startSec: number; readonly title: string; readonly summary: string };
type Source = Pick<TranscriptSegment, "start" | "text">;
type Check = { readonly claim: string; readonly source: string } | "timings";

// 同章有同一尾数但量级不同的数字才提醒。不猜测哪一边正确，也不将别章的数字移过来。
function check(text: string, source: string): Check | undefined {
  const claims = quantities(text);
  if (!claims.length) return;
  // 旧缓存可能在小数点后分段，不能把小数部分当作一个独立的时长。
  const evidence = quantities(source.replace(/(\d)\. (\d+)/g, "$1.$2"));
  const times = new Set<number>();
  for (const claim of claims) {
    if (evidence.some(item => item.kind === claim.kind && item.value === claim.value)) {
      if (claim.kind === "time" && claim.value > 0) times.add(claim.value);
      continue;
    }
    const other = evidence.find(item => {
      if (claim.kind !== item.kind) {
        return claim.value === item.value && ((claim.kind === "points" && item.kind === "percent")
          || (claim.kind === "percent" && item.kind === "points"));
      }
      if (!item.value || !claim.value) return false;
      const ratio = Math.max(item.value / claim.value, claim.value / item.value);
      return ratio >= 100 && Number.isInteger(Math.log10(ratio));
    });
    if (other) return { claim: claim.label, source: other.label };
  }
  // 两个用时都能找到不代表对象对应正确。差距悬殊时提醒对照，不标作错误。
  if (times.size === 2 && Math.max(...times) >= 100 * Math.min(...times)) return "timings";
}

export function chapterChecks(entries: readonly Entry[], segments: readonly Source[], matching: boolean): (Check | undefined)[] {
  if (!matching || !entries.every(({ startSec }, i) => Number.isFinite(startSec) && startSec >= 0 && (!i || startSec > entries[i - 1]!.startSec))
    || !segments.every(({ start }, i) => Number.isFinite(start) && start >= 0 && (!i || start >= segments[i - 1]!.start))) return [];
  let cursor = 0;
  return entries.map(({ startSec, title, summary }, i) => {
    const end = entries[i + 1]?.startSec ?? Infinity;
    const lines: string[] = [];
    while (cursor < segments.length && segments[cursor]!.start < end) {
      const segment = segments[cursor++]!;
      if (segment.start >= startSec) lines.push(segment.text);
    }
    return check(title + "\n" + summary, lines.join(" "));
  });
}

// 章节与结论可能复述同一个数字。百分比缺少原文依据时只提示复核，不自动换算或判错。
export function missingPercent(analysis: LearningAnalysis, segments: readonly Source[], matching: boolean): string {
  const verdict = analysis.verdict;
  if (!matching || !segments.length || !verdict?.summary || isOfficialVerdict(verdict.source)) return "";
  const claims = [...quantities(verdict.summary), ...quantities(verdict.value)].filter(q => q.kind === "percent" || q.kind === "points");
  if (!claims.length || unmatchedQuantity(analysis)) return "";
  const source = segments.map(s => s.text).join(" ").replace(/(\d)\. (\d+)/g, "$1.$2");
  const supported = new Set(quantities(source).map(q => q.kind + ":" + q.value));
  // 口述系数有时在摘要里按百分比举例，不把已经出现过的小数当作新增数字。
  const raw = /(?<!\d)\d+\.\d+(?![\d%]|\s*(?:percent|个百分点))/gi;
  const decimals = new Set(Array.from(source.matchAll(raw), match => Number(match[0])));
  const explained = new Set(Array.from([verdict.summary, verdict.value].filter(x => typeof x === "string").join(" ").matchAll(raw),
    match => Number(match[0])).filter(value => decimals.has(value)));
  return claims.find(q => !supported.has(q.kind + ":" + q.value)
    && !(q.kind === "percent" && explained.has(Math.abs(q.value))))?.label ?? "";
}

// 只对照同一短句中的对象和动作。肯否不同也可能因为条件不同，提供回看点，不判断正误。
function statements(text: string) {
  const result: { subject: Set<string>; action: string; negative: boolean }[] = [];
  for (const part of text.normalize("NFKC").toLowerCase().split(/[。；，！？,;.!?\n]/)) {
    if (/是否|能否|可否|不一定|未必|不代表|\b(?:whether|unless|might)\b/.test(part)) continue;
    const modal = part.match(modals);
    if (!modal || !modal.index) continue;
    const subject = readingTerms(part.slice(0, modal.index).trim().slice(-24));
    const rest = part.slice(modal.index + modal[0].length).trim();
    if (!subject.size || /^(?:不|以外|性|能|够|\bnot\b)/.test(rest)) continue;
    const action = rest.match(/^\p{Script=Han}{4}|^[a-z]{3,}\s+(?:(?:the|an?)\s+)?[a-z]{3,}\b/u)?.[0];
    if (action) result.push({ subject, action, negative: negativeModal.test(modal[0]) });
  }
  return result;
}

const modals = new RegExp(MODAL_HANT + "|不能够|无法|不能|不可以|不可|能够|可以|能|可|\\b(?:cannot|can not|can['’]t|can)\\b");
const negativeModal = new RegExp("^(?:不|无法|" + NEGATIVE_HANT + "|cannot|can not|can['’]t)");

export function contrastingChapter(analysis: LearningAnalysis) {
  const verdict = analysis.verdict;
  if (!verdict || isOfficialVerdict(verdict.source)) return;
  const lead = [verdict.summary, verdict.value].filter(v => typeof v === "string").join("\n");
  const claims = statements(lead);
  if (!claims.length) return;
  for (const chapter of analysis.chapters ?? []) {
    if (typeof chapter.title !== "string" || !Number.isFinite(chapter.timestampSeconds) || chapter.timestampSeconds < 0) continue;
    for (const row of statements(chapter.title)) {
      if (claims.some(claim => row.negative !== claim.negative && row.action === claim.action &&
        [...row.subject].some(word => claim.subject.has(word)))) {
        return { title: chapter.title, at: chapter.timestampSeconds };
      }
    }
  }
}
