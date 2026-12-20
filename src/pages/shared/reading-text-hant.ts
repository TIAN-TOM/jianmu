import type { ReadingText } from "./reading-text.ts";

export const READING_HANT: ReadingText = {
  brief: "速覽",
  overviewRead: "重點整理",
  chronology: "逐章細讀",
  checkCondition: "請對照本章的適用條件。",
  checkConclusion: "本章的說法可能與結論不同，請核對原影片。",
  checkPercent: (label) => `字幕中找不到「${label}」這個寫法，請核對結論中的數字。`,
  checkFigure: (claim, source) => `摘要寫的是「${claim}」，本章字幕中出現的是「${source}」。請核對原文。`,
  checkTimings: "這兩項耗時相差很大，請核對各自指的是什麼。",
  sourceText: "字幕原文",
  savedQuote: "概覽摘錄",
  profiles: {
    tutorial: { label: "操作指南", first: "準備工作", second: "操作步驟", third: "驗證與疑難排解" },
    interview: { label: "訪談重點", first: "提問與觀點", second: "理由與經歷", third: "分歧與回應" },
    lesson: { label: "知識整理", first: "概念與定義", second: "原理與推導", third: "應用與例子" },
    news: { label: "事件整理", first: "事件進展", second: "各方說法", third: "待查證與預測" },
    review: { label: "評測重點", first: "適用對象", second: "測試與對照", third: "優缺點與取捨" },
    documentary: { label: "紀實脈絡", first: "時代背景", second: "人物經歷", third: "轉折與影響" },
  },
  sections: { limits: "條件與更正", points: "核心重點", examples: "例子與對照", context: "相關內容" },
  reviewVerdict: "回看結論",
  backToReading: "回到原處",
  readingTime: "閱讀時間",
  shortRead: "30 秒",
  mediumRead: "3 分鐘",
  deepRead: "10 分鐘",
  fullRead: "不限",
  estimate: (seconds: number) => {
    const min = Math.floor(seconds / 60);
    const sec = seconds % 60;
    return ["約", min ? `${min} 分` : "", sec ? `${sec} 秒` : ""].filter(Boolean).join(" ");
  },
  selection: (count: number, total: number) => count ? `共 ${total} 章，選讀 ${count} 章` : "只看結論",
  timingHint: "閱讀時間依結論、章節、金句和字幕摘錄的字數估算，不含回看影片和自行展開的原文。切換閱讀時間不會使用 API 額度。",
};
