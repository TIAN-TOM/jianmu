// 设置和首帧脚本共用同一套迁移规则，旧选择不会在加载过程中闪回默认配色。
export const THEMES = Object.freeze(["timecode", "marker", "band"] as const);
export type ThemeId = (typeof THEMES)[number];
export const DEFAULT_THEME: ThemeId = "marker";

export function themeId(value: unknown): ThemeId | undefined {
  if (value === "pinkblue") return "marker";
  if (value === "redblack") return "timecode";
  return THEMES.find((theme) => theme === value);
}
