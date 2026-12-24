import { READING_HANT } from "../shared/reading-text-hant.ts";
// 侧边栏的界面文案，繁体这份。形状由简体那份（text-zh.ts）定，少一条、多一条或者函数签名不一样，类型检查就报错。
// 构建开关保护的功能的文案不放这里，见 text-zh.ts 开头。模块顶层只放字面量和函数。
import type { PanelText } from "./text-zh.ts";

export const PANEL_HANT: PanelText = {
  title: "簡幕",
  loading: "載入中…",
  retry: "重試",
  stop: "停止",
  cancel: "取消",
  inUse: "使用中",
  notFound: (query) => `找不到「${query}」`,
  optionsFailed: "無法開啟設定。請到瀏覽器的擴充功能管理頁面開啟簡幕設定。",
  remembered: (author, study) => `日後預設以「${study ? "精讀" : "速讀"}」開啟${author ? `${author}的影片` : "這個頻道的影片"}。`,
  forget: "清除偏好",
  forgotten: (bilibili) => (bilibili ? "已清除這位 UP 主的閱讀偏好" : "已清除這個頻道的閱讀偏好"),
  forgetFailed: "無法清除閱讀偏好，請重試。",
  copied: "已複製",
  copyFailed: "複製失敗，瀏覽器不允許存取剪貼簿。",

  head: {
    loadingVideo: "正在載入影片",
    switchTrack: "換字幕語言",
    imported: (fileName) => `匯入：${fileName}`,
    notes: "筆記",
  },

  noVideo: {
    title: "打開一部 B 站影片",
    impact: "登入 B 站，開啟有字幕的影片。也可以匯入自己的字幕檔。",
    study: "不需要 API 金鑰。按 / 搜尋字幕，點選時間回看片段。選取文字就能儲存筆記。",
    shortStudy: "按 / 搜尋字幕，點選時間回看。不需 API 金鑰。",
    skim: "設定模型服務後，就能生成概覽，依章節閱讀重點。生成概覽和提問可能產生費用。",
    shortSkim: "按章節閱讀重點。生成概覽和提問會使用 API 額度。",
  },

  dock: {
    open: "開啟問答並保留草稿",
    history: "問答紀錄",
    saveNote: "存筆記",
    noPosition: "暫時無法取得播放位置。請等影片頁面連線後再試。",
  },

  notices: {
    dismiss: "關閉提示",
    connect: "正在等候影片頁面連線。若已載入，請重新整理。",
    reloadPage: "重新整理",
    switchedToStudy: "已切到精讀",
    backToSkim: "回到速讀",
  },

  player: {
    VIDEO_CHANGED: "頁面上的影片已經換了，重新整理側邊欄或回到原來的影片再試。",
    AD_PLAYING: "正在播放廣告，請等廣告結束後再試。",
    NO_VIDEO: "頁面上找不到影片。",
    UNREACHABLE: "影片頁面尚未連線。請重新整理影片頁面後再試。",
  },

  batch: {
    label: "本視窗全部生成",
    counting: "正在統計這個視窗的影片數量…",
    notice: (concurrency) => `確認後，簡幕會逐一讀取字幕，傳給你設定的模型服務生成概覽。這會使用 API 額度，最多同時傳送 ${concurrency} 個請求。關閉側邊欄後仍會繼續。`,
    start: (count) => `開始生成 ${count} 部`,
    gotIt: "知道了",
    progressLabel: "本視窗的進度",
    stopping: "正在停止…",
    stopAll: "全部停止",
    canceled: "已停止",
    failed: "生成失敗",
    partialLabel: "不完整的概覽",
    partialReason: "部分內容生成失敗。請開啟該影片並點選「補上缺的部分」。",
    stopped: (reason) => `已停止批次生成。${reason}`,
    empty: "本視窗沒有打開的影片。",
    head: (total, existing, running, todo) => {
      const head = `本視窗有 ${total} 部影片`;
      const skipped = [existing ? `${existing} 部已有概覽` : "", running ? `${running} 部正在生成` : ""].filter(Boolean);
      if (!todo) return `${head}，${skipped.join("、")}，不必再生成概覽。`;
      const fresh = `將生成 ${todo} 份概覽。`;
      if (!skipped.length) return `${head}，${fresh}`;
      if (skipped.length === 1) return `${head}。略過 ${skipped[0]}的影片後，${fresh}`;
      return `${head}，會略過 ${existing + running} 部（${skipped.join("、")}）。${fresh}`;
    },
    openEach: (count, head) =>
      head ? `${head}另有 ${count} 部 YouTube 影片需要逐一打開，在影片頁上點選「讀取字幕」。` : `本視窗的 ${count} 部 YouTube 影片需要逐一打開，在影片頁上點選「讀取字幕」。`,
    progress: (counts) => {
      const parts = [`本視窗：已完成 ${counts.completed} / ${counts.total}`];
      if (counts.partial) parts.push(`其中 ${counts.partial} 部不完整`);
      if (counts.failed) parts.push(`失敗 ${counts.failed}`);
      if (counts.canceled) parts.push(`已停止 ${counts.canceled}`);
      if (counts.skipped) parts.push(`略過 ${counts.skipped}`);
      return parts.join("，");
    },
    withStop: (progress, stop) => `${progress}。${stop}`,
    stop: {
      "rate-limited": "B 站暫時限制了請求頻率，尚未讀取其餘影片。請等幾分鐘再逐一重試。",
      "need-login": "B 站要求登入，尚未讀取其餘影片。請登入後逐一重試。",
      source: "簡幕無法辨識 B 站傳回的內容，尚未讀取其餘影片。請稍後逐一重試。",
    },
  },

  guides: {
    official: "B 站官方總結",
    creator: "UP 主分段",
    queued: "B 站目前沒有這部影片的官方總結。",
    needLogin: "登入 B 站以後才看得到官方總結。",
    failed: "暫時無法取得官方總結，簡幕稍後會自動重試。",
    pending: "正在取得官方總結…",
  },

  skim: {
    ...READING_HANT,
    saveAsNote: "存為筆記",
    savedNote: "已儲存",
    chapterCues: "這一段的字幕",
    quotes: "金句",
    verdictFromOfficial: "從官方總結擷取重點",
    verdictFromOfficialNote: "不傳送字幕，會使用 API 額度。",
    nothingToExport: "還沒有可以匯出的內容",
    generating: (done, total) => `正在生成概覽，已處理 ${done}/${total}`,
    generatingPlain: "正在生成概覽…",
    stopGenerating: "停止生成",
    saveFailed: "概覽已生成，但未能儲存到本機。",
    canceled: "已停止生成，仍可查看已完成的部分。",
    overviewLabel: "模型生成的概覽",
    needTranscript: "需要先載入字幕",
    exportStudy: "匯出學習稿",
    exportScope: "包含本影片的所有筆記，檔案未加密。",
    transcriptLabel: "字幕",
  },

  study: {
    currentChapter: "目前章節",
    jumpToChapter: (time) => `跳到這一章開頭 ${time}`,
    place: (index, count, time) => `第 ${index} 章，共 ${count} 章，${time} 開始`,
  },

  notes: {
    incomplete:"部分筆記索引無法讀取，筆記清單可能不完整。",
    searching:"正在搜尋…",damaged:(n:number)=>`有 ${n} 則筆記暫時無法開啟，原始紀錄已保留。`,unsaved:"尚未儲存。內容還在目前頁面，請重試或複製。", retry:"重試",copy:"複製",plain:"匯出的 Markdown 檔案未加密，請妥善保管。",
    saved: "已存為筆記",
    duplicate: "這個時間點已經有一則筆記",
    deleted: "已刪除這則筆記",
    scopes: { video: "本影片", all: "全部" },
    scopeLabel: "筆記範圍",
    polishing: "正在潤飾",
    actions: "筆記操作",
    edit: "編輯",
    delete: "刪除",
    deleteHint: "刪除後無法復原",
    copyText: "複製內文",
    copyLink: "複製連結",
    content: "筆記內容",
    save: "儲存",
    nothingToExport: "沒有可以匯出的筆記",
    exportFailed: "部分筆記無法讀取，沒有匯出檔案。請檢查筆記後再試一次。",
    allNotes: "全部筆記",
    count: (count) => `${count} 則`,
    exportMarkdown: "匯出 Markdown",
    searchPlaceholder: "搜尋筆記、影片標題或創作者",
    searchLabel: "搜尋筆記",
    emptyTitle: "還沒有筆記",
    emptyVideo: "這部影片還沒有筆記",
    emptyImpact: "在影片頁面按 N 做筆記，或在「精讀」中選取字幕，點選「摘錄到筆記」。",
  },

  qa: {
    title: "問答",
    actions: "問答操作",
    delete: "刪除",
    deleted: "已刪除這則問答",
    copyAnswer: "複製回答",
    citations: "引用的字幕",
    ask: "提問",
    failed: "無法回答這個問題。",
    pending: "正在回答…",
  },

  transcript: {
    modes: { original: "原文", translated: "譯文", bilingual: "雙語" },
    explain: "AI 解釋",
    explainTitle: (selection) => `解釋：${selection}`,
    explaining: "正在請模型解釋…",
    translateHint: "模型只翻譯尚未翻譯的字幕，會使用 API 額度。關閉側邊欄後仍會繼續。",
    viewCost: "譯文和雙語會補譯缺少的部分，使用 API 額度。關閉側邊欄後仍會繼續。",
    file: "字幕",
    copied: "已複製全部字幕",
    reload: "重新讀取字幕",
    reloadHint: "略過本機快取",
    copyAll: "複製全部字幕",
    copyExcerpt: "複製引用",
    saveExcerpt: "摘錄到筆記",
    copiedExcerpt: "已複製選取的文字和影片時間連結",
    importedSource: "匯入字幕",
    tidiedSource: "整理後",
    originalCount: (n) => `${n} 段尚未翻譯，保留原文`,
    exportSrt: "匯出 SRT",
    exportSrtHint: (mode) => `內容與${mode}檢視一致`,
    importFile: "匯入字幕檔案",
    importHint: "支援 SRT 和 VTT。備份不含匯入的字幕，請保留原始檔案。",
    removeImport: "移除匯入的字幕",
    removeImportHint: "換回影片網站的字幕",
    imported: (fileName) => `已匯入 ${fileName}，只儲存在這台電腦上`,
    removed: "已換回影片網站的字幕",
    segments: (count) => `共 ${count} 段`,
    view: "字幕檢視",
    search: "搜尋字幕",
    more: "更多字幕操作",
    tidying: (done, total) => `正在整理字幕 ${done}/${total} 段。關閉側邊欄後仍會繼續。`,
    tidyingPlain: "正在整理字幕…",
    tidy: "整理字幕",
    tidyNote: "模型會補上標點並修正明顯的同音錯字。整理長影片所需的 API 額度約等於翻譯一次。關閉側邊欄後仍會繼續。",
    showOriginal: "看原始字幕",
    showTidied: "看整理後的字幕",
    continueTidy: "繼續整理",
    tidyUnfinished: "部分字幕尚未整理",
    tidyStopped: "整理已停止",
    translating: (done, total) => `正在翻譯 ${done}/${total} 段。關閉側邊欄後仍會繼續。`,
    translatingPlain: "正在翻譯…",
    translateUnfinished: "部分字幕尚未翻譯",
    translateStopped: "翻譯已停止",
    continueTranslate: "繼續翻譯",
    searchPlaceholder: "搜尋字幕（含譯文和整理版）",
    matches: (count) => `找到 ${count} 段`,
    previousMatch: "上一段相符的字幕",
    nextMatch: "下一段相符的字幕",
    matchAt: (index, count) => `第 ${index} / ${count} 段`,
    backToCurrent: "回到目前這句",
    loading: "正在讀取字幕…",
    waitForPage: "正在等待影片頁面連線。若頁面已載入，請點選「檢查連線」。",
    checkConnection: "檢查連線",
    readTitle: "讀取這部影片的字幕",
    read: "讀取字幕",
    manualReadHint: "請先在影片頁面開啟轉錄稿。文字出現後，點選「讀取字幕」。",
    guided: (impact) => `${impact}你仍可在下方查看官方總結。`,
  },
};
