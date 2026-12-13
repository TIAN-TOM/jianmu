import type { ReadingProfile } from "./video-reading.ts";

export const EXTRA_TITLES = {
  tutorial: /零基礎上手|入門指南/,
  lesson: /運作原理|科學原理|原理解析/,
  news: /要聞|新聞綜述/,
  documentary: /紀實/,
};

export const ROLE_HANT: Record<ReadingProfile, readonly [RegExp, RegExp, RegExp]> = {
  tutorial: [/準備|依賴|環境|材料清單/, /步驟|點擊|點選|輸入|執行|安裝|設定|配置/, /驗證|報錯|檢查|偵錯|除錯|錯誤/],
  interview: [/來賓|嘉賓|提問|回應|認為|主張|觀點/, /因為|經歷|舉例|回憶/, /反駁|分歧|質疑|不同意|爭議/],
  lesson: [/定義|概念|術語|含義|什麼是|基礎/, /機制|推導|為什麼|因為|導致|過程/, /實驗|應用|實測|練習|對比|比較|驗證/],
  news: [/發生|發布|進展|時間線|通過了/, /回應|聲明|聲稱|宣稱|認為|評論/, /未確認|未證實|未經證實|待確認|傳言|據傳|推測|預測|暫無/],
  review: [/適合|不推薦|選購|建議|推薦給/, /測試|實測|續航|對比|比較/, /優點|缺點|優勢|劣勢|取捨|代價/],
  documentary: [/歷史|當時/, /當事人|親歷|講述|回憶|目擊|受訪/, /轉折|後來|影響|結局|結果|最終/],
};

export const ANCHOR_HANT: Record<ReadingProfile, RegExp> = {
  tutorial: /步驟|安裝|設定|輸入指令|準備材料/,
  interview: /嘉賓|來賓|受訪|採訪|訪談/,
  lesson: /定義|推導|實驗/,
  news: /發布|聲明|快訊|未證實|事件進展/,
  review: /實測|續航|選購|優缺點/,
  documentary: /親歷|目擊|當事人|歷史背景/,
};
