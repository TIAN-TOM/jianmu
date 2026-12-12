// 这四项解释模型为什么建议回看某些段落。0 是材料不足，和「少」分开。
export const CRITERIA = ["detail", "evidence", "density", "spread"] as const;
export type WatchCriterion = (typeof CRITERIA)[number];
export type WatchCriteria = Readonly<Record<WatchCriterion, 0 | 1 | 2 | 3>>;

const level = { type: "integer", enum: [0, 1, 2, 3] } as const;
export const CRITERIA_SCHEMA = {
  type: "object",
  properties: { detail: level, evidence: level, density: level, spread: level },
  required: CRITERIA,
  additionalProperties: false,
} as const;

function isLevel(value: unknown): value is WatchCriteria[WatchCriterion] {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

/** 只认整套，额外文字不存不显示。旧记录和全都没法判断时不补默认值。 */
export function watchCriteria(raw: unknown): WatchCriteria | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { detail, evidence, density, spread } = raw as Record<string, unknown>;
  if (!isLevel(detail) || !isLevel(evidence) || !isLevel(density) || !isLevel(spread)) return null;
  return detail || evidence || density || spread ? { detail, evidence, density, spread } : null;
}
