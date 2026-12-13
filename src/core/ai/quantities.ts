// 对照结论和它依据的章节、金句，只提醒有单位且未找到对应数值的内容。
// 不从视频标题、评论、星级、章节起止时间里找依据，不改写原文。
import type { LearningAnalysis } from "../notes/records.ts";
import { HOUR_HANT, MINUTE_HANT } from "./evidence-hant.ts";

type Quantity = { readonly kind: "percent" | "time"; readonly value: number; readonly label: string };

const units = [
  "%", "毫秒", "秒", "分钟", MINUTE_HANT, "小时", HOUR_HANT,
  "(?:per ?cent|milliseconds?|ms|seconds?|secs?|s|minutes?|mins?|hours?|hrs?|h)\\b",
].join("|");
// 数字的左边不能是小数点、千位分隔符、时间冒号或编号的一部分。只认完整数字和明确的单位。
const MEASURE = new RegExp(
  "(?<![a-z0-9_.:+−-]|[0-9],)([+−-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?)(?:[ \\t]*|-)(" + units + ")",
  "gi",
);

function quantities(text: unknown): Quantity[] {
  if (typeof text !== "string" || !/[0-9０-９]/.test(text)) return [];
  const found: Quantity[] = [];
  for (const [label, number, unit] of text.normalize("NFKC").matchAll(MEASURE)) {
    if (!unit || !number || label.length > 38) continue;
    const n = Number(number.replaceAll(",", "").replace("−", "-"));
    if (!Number.isFinite(n)) continue;
    const percent = /^(%|per ?cent)$/i.test(unit);
    let multiplier = 1;
    if (/^(ms|milliseconds?|毫秒)$/i.test(unit)) multiplier = 0.001;
    else if (unit === "分钟" || unit === MINUTE_HANT || /^min/i.test(unit)) multiplier = 60;
    else if (unit === "小时" || unit === HOUR_HANT || /^h/i.test(unit)) multiplier = 3600;
    // 毫秒折算到秒时消除二进制浮点尾差。
    found.push({ kind: percent ? "percent" : "time", value: Number((n * multiplier).toPrecision(14)), label });
  }
  return found;
}

export function unmatchedQuantity(analysis: LearningAnalysis): string {
  const claims = [...quantities(analysis.verdict?.summary), ...quantities(analysis.verdict?.value)];
  if (!claims.length) return "";
  const seen = { time: new Set<number>(), percent: new Set<number>() };
  const read = (value: unknown) => {
    for (const item of quantities(value)) seen[item.kind].add(item.value);
  };
  for (const chapter of Array.isArray(analysis.chapters) ? analysis.chapters : []) {
    read(chapter?.title);
    read(chapter?.summary);
  }
  for (const quote of Array.isArray(analysis.keyQuotes) ? analysis.keyQuotes : []) read(quote?.quote);
  // 没有同类数字时无法区分口语、翻译和换算，保守地不提示。每次只显示第一处。
  return claims.find(({ kind, value }) => seen[kind].size && !seen[kind].has(value))?.label ?? "";
}
