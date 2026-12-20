// 沿用同意那一行和列表的繁体文案：只从 carried.tsx 引用，跟它一起只在构建开关 FEATURE_KEEP_CONSENT 打开时进包。
// 形状由 carried-text.ts 里简体那份定。模块顶层只放字面量。
import type { CarriedText } from "./carried-text.ts";

export const CARRIED_HANT: CarriedText = {
  notice: "資料說明已更新，沿用先前的選擇。",
  show: "查看新增項目",
  label: "新增的資料使用說明",
  read: "簡幕還會在本機讀取",
  send: "還會傳送給模型服務",
  done: "知道了",
};
