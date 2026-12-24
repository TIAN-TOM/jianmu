// 卡片和侧边栏共用的那几句，繁体这份：只从 card-panel-text.ts 引用。模块顶层只放字面量和函数。
import type { CardPanelText } from "./card-panel-text.ts";

export const CARD_PANEL_HANT: CardPanelText = {
  openSettings: "打開設定",
  overview: {
    generate: "生成概覽",
    regenerate: "重新生成概覽",
    retryFailed: "補上缺的部分",
    failedParts: "部分內容生成失敗。只要重試失敗的部分即可。",
    writingVerdict: "正在擷取核心結論…",
  },
  ask: {
    label: "針對這部影片提問",
    placeholder: "輸入問題",
    cost: "提問可能使用 API 額度，長影片的用量可能更高。",
    context: "回答不參考先前的問答。追問時請補充背景。",
    send: "傳送",
    answering: "正在查閱字幕並整理回答…",
    truncated: "回答被截斷了，可能不完整。",
    unsaved: "未能將這則回答儲存到問答紀錄。",
  },
};
