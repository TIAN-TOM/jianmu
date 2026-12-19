// 侧边栏的界面文案，繁体这份。形状由简体那份（text-zh.ts）定，少一条、多一条或者函数签名不一样，类型检查就报错。
// 构建开关保护的功能的文案不放这里，见 text-zh.ts 开头。模块顶层只放字面量和函数。
import type { PanelText } from "./text-zh.ts";

export const PANEL_HANT: PanelText = {
  title: "簡幕",
  loading: "正在讀取…",
  retry: "重試",
  stop: "停止",
  cancel: "取消",
  inUse: "使用中",
  notFound: (query) => `找不到「${query}」`,
  optionsFailed: "打不開設定頁，可以在擴充功能管理裡打開簡幕的選項。",
  remembered: (author, study) => `已記住：${author ? `${author}的影片` : "這個頻道的影片"}以後先進${study ? "精讀" : "速讀"}`,
  forget: "不記",
  forgotten: (bilibili) => (bilibili ? "好，不記這位 UP 主" : "好，不記這個頻道"),
  forgetFailed: "沒能取消記住，再點一次試試",
  copied: "已複製",
  copyFailed: "沒能複製，瀏覽器拒絕存取剪貼簿",

  head: {
    loadingVideo: "正在讀取影片",
    switchTrack: "換字幕語言",
    imported: (fileName) => `匯入：${fileName}`,
    notes: "筆記",
  },

  noVideo: {
    title: "打開一部 B 站影片",
    impact: "登入 B 站，開啟有字幕的影片。也可以匯入自己的字幕檔。",
    study: "不需要金鑰。按 / 搜尋字幕，點選時間回看片段。選取文字就能儲存筆記。",
    skim: "設定好模型服務後，產生概覽就能按章節閱讀重點。產生概覽和提問可能會產生費用。",
  },

  dock: {
    open: "開啟問答並保留草稿",
    history: "問答紀錄",
    saveNote: "存筆記",
    noPosition: "還不知道播放到哪裡，等影片頁連上簡幕再記",
  },

  notices: {
    connect: "影片頁還沒連上簡幕。若網頁已載入完畢，請重新整理影片頁。",
    reloadPage: "重新整理影片頁",
    switchedToStudy: "已切到精讀",
    backToSkim: "回到速讀",
  },

  player: {
    VIDEO_CHANGED: "頁面上的影片已經換了，重新整理側邊欄或回到原來的影片再試。",
    AD_PLAYING: "正在播廣告，等廣告播完再跳。",
    NO_VIDEO: "頁面上找不到影片。",
    UNREACHABLE: "影片頁還沒連上簡幕，重新整理影片頁後才能跳轉。",
  },

  batch: {
    label: "本視窗全部生成",
    counting: "正在清點本視窗的影片…",
    notice: (concurrency) => `確認以後逐一讀取字幕、交給你設定的模型服務生成概覽，會用掉 API 額度；同時進行的請求最多 ${concurrency} 個。關掉側邊欄也會繼續做完。`,
    start: (count) => `開始生成 ${count} 部`,
    gotIt: "知道了",
    progressLabel: "本視窗的進度",
    stopping: "正在停止…",
    stopAll: "全部停止",
    canceled: "已停止",
    failed: "生成失敗",
    partialLabel: "不完整的概覽",
    partialReason: "有一部分沒有生成出來，切到這部影片點選「補上缺的部分」",
    stopped: (reason) => `這一批停下了。${reason}`,
    empty: "本視窗沒有打開的影片。",
    head: (total, existing, running, todo) => {
      const head = `本視窗有 ${total} 部影片`;
      const skipped = [existing ? `${existing} 部已有概覽` : "", running ? `${running} 部正在生成` : ""].filter(Boolean);
      if (!todo) return `${head}，${skipped.join("、")}，沒有要新生成的。`;
      const fresh = `要新生成 ${todo} 部。`;
      if (!skipped.length) return `${head}，${fresh}`;
      if (skipped.length === 1) return `${head}，略過 ${skipped[0]}的，${fresh}`;
      return `${head}，略過 ${existing + running} 部（${skipped.join("、")}），${fresh}`;
    },
    openEach: (count, head) =>
      head ? `${head}另有 ${count} 部 YouTube 影片需要逐一打開，在影片頁上點選讀取字幕。` : `本視窗的 ${count} 部 YouTube 影片需要逐一打開，在影片頁上點選讀取字幕。`,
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
      "rate-limited": "被 B 站限流，後面的沒有再讀，過幾分鐘再個別重試。",
      "need-login": "B 站要求先登入，後面的沒有再讀，登入後再個別重試。",
      source: "B 站傳回的內容看不懂，後面的沒有再讀，過一陣子再個別重試。",
    },
  },

  guides: {
    official: "B 站官方總結",
    creator: "UP 主分段",
    queued: "B 站目前沒有這部影片的官方總結。",
    needLogin: "登入 B 站以後才看得到官方總結。",
    failed: "這次沒有取得官方總結，過一會兒會再試。",
    pending: "正在取得官方總結…",
  },

  skim: {
    brief: "速覽",
    overviewRead: "重點整理",
    chronology: "逐章細讀",
    checkCondition: "請對照本章的適用條件。",
    checkConclusion: "章節說法不同，請對照原片。",
    checkPercent: (label) => `字幕裡沒找到「${label}」這一寫法，請核對結論中的數字。`,
    checkFigure: (claim, source) => `摘要寫的是「${claim}」，本章字幕中出現的是「${source}」。請核對原文。`,
    checkTimings: "兩項耗時相差較大，請核對各自對應的對象。",
    sourceText: "字幕原文",
    savedQuote: "概覽摘錄",
    profiles: {
      tutorial: { label: "操作指南", first: "準備工作", second: "操作步驟", third: "驗證與除錯" },
      interview: { label: "訪談重點", first: "提問與觀點", second: "理由與經歷", third: "分歧與回應" },
      lesson: { label: "知識整理", first: "概念與定義", second: "原理與推導", third: "應用與例子" },
      news: { label: "事件整理", first: "事件進展", second: "各方說法", third: "待查證與預測" },
      review: { label: "評測重點", first: "適用對象", second: "測試與對照", third: "優缺點與取捨" },
      documentary: { label: "紀實脈絡", first: "時代背景", second: "人物經歷", third: "轉折與影響" },
    },
    sections: { limits: "條件與更正", points: "核心重點", examples: "例子與對照", context: "相關內容" },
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
    selection: (count: number, total: number) => count ? `選讀 ${count}/${total} 章` : "只讀結論",
    timingHint: "依結論、章節和摘錄的字數估算，不含回看和手動展開的原文。切換不消耗額度。",
    saveAsNote: "存為筆記",
    savedNote: "已儲存",
    chapterCues: "這一段的字幕",
    quotes: "金句",
    verdictFromOfficial: "從官方總結擷取重點",
    verdictFromOfficialNote: "只傳送一次小請求，不通讀字幕",
    nothingToExport: "還沒有可以匯出的內容",
    generating: (done, total) => `正在生成概覽 ${done}/${total}`,
    generatingPlain: "正在生成概覽…",
    stopGenerating: "停止生成",
    saveFailed: "概覽已經生成，但沒能存進本機。",
    canceled: "停在中途，做完的已經存下來了。",
    overviewLabel: "模型生成的概覽",
    needTranscript: "要先讀到字幕",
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
    incomplete:"部分目錄無法讀取，以下筆記可能不完整。",
    searching:"正在搜尋…",damaged:(n:number)=>`有 ${n} 筆筆記暫時無法開啟，原始記錄已保留。`,unsaved:"尚未儲存。內容已留在目前頁面，請重試或複製。", retry:"重試",copy:"複製",plain:"匯出的 Markdown 檔案未加密，請妥善保管。",
    saved: "已存為筆記",
    duplicate: "這個時間點已經有一則筆記",
    deleted: "已刪除這則筆記",
    scopes: { video: "本影片", all: "全部" },
    scopeLabel: "筆記範圍",
    polishing: "正在潤飾",
    actions: "筆記操作",
    edit: "編輯",
    delete: "刪除",
    deleteHint: "刪了就找不回來",
    copyText: "複製正文",
    copyLink: "複製連結",
    content: "筆記內容",
    save: "儲存",
    nothingToExport: "沒有可以匯出的筆記",
    exportFailed: "未能讀取所有筆記，沒有匯出檔案。請檢查筆記後再試一次。",
    allNotes: "全部筆記",
    count: (count) => `${count} 則`,
    exportMarkdown: "匯出 Markdown",
    searchPlaceholder: "搜尋筆記、標題或 UP 主",
    searchLabel: "搜尋筆記",
    emptyTitle: "還沒有筆記",
    emptyImpact: "在「精讀」中選取字幕，點選「摘錄到筆記」。也可以在影片播放頁按 n 記下目前的時間點。",
  },

  qa: {
    title: "問答",
    actions: "問答操作",
    delete: "刪除",
    deleted: "已刪除這則問答",
    copyAnswer: "複製回答",
    citations: "引用的字幕",
    ask: "提問",
    hint: "每個問題單獨回答，追問時請把問題寫完整。",
    emptyTitle: "還沒有問答",
    failed: "沒能回答這個問題。",
    pending: "正在回答一個問題",
  },

  transcript: {
    modes: { original: "原文", translated: "譯文", bilingual: "雙語" },
    explain: "AI 解釋",
    explainTitle: (selection) => `解釋：${selection}`,
    explaining: "正在請模型解釋…",
    translateHint: "會請模型翻譯還沒譯過的段落，要用 API 額度；關掉側邊欄也會譯完",
    file: "字幕",
    copied: "已複製全部字幕",
    reload: "重新讀取字幕",
    reloadHint: "不看本機快取",
    copyAll: "複製全部字幕",
    copyExcerpt: "複製引用",
    saveExcerpt: "摘錄到筆記",
    copiedExcerpt: "已複製選取的文字和影片時間連結",
    importedSource: "匯入字幕",
    tidiedSource: "整理後",
    originalCount: (n) => `${n} 段尚未翻譯，保留原文`,
    exportSrt: "匯出 SRT",
    exportSrtHint: (mode) => `內容跟著${mode}檢視`,
    importFile: "匯入字幕檔案",
    importHint: "SRT 或 VTT。備份不含匯入字幕，請保留原始檔案。",
    removeImport: "移除匯入的字幕",
    removeImportHint: "換回影片網站的字幕",
    imported: (fileName) => `已匯入 ${fileName}，只存在這台電腦上`,
    removed: "已換回影片網站的字幕",
    segments: (count) => `共 ${count} 段`,
    view: "字幕檢視",
    search: "搜尋字幕",
    more: "更多字幕操作",
    tidying: (done, total) => `正在整理字幕 ${done}/${total} 段，關掉側邊欄也會繼續`,
    tidyingPlain: "正在整理字幕…",
    tidy: "整理字幕",
    tidyNote: "補標點、改同音錯字，要用 API 額度，長影片大約和翻譯一遍差不多；關掉側邊欄也會繼續",
    showOriginal: "看原始字幕",
    showTidied: "看整理後的字幕",
    continueTidy: "繼續整理",
    tidyUnfinished: "還有一部分沒整理完",
    tidyStopped: "整理停了",
    translating: (done, total) => `正在翻譯 ${done}/${total} 段，關掉側邊欄也會繼續`,
    translatingPlain: "正在翻譯…",
    translateUnfinished: "還有一部分沒譯完",
    translateStopped: "翻譯停了",
    continueTranslate: "繼續翻譯",
    searchPlaceholder: "搜尋字幕（原文和譯文都會搜尋）",
    matches: (count) => `找到 ${count} 段`,
    previousMatch: "上一段相符的字幕",
    nextMatch: "下一段相符的字幕",
    matchAt: (index, count) => `第 ${index} / ${count} 段`,
    backToCurrent: "回到目前這句",
    loading: "正在讀取字幕…",
    waitForPage: "影片頁連上後就能讀取字幕。等網頁載入完畢，如果還無法讀取，請檢查連線。",
    checkConnection: "檢查連線",
    readTitle: "讀取這部影片的字幕",
    read: "讀取字幕",
    manualReadHint: "先在影片頁上打開轉錄稿，等文字出來，再點選讀取。簡幕只讀取轉錄稿裡已經顯示的內容。",
    guided: (impact) => `${impact}下面是影片網站提供的導讀。`,
  },
};
