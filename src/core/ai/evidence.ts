// 只在超出条数上限时取样。章节、金句和最终结论沿用各自原有的名额。
import { acrossTimeline } from "./coverage.ts";
import { CONDITION_HANT, CORRECTION_HANT } from "./evidence-hant.ts";

const correction = /更正|勘误|纠正|修正|说错|口误|实为|应为|撤回|订正|\b(?:corrections?|corrected|erratum|retract(?:ed|ion)?|i misspoke|should (?:have )?read)\b/i;
const condition = /仅限|仅当|才适用|仅适用|不适用|除非|除外|例外|限制|前提|适用范围|不代表|不能推断|\b(?:except(?:ions?)?|unless|only (?:if|when|for|applies)|limitations?|caveats?|prerequisites?|does not apply|not applicable)\b/i;

/** 汇总取材与侧边栏限时阅读使用相同的更正和条件线索。 */
export function evidenceKind(text: string): "correction" | "condition" | null {
  if (correction.test(text) || CORRECTION_HANT.test(text)) return "correction";
  if (condition.test(text) || CONDITION_HANT.test(text)) return "condition";
  return null;
}

/** 角色只由分章给出，不能靠编号、所在位置或标题猜测。 */
export const CHAPTER_ROLES = ["step", "principle", "repeat", "other"] as const;
export type ChapterRole = Exclude<typeof CHAPTER_ROLES[number], "other">;
type CoreRole = Exclude<ChapterRole, "repeat">;
export const isCoreRole = (role: unknown): role is CoreRole => role === "step" || role === "principle";

interface Entry {
  readonly scope?: unknown;
  readonly role?: unknown;
  readonly title?: unknown;
  readonly summary?: unknown;
  readonly quote?: unknown;
}

const words = (value: unknown) => typeof value === "string" ? value.trim() : "";

/** 比较口径是摘要的一部分。太长时整条丢弃，不在条件或否定词中间截断。 */
export function chapterMetadata(raw: { readonly role?: unknown; readonly scope?: unknown }) {
  const role: ChapterRole | undefined = isCoreRole(raw.role) || raw.role === "repeat" ? raw.role : undefined;
  const scope = words(raw.scope).replace(/\s+/g, " ");
  return {
    ...(role ? { role } : {}),
    ...(scope && scope.length <= 180 ? { scope } : {}),
  };
}

/** 结尾或例子也可能带更正和适用条件。即便分章误标为复述，仍允许汇总选中。 */
export function repeatOnly(chapter: Entry): boolean {
  return chapter.role === "repeat" && !evidenceKind([chapter.title, chapter.summary, chapter.scope].map(words).join(" "));
}

/** 保留首尾，先为更正和限制预留至多三分之一，再保住成套步骤，其余按时间分布。 */
export function selectEvidence<T extends Entry>(items: readonly T[], limit: number): readonly T[] {
  if (items.length <= limit || limit < 5) return acrossTimeline(items, limit);
  const corrections: number[] = [];
  const conditions: number[] = [];
  const core: number[] = [];
  const seen = new Set<string>();
  const details = items.map((item, index) => {
    const title = words(item.title);
    const detail = words(item.summary) || words(item.quote);
    const text = [title, detail, words(item.scope)].join(" ").trim();
    if (index > 0 && index < items.length - 1 && isCoreRole(item.role)) core.push(index);
    if (index > 0 && index < items.length - 1 && !seen.has(text)) {
      const kind = evidenceKind(text);
      if (kind === "correction") corrections.push(index);
      else if (kind === "condition") conditions.push(index);
      seen.add(text);
    }
    return detail || title;
  });
  const budget = Math.floor((limit - 2) / 3);
  const keep = new Set(acrossTimeline(corrections, budget));
  for (const index of acrossTimeline(conditions, budget - keep.size)) keep.add(index);
  // 先保住已选的更正和限制，给首尾各留一席。主线超过剩余名额时沿时间轴取样。
  for (const index of acrossTimeline(core.filter(i => !keep.has(i)), limit - 2 - keep.size)) keep.add(index);
  const rest = details.map((_, i) => i).filter((i) => !keep.has(i));
  const spread = acrossTimeline(rest, limit - keep.size);
  const selected = new Set([...keep, ...spread]);
  replaceRepeated(details, selected, spread);
  return items.filter((_, index) => selected.has(index));
}

// 只在一个取样间隔内交换。保留首尾、优先选中的材料和每条原有摘要的至少一份。
// 完整文字相同才当作重复，避免把相差一个数字或否定词的两段合在一起。
function replaceRepeated(details: readonly string[], selected: Set<number>, spread: readonly number[]): void {
  const counts = new Map<string, number>();
  for (const index of selected) {
    const text = details[index]!;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const radius = Math.ceil((details.length - 1) / (selected.size - 1));
  for (const index of spread.slice(1, -1)) {
    const text = details[index]!;
    const count = counts.get(text)!;
    if (count < 2) continue;
    for (let distance = 1; distance <= radius; distance++) {
      const next = [index - distance, index + distance].find((at) => details[at] && !counts.has(details[at]!));
      if (next === undefined) continue;
      selected.delete(index);
      selected.add(next);
      counts.set(text, count - 1);
      counts.set(details[next]!, 1);
      break;
    }
  }
}
