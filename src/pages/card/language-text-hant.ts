import type { LanguageText } from "./language-text.ts";

const targets = { en: "英文", zh: "簡體中文", "zh-Hant": "繁體中文" };

export const LANGUAGE_HANT: LanguageText = {
  view: "字幕顯示方式",
  find: "搜尋",
  modes: { original: "原文", translated: "譯文", bilingual: "雙語", tidy: "整理版" },
  files: "複製、匯出或匯入字幕",
  imported: "複製、匯出或移除字幕",
  checking: "正在查找本機已儲存的結果…",
  action: (target, n) => target === "tidy" ? `整理 ${n} 段` : `翻譯 ${n} 段`,
  missing: (tidy) => tidy ? "尚未整理的部分顯示原文。" : "尚未翻譯的部分顯示原文。",
  confirm: (target, n) => target === "tidy"
    ? `會將影片標題和 ${n} 段字幕傳送給你選的模型，補上標點並修正明顯的同音錯字。可能產生 API 費用。`
    : `會將影片標題和 ${n} 段字幕傳送給你選的模型，翻譯成${targets[target]}。可能產生 API 費用。`,
  start: (tidy) => tidy ? "開始整理" : "開始翻譯",
  working: (tidy) => tidy ? "正在整理字幕" : "正在翻譯字幕",
  stop: (tidy) => tidy ? "停止整理" : "停止翻譯",
  joined: "正在其他頁面處理",
  stopped: "已停止，仍可查看已完成的部分。",
  failed: "部分段落未處理完成，這些段落會顯示原文。",
  saved: (tidy) => tidy ? "字幕已整理完成。" : "字幕已翻譯完成。",
  unsaved: "部分結果未能儲存，請在離開前複製或匯出。",
  stale: "字幕或設定已變更，請重新確認後再繼續。",
  check: "重新確認",
  unlock: "請先在設定中檢查模型服務或解鎖金鑰。",
  unavailable: "這版字幕已失效，請重新讀取。",
};
