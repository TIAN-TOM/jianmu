// 卡片样张：页面测试时现编进测试用的扩展副本，不进产品包。数据都是自造的，内容故意很长。
// 地址带 #full 时是全部展开、正在生成的样子（进度行、「停止」和「侧边栏」都在），带 #collapsed 时是收起的一行，
// 带 #official 时是还没有概览、只有一段不长的官方总结，带 #setup-key 时是还没有概览、以前配好过 AI 服务但密钥清空了（说明用产品里的 cardSetupHint），
// 带 #youtube 时是 YouTube 上已有概览、本机没有字幕（没有官方总结），带 #youtube-unread 时是没有代开文字稿的构建里，YouTube 上本机既没有概览也没有字幕，
// 带 #youtube-ready 时是 YouTube 上还没有概览、字幕已经读过；带 #comments 时结论带着评论区；带 #failed-parts 时概览有两块没生成出来；
// 带 #ask 时能提问，提问接上真实的提问状态（ask.ts），后台换成本页的替身，回答带一个能点的时间点；不带时是刚打开的默认样子；
// 「展开全部」和头部操作都点得动。卡片的界面组件原样用，样式用产品的 card.css。界面语言照卡片入口那样跟着设置。
// 带 #official-late、#official-never 时接上真实的卡片模型，后台换成本页的替身：官方总结先回「还在读」，
// 前者过一会儿读到、照后台的做法广播一次重读，后者一直读不到。带 #load-failed 时也接上真实的卡片模型，后台说被平台限流，
// 卡片按界面语言写原因。地址带 ?verdict=<星数> 时结论换成该星数（默认三星），量判断词长短不一时的版面。
import { signal } from "@preact/signals";
import { render } from "preact";
import { videoKey } from "../../../src/core/video-ref.ts";
import { createCardAsk } from "../../../src/pages/card/ask.ts";
import { Card, type CardActions } from "../../../src/pages/card/card.tsx";
import { PANEL_REFUSED_NOTE } from "../../../src/pages/card/glance.ts";
import { createCardModel, NOT_READ_TEXT, type CardView } from "../../../src/pages/card/model.ts";
import { createPageApi, type PageRuntime } from "../../../src/pages/shared/api.ts";
import { PersonalRating } from "../../../src/pages/shared/ui/personal-rating.tsx";
import { cardSetupHint, type ConfigState } from "../../../src/pages/shared/config.ts";
import { bindDocumentLang, initUiLang, setUiLanguage, uiLang } from "../../../src/pages/shared/ui-lang.ts";
import { cardTextOf } from "../../../src/pages/card/text.ts";
import { SETTINGS_STORAGE_KEY } from "../../../src/shared/names.ts";

const LONG = "这是一段自造的样例文字，用来把卡片撑得很高，看头部的按钮会不会被裁掉。";
const REASON = "中段的演示能看清完整步骤，开头和结尾都在重复，可以略过。";
const params = new URLSearchParams(location.search);
const rating = params.get("verdict") ?? "3";
const longCourse = params.get("course") === "long";
const full = location.hash === "#full";
const timed = params.get("reading") === "timed";
const localExcerpt = timed && params.has("excerpt");
// 自动生成还没有完成第一段，没有章节或结论。
const starting = location.hash === "#starting";
// 收起的一行：#collapsed 只有名字（没读过）；#collapsed-glance 有结论、也知道播到哪，写当前章；
// #collapsed-chapters 只有章节没有结论，写播放到的章节；#collapsed-note 带临时说的那句话（打不开侧边栏时）；
// #collapsed-verdict 有结论、不知道播到哪，写摘要。带 ?reason=none 时模拟没有理由的旧记录；
// #collapsed-yield 是侧边栏开着、让位收起，没有打开侧边栏的入口。#open-yield 是侧边栏开着时手动点开的，头部没有「侧边栏」。
const collapsed = location.hash.startsWith("#collapsed");
const chaptersOnly = location.hash === "#collapsed-chapters";
// 只有官方总结：正文一百来个字，提纲 3 段。很窄的卡片加大字号时三行放不下，很宽的卡片标准字号时放得下；
// 宽窄差得开，换一套字体、字宽不一样也照样成立。
const noCaptions = location.hash === "#official-no-captions";
const needLogin = location.hash === "#need-login";
const officialOnly = location.hash === "#official" || noCaptions;
const keyCleared = location.hash === "#setup-key" || params.get("setup") === "key";
// YouTube 没有官方总结；本机没有字幕时卡片不去读，请用户先在侧边栏读。
const youtube = location.hash.startsWith("#youtube");
const unread = location.hash === "#youtube" || location.hash === "#youtube-unread";
const noOverview = location.hash === "#youtube-unread" || location.hash === "#youtube-ready";
// 换过字幕：结论和章节都依据旧的那份。
const stale = location.hash === "#stale";
// 标签和要点分别取样，覆盖有要点、只有一句话和评论还少的情况。
const withComments = location.hash.startsWith("#comments");
const filtered = location.hash === "#comments-filtered-only";
const SAMPLE_COMMENTS = {
  ...(!location.hash.includes("legacy") ? { readCount: location.hash.includes("few") ? 2 : 17 } : {}),
  tag: filtered || location.hash.includes("few") ? "评论还少" : location.hash === "#comments-errors" ? "有人指出错误" : "有争议",
  line: filtered ? "" : "样例评论区的一句话",
  points: location.hash.endsWith("-only") ? [] : [
    { text: "样例要点一", quotes: [{ text: "样例原评论一", likes: 120, pinned: true }] },
    { text: "样例要点二", quotes: [{ text: "样例原评论二", likes: 8 }, { text: "样例原评论三", likes: 2 }] },
  ],
  marks: [],
};
const KEY_CLEARED: ConfigState = { state: "checked", view: { ready: false, errors: [], missing: "key" } };
const SHORT_SUMMARY = "这是一段自造的官方总结，一共一百来个字，用来看正文被截成三行以后，底下还有没有藏着的字。卡片很宽的时候三行放得下，一个字都不藏；卡片很窄、字号又调大的时候三行放不下，后面的字就被截掉了，这时候要有地方点开看全。";

const view = signal<CardView>({
  visible: true,
  collapsed,
  phase: "loaded",
  title: `样例长视频：${LONG}`,
  official: starting || youtube || needLogin ? null : {
    status: "ok",
    summary: officialOnly ? SHORT_SUMMARY : LONG.repeat(6),
    outline: Array.from({ length: officialOnly ? 3 : 12 }, (_, index) => ({
      title: officialOnly ? `样例小节 ${index + 1}` : `样例小节 ${index + 1}：${LONG}`,
      timestamp: index === 0 ? null : index * 600,
      points: officialOnly ? [] : [{ timestamp: index * 600 + 10, content: LONG }],
    })),
  },
  analysis: starting || officialOnly || keyCleared || noOverview || location.hash === "#collapsed" ? null : {
    chapters: Array.from({ length: location.hash === "#verdict-only" ? 0 : longCourse ? 120 : 16 }, (_, index) => ({
      title: `样例章节 ${index + 1}：${LONG}`, timestampSeconds: index * (longCourse ? 120 : 90),
      ...(timed ? { summary: `这是第 ${index + 1} 章的摘要。` + LONG.repeat(2) } : {}),
    })),
    ...(timed ? { keyQuotes: [{ timestampSeconds: 95, quote: "这一句来自已保存的概览。" }] } : {}),
    ...(params.get("course") === "cut" ? { truncatedRanges: [{ startSeconds: 30, endSeconds: 90 }] } : {}),
    // 重点是第 2 章和第 11 章：一个时间四位、一个五位，章节名要和别的章对齐。
    ...(chaptersOnly ? {} : {
      verdict: {
        verdict: rating === "unknown" ? "信息不足" : Number(rating),
        ...(params.get("reason") === "none" ? {} : { reason: REASON }),
        ...(params.get("criteria") === "yes" ? { criteria: { detail: 3, evidence: 2, density: 1, spread: 2 } } : {}),
        summary: LONG.repeat(2),
        ...(params.get("value") === "none" ? {} : { value: params.get("value") === "same" ? LONG.repeat(2) : "可以先看演示的两次结果，再按步骤对照自己的做法。" }),
        keyStarts: [90, 900],
        ...(withComments ? { comments: SAMPLE_COMMENTS } : {}),
      },
    }),
  },
  transcriptBasis: stale ? { chapters: "old-sample", verdict: "old-sample" } : localExcerpt ? { chapters: "sample-local" } : null,
  failedParts: location.hash === "#failed-parts" ? 2 : 0,
  more: "closed",
  transcriptFingerprint: stale ? "new-sample" : null,
  verdictPending: full,
  noCaptions,
  needLogin,
  notRead: unread,
  canAsk: location.hash === "#ask",
  task: starting ? { id: "auto", external: true, auto: true, canceling: false, done: 0, total: 3, message: "" }
    : full ? { id: "sample", external: false, auto: false, canceling: false, done: 3, total: 8, message: "" } : null,
  settingsError: false,
  notice: noCaptions ? { text: cardTextOf("zh").noCaptions, tone: "" } : full ? { text: LONG, tone: "" } : location.hash === "#youtube-unread" ? { text: NOT_READ_TEXT, tone: "" } : null,
  showAll: full,
  officialOpen: full,
  commentsOpen: false,
  holdActions: false,
  panelOpen: location.hash === "#collapsed-yield" || location.hash === "#open-yield",
  // 播放到第 11 章；#collapsed-note 时临时说一句话（打不开侧边栏时说的那句）；#collapsed-verdict 时不知道播到哪。
  chapterNow: collapsed && location.hash !== "#collapsed" && location.hash !== "#collapsed-verdict" ? 10 : null,
  headNote: location.hash === "#collapsed-note" ? PANEL_REFUSED_NOTE : "",
});

// 页面测试只切播放章，不点时间戳，不替浏览器移动焦点或滚动。
if (location.hash === "#follow") {
  Object.assign(window, { playChapter(index: number | null) { view.value = { ...view.value, chapterNow: index }; } });
}

const noop = (): void => undefined;
const actions: CardActions = {
  toggle: () => void (view.value = { ...view.value, collapsed: !view.value.collapsed, more: "closed" }),
  generate: noop,
  fromOfficial: noop,
  retryFailed: noop,
  toggleMore: () => void (view.value = { ...view.value, more: view.value.more === "closed" ? "actions" : "closed" }),
  askRegenerate: () => void (view.value = { ...view.value, more: view.value.more === "confirm" ? "actions" : "confirm" }),
  regenerate: noop,
  ask: noop,
  cancelAsk: noop,
  cancel: () => { if (view.value.task) view.value = { ...view.value, task: { ...view.value.task, canceling: true } }; },
  retry: noop,
  openPanel: noop,
  openSettings: noop,
  seek: (atSec) => void ((window as unknown as { __seeked?: number }).__seeked = atSec),
  toggleShowAll: () => void (view.value = { ...view.value, showAll: !view.value.showAll }),
  toggleOfficial: () => void (view.value = { ...view.value, officialOpen: !view.value.officialOpen, more: "closed" }),
  toggleComments: () => void (view.value = { ...view.value, commentsOpen: !view.value.commentsOpen }),
};

// #ask：提问的状态原样用，后台的两条回复在这里现编；点了回答里的时间点，记在 window.__seeked 上给测试看。
const askRuntime: PageRuntime = {
  id: "card-sample",
  sendMessage: async (message) => {
    const { type, req } = message as { readonly type: string; readonly req: { readonly question?: string } };
    if (localExcerpt && type === "card.transcript") {
      const video = videoKey(SAMPLE_REF);
      const text = "用样例文字来检查头部的按钮有没有被遮住。";
      return { ok: true, value: {
        video, info: { title: "样例视频", author: "样例作者", durationSec: 1440, description: "" }, tracks: [], chapters: [], fromCache: true,
        transcript: {
          ref: { video, fingerprint: "sample-local", kind: "human", lang: "zh" }, trackId: "sample", label: "中文",
          segments: [{ id: "line", text, start: 12, texts: [text] }], cues: [{ start: 12, duration: 3, text }],
        },
      } };
    }
    if (type === "frame.cardRecent") return { ok: true, value: { video: videoKey(SAMPLE_REF), entries: [] } };
    if (type === "ratings.get") return { ok: true, value: { stars: 4, adjustment: 0.3, channelMatch: true, kindMatch: true } };
    if (type === "task.start") return { ok: true, value: { task: { id: "ask-1", kind: "qa", origin: "card", video: videoKey(SAMPLE_REF), state: "running", done: 0, total: 0, phase: "", message: "", createdAt: 1, updatedAt: 1 }, joined: false, token: "ask-token" } };
    if (type === "qa.ask") return { ok: true, value: { entry: { id: "qa-1", video: videoKey(SAMPLE_REF), question: "样例问题", answer: "样例回答见[1:30]。", citations: [], clickable: [90], derived: {}, createdAt: 1 }, retrievalMode: "full" } };
    return { ok: false, code: "UNKNOWN_ROUTE", req };
  },
  onMessage: { addListener: noop, removeListener: noop },
  connect: () => {
    throw new Error("样张不开长连接");
  },
};
const sampleApi = createPageApi({ runtime: askRuntime });
const sampleAsk = createCardAsk({ api: sampleApi, video: () => videoKey(SAMPLE_REF), lang: () => uiLang.value });
const askActions: CardActions = {
  ...actions,
  ask: (question, event) => void sampleAsk.ask(question, event.isTrusted),
  cancelAsk: () => void sampleAsk.cancel(),
};

function App() {
  const asking = location.hash === "#ask";
  const personal = params.get("personal") === "yes"
    ? <PersonalRating api={sampleApi} video={videoKey(SAMPLE_REF)} title="样例公开课" original={view.value.analysis?.verdict?.verdict} />
    : null;
  return <Card source={sampleSource} view={view.value} rating={personal} aiReady={!keyCleared} setupHint={keyCleared ? cardSetupHint(KEY_CLEARED, uiLang.value) : ""} actions={asking ? askActions : actions} ask={asking ? sampleAsk.state.value : undefined} />;
}

/** 官方总结晚到多久。 */
const OFFICIAL_LATE_MS = 1_500;
const SAMPLE_REF = { platform: "bilibili", videoId: "BV1Sample001", segment: 1 } as const;
const sampleSource = {
  video: videoKey(SAMPLE_REF),
  api: sampleApi,
  position: async () => 90,
  onTranscript: noop,
};
const SAMPLE_URL = "https://www.bilibili.com/video/BV1Sample001";

/** 读取失败、官方总结晚到和确认重新生成的样张共用产品模型，后台回复由本页提供。 */
function modelSample(root: HTMLElement): void {
  const arrives = location.hash === "#official-late";
  const failed = location.hash === "#load-failed";
  const regenerate = location.hash === "#regenerate";
  const key = videoKey(SAMPLE_REF);
  const startedAt = performance.now();
  const arrived = (): boolean => arrives && performance.now() - startedAt >= OFFICIAL_LATE_MS;
  const listeners = new Set<Parameters<PageRuntime["onMessage"]["addListener"]>[0]>();
  const replies: Readonly<Record<string, () => unknown>> = {
    "session.get": () => ({ ok: true, value: { session: { video: key, mode: "skim", modeSource: "default", autoSwitched: false, playedSec: 0 } } }),
    "task.list": () => ({ ok: true, value: { tasks: [] } }),
    "transcript.get": () => failed ? { ok: false, code: "RATE_LIMITED" } : ({
      ok: true,
      value: {
        mode: "light",
        video: key,
        info: { title: "样例视频", author: "", description: "", durationSec: 1800 },
        ...(regenerate ? { overview: { analysis: view.value.analysis } } : {}),
        official: regenerate || arrived() ? { status: "ok", summary: SHORT_SUMMARY, outline: Array.from({ length: 3 }, (_, index) => ({ title: `样例小节 ${index + 1}`, timestamp: index * 60, points: [] })) } : { status: "pending", summary: "", outline: [] },
        hasTranscript: true,
        fromCache: true,
      },
    }),
  };
  const runtime: PageRuntime = {
    id: "card-sample",
    sendMessage: async (message) => replies[(message as { readonly type: string }).type]?.() ?? { ok: false, code: "UNKNOWN_ROUTE" },
    onMessage: { addListener: (listener) => void listeners.add(listener), removeListener: (listener) => void listeners.delete(listener) },
    connect: () => {
      throw new Error("样张不开长连接");
    },
  };
  if (arrives) setTimeout(() => listeners.forEach((listener) => listener({ type: "transcript.changed", video: key }, { id: runtime.id })), OFFICIAL_LATE_MS);
  const ready: ConfigState = { state: "checked", view: { ready: true, errors: [] } };
  const model = createCardModel({
    api: createPageApi({ runtime }),
    config: signal(ready),
    recheckConfig: async () => undefined,
    currentTab: async () => ({ id: 1, url: SAMPLE_URL, windowId: 1 }),
    parseVideo: (url) => (url === SAMPLE_URL ? SAMPLE_REF : null),
    seek: noop,
    lang: () => uiLang.value,
  });
  const live: CardActions = {
    ...actions, toggle: model.toggle, toggleMore: model.toggleMore, askRegenerate: model.askRegenerate,
    regenerate: (event) => void model.regenerate(event.isTrusted),
    retry: model.retry, toggleShowAll: model.toggleShowAll, toggleOfficial: model.toggleOfficial, toggleComments: model.toggleComments,
  };
  render(<LiveApp model={model} actions={live} />, root);
  model.configChanged();
  void model.start();
}

function LiveApp({ model, actions: live }: { readonly model: ReturnType<typeof createCardModel>; readonly actions: CardActions }) {
  return <Card source={sampleSource} view={model.view.value} aiReady={model.aiReady.value} setupHint="" actions={live} />;
}

// 界面语言照卡片入口那样定：先按首帧缓存，之后设置里的语言选项变了跟着换。别的外观由测试自己写，这里不接。
initUiLang();
bindDocumentLang(document, (lang) => cardTextOf(lang).title);
chrome.storage.onChanged.addListener((changes, area) => {
  const next: unknown = changes[SETTINGS_STORAGE_KEY]?.newValue;
  if (area === "local" && typeof next === "object" && next !== null) setUiLanguage((next as { readonly language?: unknown }).language);
});

const root = document.getElementById("app");
if (root && (location.hash === "#official-late" || location.hash === "#official-never" || location.hash === "#load-failed" || location.hash === "#regenerate")) {
  modelSample(root);
}
else if (root) render(<App />, root);
