// 页面和导出共用的繁体说明和星级短词。
export const COVERAGE_HANT = {
  verdict: "結論被截斷了，可能不完整。",
  chapters: "部分章節或金句可能不完整。",
  selection: (chapters: number, quotes: number) => `撰寫結論時，簡幕從全片選取最多 ${chapters} 章和 ${quotes} 則金句。`,
};

export const VERDICT_HANT = {
  5: "推薦看", 4: "值得看", 3: "挑著看", 2: "可略過", 1: "可跳過", unknown: "資訊不足",
};

// 旧版结论中的繁体写法，只在读存着的记录时认。
export const LEGACY_RATINGS_HANT = {
  推薦看: 5,
  可跳過: 1,
  值得看完整視頻: 5,
  值得看完整影片: 5,
  可以跳過: 1,
  看概覽就夠: 2,
} as const;
