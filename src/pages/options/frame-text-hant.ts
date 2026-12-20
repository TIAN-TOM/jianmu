// 设置页里解释当前画面的文案，繁体这份：只从 frame-text.ts 引用，跟它一起只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进包。
// 模块顶层只放字面量和函数。
import type { FrameText } from "./frame-text.ts";

export const FRAME_HANT: FrameText = {
  slot: "畫面解釋",
  probeHint: "請選擇支援圖片輸入的模型。測試會傳送一張內建的範例圖片，可能產生費用。",
  probing: "正在測試…",
  probe: "測試圖片辨識",
  probeFailed: (reason) => `無法完成圖片辨識測試。${reason}`,
  canSee: (model) => `${model} 支援圖片輸入。`,
  cannotSee: (model) => `${model} 未通過圖片辨識測試。請在「按功能選模型」中為畫面解釋選擇支援圖片輸入的模型。`,
};
