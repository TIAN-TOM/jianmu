// 用于识别繁体标题里的视频类型。和简体共用的词只在主表里列一次。
import type { VideoKind } from "./ratings.ts";

export const KIND_HANT: Readonly<Partial<Record<VideoKind, RegExp>>> = {
  interview: /訪談|專訪|對談|深度對話/,
  review: /評測|測評|實測|開箱|橫評/,
  course: /公開課|課程|講座|研討會|第[一二三四五六七八九十百\d]+[課講]/,
  tutorial: /教學|入門|實戰/,
  documentary: /紀錄片|記錄片/,
  science: /科學實驗/,
  news: /新聞|快訊|時事|週報/,
  music: /音樂會|演唱會|音樂現場/,
  travel: /遊記|旅行日記|旅行紀錄/,
  vlog: /生活紀錄|日常紀錄/,
};
