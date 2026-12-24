// 几个页面共用的界面文案，繁体这份。形状由简体那份（text-zh.ts）定，少一条、多一条或者函数签名不一样，类型检查就报错。
// 模块顶层只放字面量和函数。
import type { SharedText } from "./text-zh.ts";

export const SHARED_HANT: SharedText = {
  close: "關閉",
  back: "返回",
  serviceSaid: "服務回傳的原文",
  jumpTo: (time) => `跳到 ${time}`,

  modes: { label: "模式", skim: "速讀", study: "精讀" },

  chapters: {
    search: "搜尋所有章節的標題和摘要",
    searchHint: "搜尋章節",
    found: (count, total) => `共 ${total} 章，找到 ${count} 章`,
    empty: "沒有符合的章節",
    all: (count) => `全部 ${count}`,
    highlights: (count) => `重點 ${count} 章`,
    watchTime: (minutes, seconds) => minutes === 0 ? `共 ${seconds} 秒` : seconds === 0 ? `共 ${minutes} 分鐘` : `共 ${minutes}分${seconds}秒`,
    footage: (time) => `重點章節在原片中共 ${time}`,
    digest: "展開摘要",
    titles: "收合摘要",
    label: "章節",
    key: "重點",
    heading: (count, keyCount) => (keyCount > 0 && keyCount < count ? `共 ${count} 章，${keyCount} 章是重點` : `共 ${count} 章`),
    total: (time) => `全長 ${time}`,
  },

  verdict: {
    rewatch: "回看價值",
    why: "評分依據",
    criteria: {
      detail: ["原片補充", "很少", "有例子", "有完整過程"],
      evidence: ["論據支持", "較少", "部分", "較充分"],
      density: ["資訊密度", "較低", "適中", "較高"],
      spread: ["回看範圍", "集中在一兩處", "分布在幾段", "貫穿全片"],
    },
    evidenceNote: "評分只依據現有資料，相關說法未經獨立查證。",
    stars: (stars: number, name: string) => `回看價值 ${stars} 星，滿分 5 星，${name}`,
    label: "核心結論",
    stale: "根據舊字幕",
    incomplete: "不完整",
    basis: {
      transcript: "根據字幕",
      "official-summary": "根據 B 站官方總結，沒有通讀字幕",
      "title-description": "根據標題和簡介",
      "legacy-unknown": "依據不明（舊版）",
    },
  },

  activation: {
    protection:"簡幕會自動在本機加密學習資料，不必另設密碼。能使用這個瀏覽器設定檔的人仍可讀取這些資料。鎖定 API 金鑰只會限制使用模型服務。",
    intro: "簡幕會讀取已啟用網站的影片資訊、字幕和播放狀態，協助你閱讀摘要、核對原文。YouTube 需要另外授權。",
    full: "查看讀取範圍、用途與保存期限",
    sections: { read: "會讀取什麼", purpose: "用來做什麼", store: "本機存什麼" },
    title: "簡幕會讀取哪些資訊？",
    titleUpdated: "簡幕需要讀取新的內容",
    confirm: "啟用簡幕",
    confirmUpdated: "繼續使用簡幕",
    saving: "正在啟用",
    footnote: "啟用後，簡幕可以從影片網站讀取資料。向模型服務傳送內容需要另行同意。",
    showFull: "查看完整說明",
  },

  stale: {
    title: "簡幕需要重新載入",
    impact: "簡幕已更新，背景程式仍在執行舊版。請重新載入簡幕後再使用這個頁面。筆記和概覽會保留。若未勾選「使用通行密鑰加密儲存」，之後需要重新輸入 API 金鑰。",
    reload: "重新載入簡幕",
    note: "重新載入時會關閉所有簡幕頁面，之後可再開啟。",
  },

  autoPaused: {
    reasons: {
      quota: "API 額度用完了，「開啟時產生概覽」已暫停",
      key: "API 金鑰遭拒，已暫停自動產生概覽。更新金鑰後請點選「恢復」。",
      "local-origin": "本機服務拒絕請求，自動產生概覽已暫停。",
    },
    resume: "恢復",
  },

  setup: {
    login: "登入 B 站後點選「重試」，或直接匯入字幕。兩種方式都不需要 API 金鑰。",
    notice: {
      key: "API 金鑰已清除，請重新填寫。下次可選擇「使用通行密鑰加密儲存」。",
      consent: "可以直接查看字幕。若要使用概覽和問答，請先同意資料說明。",
      none: "可以直接查看字幕。若要使用概覽和問答，請先設定 AI 服務。",
    },
    reason: {
      key: "先在設定頁重新填寫 API 金鑰",
      consent: "先在設定頁同意資料說明",
      none: "請先設定 AI 服務",
    },
    card: {
      key: "API 金鑰已清除，請重新填寫。下次可選擇「使用通行密鑰加密儲存」。",
      consent: "若要生成概覽，請先在設定頁同意資料說明。",
      none: "若要生成概覽，請先設定 AI 服務。",
    },
    action: {
      key: "重新填寫金鑰",
      consent: "查看資料說明",
      none: "設定 AI 服務",
    },
  },
};
