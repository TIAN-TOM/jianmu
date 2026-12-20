// 侧边栏的界面文案，简体这份。它定下文案表的形状（PanelText），英文那份（text-en.ts）和繁体那份（text-hant.ts）必须满足同一个类型。
// 构建开关保护的功能的文案不放这里：解释当前画面在 frame-text.ts，YouTube 的启用说明在 youtube-text.ts，
// 代开文字稿的说明在 open-transcript.ts，沿用同意在 carried.tsx，都只从开关分支引用。
// 模块顶层只放字面量和函数。带变量的文案写成函数。
import type { WindowRunView } from "../../shared/messages/batch.ts";
import type { PlayerFailure } from "./player.ts";
import type { TranscriptMode } from "../../shared/messages/transcript.ts";

/** 本窗口全部生成的进度里要写的几种条数。 */
export interface BatchProgress {
  readonly total: number;
  readonly completed: number;
  readonly partial: number;
  readonly failed: number;
  readonly canceled: number;
  readonly skipped: number;
}

export const PANEL_ZH = {
  title: "简幕",
  loading: "正在加载…",
  retry: "重试",
  stop: "停止",
  cancel: "取消",
  inUse: "使用中",
  notFound: (query: string) => `没有找到「${query}」`,
  optionsFailed: "无法打开设置。请在浏览器的扩展管理页找到简幕，再打开设置。",
  remembered: (author: string, study: boolean) => `以后默认用「${study ? "精读" : "速读"}」打开${author ? `${author}的视频` : "这个频道的视频"}。`,
  forget: "清除偏好",
  forgotten: (bilibili: boolean): string => (bilibili ? "已清除这个 UP 主的阅读偏好" : "已清除这个频道的阅读偏好"),
  forgetFailed: "未能清除阅读偏好，请重试。",
  copied: "已复制",
  copyFailed: "没能复制，浏览器不允许访问剪贴板",

  head: {
    loadingVideo: "正在加载视频",
    switchTrack: "换字幕语言",
    imported: (fileName: string) => `导入：${fileName}`,
    notes: "笔记",
  },

  noVideo: {
    title: "打开一个 B 站视频",
    impact: "登录 B 站，打开有字幕的视频。也可以导入自己的字幕文件。",
    study: "不用 API 密钥。按 / 搜索字幕，点时间回看原片。选中文字就能存笔记。",
    skim: "设置模型服务后，可以生成概览，按章节读重点。生成概览和提问可能产生费用。",
  },

  dock: {
    open: "打开问答并保留草稿",
    history: "问答记录",
    saveNote: "存笔记",
    noPosition: "暂时无法获取播放位置。请等视频页连接后再试。",
  },

  notices: {
    dismiss: "关闭提示",
    connect: "正在等待视频页连接。若已加载完，请刷新。",
    reloadPage: "刷新",
    switchedToStudy: "已切到精读",
    backToSkim: "回到速读",
  },

  player: {
    VIDEO_CHANGED: "页面上的视频已经换了，刷新侧边栏或回到原视频再试。",
    AD_PLAYING: "正在播放广告，请等广告结束后再试。",
    NO_VIDEO: "页面上没找到视频。",
    UNREACHABLE: "视频页尚未连接。请刷新视频页后再试。",
  } satisfies Readonly<Record<PlayerFailure, string>>,

  batch: {
    label: "本窗口全部生成",
    counting: "正在统计当前窗口的视频数量…",
    notice: (concurrency: number) => `确认后，简幕会逐个读取字幕，发送给你设置的模型服务生成概览。这会使用 API 额度，最多同时发送 ${concurrency} 个请求。关闭侧边栏后仍会继续。`,
    start: (count: number) => `开始生成 ${count} 个`,
    gotIt: "知道了",
    progressLabel: "本窗口的进度",
    stopping: "正在停止…",
    stopAll: "全部停止",
    canceled: "已停止",
    failed: "生成失败",
    partialLabel: "不完整的概览",
    partialReason: "部分内容生成失败。请打开对应视频，点击「补上缺的部分」。",
    stopped: (reason: string) => `已停止批量生成。${reason}`,
    empty: "本窗口没有打开的视频。",
    /** 确认前的说明：本窗口几个视频（不算要逐个打开的）、跳过几个、要新生成几个。 */
    head: (total: number, existing: number, running: number, todo: number): string => {
      const head = `本窗口有 ${total} 个视频`;
      const skipped = [existing ? `${existing} 个已有概览` : "", running ? `${running} 个正在生成` : ""].filter(Boolean);
      if (!todo) return `${head}，${skipped.join("、")}，无需再生成概览。`;
      const fresh = `将生成 ${todo} 份概览。`;
      if (!skipped.length) return `${head}，${fresh}`;
      if (skipped.length === 1) return `${head}。跳过 ${skipped[0]}的视频后，${fresh}`;
      return `${head}，将跳过 ${existing + running} 个（${skipped.join("、")}）。${fresh}`;
    },
    /** 要逐个打开的 YouTube 视频，head 是前面那句（没有时是空串）。 */
    openEach: (count: number, head: string) =>
      head ? `${head}另有 ${count} 个 YouTube 视频需要逐个打开，在视频页上点「读取字幕」。` : `本窗口的 ${count} 个 YouTube 视频需要逐个打开，在视频页上点「读取字幕」。`,
    progress: (counts: BatchProgress): string => {
      const parts = [`本窗口：已完成 ${counts.completed} / ${counts.total}`];
      if (counts.partial) parts.push(`其中 ${counts.partial} 个不完整`);
      if (counts.failed) parts.push(`失败 ${counts.failed}`);
      if (counts.canceled) parts.push(`已停止 ${counts.canceled}`);
      if (counts.skipped) parts.push(`跳过 ${counts.skipped}`);
      return parts.join("，");
    },
    withStop: (progress: string, stop: string) => `${progress}。${stop}`,
    stop: {
      "rate-limited": "B 站暂时限制了请求频率，其余视频尚未读取。请过几分钟再逐个重试。",
      "need-login": "B 站要求登录，其余视频尚未读取。请登录后逐个重试。",
      source: "简幕无法识别 B 站返回的内容，其余视频尚未读取。请稍后逐个重试。",
    } satisfies Readonly<Record<NonNullable<WindowRunView["stop"]>, string>>,
  },

  guides: {
    official: "B 站官方总结",
    creator: "UP 主分段",
    queued: "B 站现在没有这个视频的官方总结。",
    needLogin: "登录 B 站以后才看得到官方总结。",
    failed: "暂时无法获取官方总结，简幕稍后会自动重试。",
    pending: "正在获取官方总结…",
  },

  skim: {
    brief: "速览",
    overviewRead: "要点梳理",
    chronology: "按章细读",
    checkCondition: "请对照本章的适用条件。",
    checkConclusion: "本章的说法可能与结论不一致，请核对原视频。",
    checkPercent: (label: string) => `字幕里没找到「${label}」这种写法，请核对结论中的数字。`,
    checkFigure: (claim: string, source: string) => `摘要写的是「${claim}」，本章字幕中出现的是「${source}」。请核对原文。`,
    checkTimings: "这两项用时相差较大，请核对各自指的是什么。",
    sourceText: "字幕原文",
    savedQuote: "概览摘录",
    profiles: {
      tutorial: { label: "操作指南", first: "准备工作", second: "操作步骤", third: "验证与排错" },
      interview: { label: "访谈要点", first: "提问与观点", second: "理由与经历", third: "分歧与回应" },
      lesson: { label: "知识梳理", first: "概念与定义", second: "原理与推导", third: "应用与例子" },
      news: { label: "事件梳理", first: "事件进展", second: "各方说法", third: "待核实与预测" },
      review: { label: "评测要点", first: "适用人群", second: "测试与对照", third: "优缺点与取舍" },
      documentary: { label: "纪实脉络", first: "时代背景", second: "人物经历", third: "转折与影响" },
    },
    sections: { limits: "条件与更正", points: "核心要点", examples: "例子与对照", context: "相关内容" },
    reviewVerdict: "回看结论",
    backToReading: "回到原处",
    readingTime: "阅读时间",
    shortRead: "30 秒",
    mediumRead: "3 分钟",
    deepRead: "10 分钟",
    fullRead: "不限",
    estimate: (seconds: number) => {
      const min = Math.floor(seconds / 60);
      const sec = seconds % 60;
      return ["约", min ? `${min} 分` : "", sec ? `${sec} 秒` : ""].filter(Boolean).join(" ");
    },
    selection: (count: number, total: number) => count ? `选读 ${count}/${total} 章` : "只看结论",
    timingHint: "阅读时间按结论、章节、金句和字幕摘录的字数估算，不含回看视频和手动展开的原文。切换阅读时间不消耗 API 额度。",
    saveAsNote: "存为笔记",
    savedNote: "已保存",
    chapterCues: "这一段的字幕",
    quotes: "金句",
    verdictFromOfficial: "从官方总结提炼要点",
    verdictFromOfficialNote: "不发送字幕，会使用 API 额度。",
    nothingToExport: "还没有可以导出的内容",
    generating: (done: number, total: number) => `正在生成概览，已处理 ${done}/${total}`,
    generatingPlain: "正在生成概览…",
    stopGenerating: "停止生成",
    saveFailed: "概览已生成，但未能保存到本机。",
    canceled: "已停止生成，仍可查看已完成的部分。",
    overviewLabel: "模型生成的概览",
    needTranscript: "需要先加载字幕",
    exportStudy: "导出学习稿",
    exportScope: "包含本视频的全部笔记，文件未加密。",
    transcriptLabel: "字幕",
  },

  study: {
    currentChapter: "当前章节",
    jumpToChapter: (time: string) => `跳到这一章开头 ${time}`,
    place: (index: number, count: number, time: string) => `第 ${index} 章，共 ${count} 章，${time} 开始`,
  },

  notes: {
    incomplete:"部分笔记索引无法读取，笔记列表可能不完整。",
    searching:"正在搜索…",damaged:(n:number)=>`有 ${n} 条笔记暂时无法打开，原记录已保留。`,unsaved:"还没保存。内容还在当前页面，请重试或复制。", retry:"重试",copy:"复制",plain:"导出的 Markdown 文件未加密，请妥善保管。",
    saved: "已存为笔记",
    duplicate: "这个时间点已经有一条笔记",
    deleted: "已删除这条笔记",
    scopes: { video: "本视频", all: "全部" },
    scopeLabel: "笔记范围",
    polishing: "正在润色",
    actions: "笔记操作",
    edit: "编辑",
    delete: "删除",
    deleteHint: "删除后无法恢复",
    copyText: "复制正文",
    copyLink: "复制链接",
    content: "笔记内容",
    save: "保存",
    nothingToExport: "没有可以导出的笔记",
    exportFailed: "部分笔记无法读取，没有导出文件。请检查笔记后重试。",
    allNotes: "全部笔记",
    count: (count: number) => `${count} 条`,
    exportMarkdown: "导出 Markdown",
    searchPlaceholder: "搜索笔记、视频标题或作者",
    searchLabel: "搜索笔记",
    emptyTitle: "还没有笔记",
    emptyImpact: "在「精读」中选中字幕，点击「摘录到笔记」。也可以在视频页按 N，在当前时间点记笔记。",
  },

  qa: {
    title: "问答",
    actions: "问答操作",
    delete: "删除",
    deleted: "已删除这条问答",
    copyAnswer: "复制回答",
    citations: "引用的字幕",
    ask: "提问",
    hint: "回答时不会参考之前的问答。追问时，请在问题里补上相关信息。",
    emptyTitle: "还没有问答",
    failed: "暂时无法回答这个问题。",
    pending: "正在回答…",
  },

  transcript: {
    modes: { original: "原文", translated: "译文", bilingual: "双语" } satisfies Readonly<Record<TranscriptMode, string>>,
    explain: "AI 解释",
    explainTitle: (selection: string) => `解释：${selection}`,
    explaining: "正在生成解释…",
    translateHint: "模型只翻译尚未翻译的字幕，会使用 API 额度。关闭侧边栏后仍会继续。",
    file: "字幕",
    copied: "已复制全部字幕",
    reload: "重新读取字幕",
    reloadHint: "跳过本机缓存",
    copyAll: "复制全部字幕",
    copyExcerpt: "复制引用",
    saveExcerpt: "摘录到笔记",
    copiedExcerpt: "已复制选中的文字和视频时间链接",
    importedSource: "导入字幕",
    tidiedSource: "整理后",
    originalCount: (n: number) => `${n} 段未翻译，保留原文`,
    exportSrt: "导出 SRT",
    exportSrtHint: (mode: string) => `内容与${mode}视图一致`,
    importFile: "导入字幕文件",
    importHint: "支持 SRT 和 VTT。备份不含导入的字幕，请保留原文件。",
    removeImport: "移除导入的字幕",
    removeImportHint: "换回视频网站的字幕",
    imported: (fileName: string) => `已导入 ${fileName}，只保存在这台电脑上`,
    removed: "已换回视频网站的字幕",
    segments: (count: number) => `共 ${count} 段`,
    view: "字幕视图",
    search: "搜索字幕",
    more: "更多字幕操作",
    tidying: (done: number, total: number) => `正在整理字幕 ${done}/${total} 段。关闭侧边栏后仍会继续。`,
    tidyingPlain: "正在整理字幕…",
    tidy: "整理字幕",
    tidyNote: "模型会补上标点，纠正明显的同音错字。整理长视频消耗的 API 额度与翻译一遍大致相同。关闭侧边栏后仍会继续。",
    showOriginal: "看原始字幕",
    showTidied: "看整理后的字幕",
    continueTidy: "继续整理",
    tidyUnfinished: "部分字幕尚未整理",
    tidyStopped: "整理已停止",
    translating: (done: number, total: number) => `正在翻译 ${done}/${total} 段。关闭侧边栏后仍会继续。`,
    translatingPlain: "正在翻译…",
    translateUnfinished: "部分字幕尚未翻译",
    translateStopped: "翻译已停止",
    continueTranslate: "继续翻译",
    searchPlaceholder: "搜索字幕（含译文和整理版）",
    matches: (count: number) => `找到 ${count} 段`,
    previousMatch: "上一段匹配字幕",
    nextMatch: "下一段匹配字幕",
    matchAt: (index: number, count: number) => `第 ${index} / ${count} 段`,
    backToCurrent: "回到当前句",
    loading: "正在读取字幕…",
    waitForPage: "正在等待视频页连接。如果页面已加载完，请点击「检查连接」。",
    checkConnection: "检查连接",
    readTitle: "读取这个视频的字幕",
    read: "读取字幕",
    manualReadHint: "请先在视频页打开文字稿。等文字显示后，点击「读取字幕」。",
    guided: (impact: string) => `${impact}你仍可在下方查看官方总结。`,
  },
};

export type PanelText = typeof PANEL_ZH;
