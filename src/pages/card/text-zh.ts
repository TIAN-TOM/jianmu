// 播放页卡片的界面文案，简体这份。它定下文案表的形状（CardText），英文那份（text-en.ts）和繁体那份（text-hant.ts）必须满足同一个类型。
// 模块顶层只放字面量和函数。带变量的文案写成函数。官方总结、章节名、结论这些内容不在这里，原样显示。
import type { OfficialSummaryView } from "../../shared/messages/transcript.ts";

export const CARD_ZH = {
  title: "简幕总结卡片",
  /** 头部写的名字。 */
  name: "简幕",
  expand: "展开总结卡片",
  collapse: "收起总结卡片",
  moreActions: "更多操作",
  settings: "设置",
  openPanel: "打开侧边栏",
  overview: "AI 概览",
  official: "B 站官方总结",
  // 没有官方总结是常态，不占一行；要登录、没读到、还在读才说。
  officialNotes: {
    "need-login": "请先登录 B 站，再查看官方总结。",
    failed: "暂时无法读取 B 站的官方总结。",
    pending: "正在读取 B 站的官方总结…",
  } satisfies Readonly<Partial<Record<OfficialSummaryView["status"], string>>>,
  section: (index: number) => `第 ${index} 段`,
  less: "收起",
  showAll: "展开全部",
  showAllSections: (count: number) => `展开全部 ${count} 段`,
  reachedEnd: "已经到底了",
  scrollPage: "把鼠标移出卡片，就能继续滚动网页。",
  backToTop: "回到顶部",
  chapterCount: (count: number) => `共 ${count} 章`,
  toChapter: (position: string, title: string) => `回到当前章节 ${position}，${title}`,
  stopping: "正在停止…",
  chunksDone: (done: number, total: number) => `已处理 ${done}/${total}`,
  auto: (progress: string) => `自动生成 · ${progress}`,
  autoStarting: "正在自动生成概览…",
  preparing: "正在准备…",
  stop: "停止",
  verdictFromOfficial: "提炼官方总结（省额度）",
  retry: "重试",
  regenerateNote: "会再次使用 API 额度",
  regenerateCost: "重新生成概览会再次使用 API 额度。",
  regenerateConfirm: "确认重新生成",
  regenerateTooSoon: "这个视频在卡片里每 10 分钟只能重新生成一次概览。这次没有使用 API 额度，请稍后再试。",
  regenerateKept: "未能生成新的核心结论，已保留原来的概览。",
  regenerateStopped: "已停止生成，原来的概览不变。",
  cancel: "取消",
  askTooFast: "卡片已达到每分钟的请求上限。问题没有发出，也没有使用 API 额度。请等一分钟再试。",
  askJoined: "正在回答这个问题。回答完成后，可以在「问答」里查看。",
  openSettingsFailed: "没能打开设置页。可以在浏览器的扩展管理页打开简幕的设置。",

  // 卡片模型写的状态，按写出来那一刻的界面语言写。
  noCaptions: "这个视频没有可用的字幕。你可以在「字幕」里导入字幕文件。",
  needLogin: "登录 B 站后就能读取字幕。也可以自己导入字幕文件。",
  notRead: "请先在「字幕」里点「读取字幕」，再生成概览。",
  notVideo: "这里不是视频播放页。",
  loading: "正在读取视频总结…",
  loadTimeout: "读取视频总结超时，请重试。",
  wrongVideo: "读到的不是当前视频的数据。",
  stopped: "已停止生成。",
  saveFailed: "概览已生成，但未能保存到本机。下次可能需要重新生成。",
  stoppedSaved: (saved: number, total: number) => `已停止生成，已保存 ${saved}/${total} 段。点击「补上缺的部分」可继续。`,
  chaptersFirst: "正在整理章节，接下来会提炼核心结论。",
  noTab: "无法确认卡片所在的标签页。请打开侧边栏查看总结。",
  panelRefused: "无法从卡片打开侧边栏。请点击浏览器工具栏上的简幕图标。",
  /** 收起那一行上临时说的话。 */
  panelRefusedNote: "请点工具栏上的简幕图标",
};

export type CardText = typeof CARD_ZH;
