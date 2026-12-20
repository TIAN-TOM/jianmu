// 页面和导出共用的繁体说明和星级短词。
export const COVERAGE_HANT = {
  figure: (label: string) => `章節和金句裡找不到與「${label}」相符的數值，請核對原片。`,
  verdict: "結論被截斷了，可能不完整。",
  chapters: "部分章節或金句可能不完整。",
  selection: (chapters: number, quotes: number) => `撰寫結論時，簡幕從全片選取最多 ${chapters} 章和 ${quotes} 則金句。`,
};

export const VERDICT_HANT = {
  5: "建議看完", 4: "多處可回看", 3: "按章回看", 2: "讀摘要即可", 1: "原片補充不多", unknown: "資訊不足",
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
