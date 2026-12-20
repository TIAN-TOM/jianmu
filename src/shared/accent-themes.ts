// 三套主题的 id、顺序和脚本要用的几个颜色，设置模块原样转出。

import type { ThemeId } from "./theme-ids.ts";

interface ThemeColors {
  readonly bg: string;
  readonly card: string;
  readonly text: string;
  readonly accent: string;
}

// 主题的名字和一句话说明在设置页的文案表里，按 id 取。
interface AccentThemeInfo {
  /** 这套主题的标志色：设置页选项前面的色块，也是播放页悬停按钮亮起来时的底色，上面是 onSwatch 色的图标和字。 */
  readonly swatch: string;
  /** 标志色上面的字和图标的颜色，配标志色过 4.5:1。 */
  readonly onSwatch: string;
  /** 设置页主题卡片上的小预览，明暗各一组。 */
  readonly preview: { readonly light: ThemeColors; readonly dark: ThemeColors };
}

// 三套完整配色，按设置页的排列顺序写。完整色值在主题样式表里，按 html 的 data 属性切换，这里只留脚本要用的颜色，两边要一致。
export const ACCENT_THEMES = Object.freeze({
  timecode: {
    swatch: "#be342b",
    onSwatch: "#ffffff",
    preview: {
      light: { bg: "#f4f4f2", card: "#ffffff", text: "#1e2125", accent: "#1e2125" },
      dark: { bg: "#121315", card: "#1c1e21", text: "#f0f1f2", accent: "#f0f1f2" },
    },
  },
  marker: {
    swatch: "#185aca",
    onSwatch: "#ffffff",
    preview: {
      light: { bg: "#f4f7fa", card: "#ffffff", text: "#172337", accent: "#185aca" },
      dark: { bg: "#0f1621", card: "#151e2a", text: "#e7eef8", accent: "#86b8ff" },
    },
  },
  band: {
    swatch: "#6347ab",
    onSwatch: "#ffffff",
    preview: {
      light: { bg: "#f5f3fa", card: "#ffffff", text: "#272238", accent: "#6347ab" },
      dark: { bg: "#17151e", card: "#221f2e", text: "#f0edf8", accent: "#c5afff" },
    },
  },
} as const satisfies Readonly<Record<ThemeId, AccentThemeInfo>>);
export type AccentTheme = keyof typeof ACCENT_THEMES;
