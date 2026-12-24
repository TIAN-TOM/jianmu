// 对照结论和它依据的章节、金句，只提醒有单位且未找到对应数值的内容。
// 不从视频标题、评论、星级、章节起止时间里找依据，不改写原文。
import type { LearningAnalysis } from "../notes/records.ts";
import { HOUR_HANT, MINUTE_HANT, TEN_THOUSAND_HANT, HUNDRED_MILLION_HANT, POINTS_HANT } from "./evidence-hant.ts";

type Quantity = { readonly kind: "percent" | "points" | "time" | "mass" | "people"; readonly value: number; readonly label: string };

const scaleFactor = new Map<string, number>([
  ["万", 1e4], [TEN_THOUSAND_HANT, 1e4], ["亿", 1e8], [HUNDRED_MILLION_HANT, 1e8],
  ["thousand", 1e3], ["million", 1e6], ["billion", 1e9],
] as const);

const units = [
  "个百分点", POINTS_HANT, "percentage points?\\b", "%", "毫秒", "秒", "分钟", MINUTE_HANT, "小时", HOUR_HANT,
  // 单独的「分」也可能是分数，只在后面跟着秒数时认作分钟。
  "分(?=[ \\t]*[0-9]+(?:\\.[0-9]+)?[ \\t]*秒)",
  "(?:per ?cent|milliseconds?|ms|seconds?|secs?|s|minutes?|mins?|hours?|hrs?|h)\\b",
].join("|");
// 数字的左边不能是小数点、千位分隔符、时间冒号或编号的一部分。只认完整数字和明确的单位。
const MEASURE = new RegExp(
  "(?<![a-z0-9_.:+−-]|[0-9],)([+−-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\\.[0-9]+)?)(?:[ \\t]*|-)(" + units + ")",
  "gi",
);

// 只比较有明确量纲的数字，避免将金额、人数、重量混在一起。
const SCALED = new RegExp(
  String.raw`(?<![a-z0-9_.:+−-]|[0-9],)((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?)[ \t]*` +
  String.raw`(万|${TEN_THOUSAND_HANT}|亿|${HUNDRED_MILLION_HANT}|thousand|million|billion)?[ \t]*` +
  String.raw`(公斤|千克|人(?!次|民)|(?:kilograms?|kgs?|people|persons?)\b)`, "gi",
);

export function quantities(text: unknown): Quantity[] {
  if (typeof text !== "string" || !/[0-9０-９]/.test(text)) return [];
  const found: Quantity[] = [];
  // 只在核对副本上展开百分数区间。两端共享单位，连字符不能当成第二个数的负号。
  // 不推断中间值，也不把百分点、时间或版本号当成百分比。
  const source = text.normalize("NFKC").replace(
    /(?<![a-z0-9_.:+−-]|[0-9],)([+−-]?\d+(?:\.\d+)?)(?:[ \t]*(?:%|per ?cent\b))?[ \t]*(?:[-–—~至到]|\bto\b)[ \t]*([+−-]?\d+(?:\.\d+)?)[ \t]*(?:%|per ?cent\b)/gi,
    "$1% $2%",
  );
  let last: { start: number; end: number; multiplier: number } | undefined;
  for (const match of source.matchAll(MEASURE)) {
    const [label, number, unit] = match;
    if (!unit || !number || label.length > 38) continue;
    const n = Number(number.replaceAll(",", "").replace("−", "-"));
    if (!Number.isFinite(n)) continue;
    const points = unit === POINTS_HANT || /^(?:个|percentage)/i.test(unit);
    const percent = /^(%|per ?cent)$/i.test(unit);
    let multiplier = 1;
    if (/^(ms|milliseconds?|毫秒)$/i.test(unit)) multiplier = 0.001;
    else if (unit === "分" || unit === "分钟" || unit === MINUTE_HANT || /^min/i.test(unit)) multiplier = 60;
    else if (unit === "小时" || unit === HOUR_HANT || /^h/i.test(unit)) multiplier = 3600;
    // 只把相邻、从大到小排列的单位合成一个时长。「从 1 分钟降至 30 秒」仍是两次测量。
    let start = match.index;
    let value = n * multiplier;
    const end = start + label.length;
    if (!points && !percent && last && last.multiplier > multiplier && !/^[+−-]/.test(number)
      && /^(?:[ \t]*|[ \t]+and[ \t]+)$/i.test(source.slice(last.end, start))) {
      const previous = found.pop()!;
      value = previous.value + (previous.value < 0 ? -value : value);
      start = last.start;
    }
    last = points || percent ? undefined : { start, end, multiplier };
    // 毫秒折算到秒时消除二进制浮点尾差，合并的各分量不再单独参与匹配。
    found.push({ kind: points ? "points" : percent ? "percent" : "time", value: Number(value.toPrecision(14)), label: source.slice(start, end).replace(/[ \t]+/g, " ") });
  }
  for (const match of source.matchAll(SCALED)) {
    const [label, number, scale, unit] = match;
    if (!number || !unit || label.length > 38) continue;
    const factor = scale ? scaleFactor.get(scale.toLowerCase()) : 1;
    if (!factor) continue;
    const n = Number(number.replaceAll(",", "")) * factor;
    if (!Number.isSafeInteger(Math.round(n))) continue;
    found.push({ kind: /^(?:人|people|persons?)/i.test(unit) ? "people" : "mass", value: Number(n.toPrecision(14)), label: label.trim() });
  }
  return found;
}

export function unmatchedQuantity(analysis: LearningAnalysis): string {
  const claims = [...quantities(analysis.verdict?.summary), ...quantities(analysis.verdict?.value)];
  if (!claims.length) return "";
  const seen = { mass: new Set<number>(), people: new Set<number>(), points: new Set<number>(), time: new Set<number>(), percent: new Set<number>() };
  const read = (value: unknown) => {
    for (const item of quantities(value)) seen[item.kind].add(item.value);
  };
  for (const chapter of Array.isArray(analysis.chapters) ? analysis.chapters : []) {
    read(chapter?.title);
    read(chapter?.summary);
  }
  for (const quote of Array.isArray(analysis.keyQuotes) ? analysis.keyQuotes : []) read(quote?.quote);
  // 没有同类数字时无法区分口语、翻译和换算，保守地不提示。每次只显示第一处。
  return claims.find(({ kind, value }) => !seen[kind].has(value) && (seen[kind].size
    || (kind === "percent" && seen.points.has(value)) || (kind === "points" && seen.percent.has(value))))?.label ?? "";
}
