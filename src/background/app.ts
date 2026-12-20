import {startRecovery} from "./study/startup.ts";
import {observeImport} from "./stores/import-guard.ts";
import { KEY_EPOCH, SETTINGS_STORAGE_KEY } from "../shared/names.ts";
/// <reference types="chrome" />
// 后台的依赖在这里拼起来：第一个事件来了才建，业务消息等未完成的清除先收尾；按领域拆装配函数，这里只汇总，服务还没接上的事件什么都不做。
import { createClearGuard, type ClearGuard } from "../core/clear-guard.ts";
import { createLimiter, type Limiter } from "../core/concurrency.ts";
import { videoKeyOrNull } from "../core/video-ref.ts";
import { watchRefOf } from "../sites/rules.ts";
import type { IdbFactory } from "../platform/idb.ts";
import { createKeepAlive, type KeepAlive, type KeepAliveState } from "../platform/keepalive.ts";
import { createMessenger, type Messenger, type PortLike, type RuntimeMessaging } from "../platform/messaging.ts";
import type { Locks } from "../platform/locks.ts";
import { createPermissions, type PermissionsApi } from "../platform/permissions.ts";
import { createSettingsStore, type SettingsStore } from "../platform/settings-store.ts";
import type { ExtensionStorage } from "../platform/storage.ts";
import { createTabs, type Tabs, type TabsDeps } from "../platform/tabs.ts";
import { qaChunkOptions } from "../shared/settings-schema.ts";
import type { NoteRecord, OverviewRecord, QaRecord } from "../core/notes/records.ts";
import type { StoreName } from "../shared/names.ts";
import type { SiteRules } from "../sites/types.ts";
import { createActionMenu, type ContextMenusDeps, type MenuClick } from "./action-menu.ts";
import { createAiWiring, type AiWiring, type ModelServiceFetch, type PromptTable } from "./ai.ts";
import { autoSwitchToggled, createAutoWiring, pageTranscriptOf, watchPagesOf } from "./auto.ts";
import { createContentTabs, createContentTargets, type ContentTabs, type ContentTargets } from "./content-tabs.ts";
import { createGrants, siteOriginsOf, type Grants } from "./grants.ts";
import { createOpenPanels, type OpenPanels } from "./open-panels.ts";
import { createCardLimits, createPlaybackLimits, createPlayerNoteLimit, type CardLimits, type PlaybackLimits } from "./limits.ts";
import { errorLabel, type Log } from "./log.ts";
import { createReinject, type Reinject } from "./reinject.ts";
import { createSiteSwitch, type SiteSwitch } from "./site-switch.ts";
import { createRegisteredScripts, type RegisteredScriptsApi } from "../platform/registered-scripts.ts";
import { createRouter, type AnyPortSpec, type Router } from "./router.ts";
import { activationDropped, activationFlipped, activationLost } from "./routes/activation.ts";
import { appearanceChange, type StorageChange } from "./routes/appearance.ts";
import { createFrameParts, createPorts, createRoutes } from "./routes/index.ts";
import { createSenders } from "./senders.ts";
import { wireSelfUpdate } from "./self-update.ts";
import type { AutoGenerate } from "./services/auto-generate.ts";
import { createTranscriptService, type SiteAccess, type TranscriptService } from "./services/transcript/index.ts";
import { OFFICIAL_CAPTIONS_FALLBACK } from "./services/transcript/official.ts";
import type { CachedTranscript } from "./services/transcript/write.ts";
import { createSessions, type Sessions } from "./sessions.ts";
import { createCacheStore, type CacheEntry } from "./stores/cache.ts";
import { createChannelStore, type ChannelRecord, type ChannelStore } from "./stores/channels.ts";
import { lazyDriver } from "./stores/drivers.ts";
import { createImportStore, type ImportRecord } from "./stores/imports.ts";
import { createNoteStore, type NoteStore } from "./stores/notes.ts";
import { createOverviewStore, type OverviewStore } from "./stores/overviews.ts";
import { createQaStore, type QaStore } from "./stores/qa.ts";
import { createTranslationStore, type TranslationRecord, type TranslationStore } from "./stores/translations.ts";
import { assembleOverview } from "./assemble-overview.ts";
import type { OverviewService } from "./services/overview/index.ts";
import { createVerdictService, type VerdictService } from "./services/overview/verdict.ts";
import { createExplainService, type ExplainService } from "./services/explain.ts";
import { createNotesService, type NotesService } from "./services/notes.ts";
import { createDataService, type DataService, type DataServiceDeps } from "./services/data.ts";
import { createQaService, type QaService } from "./services/qa.ts";
import { createTranslateService, type TranslateService } from "./services/translate.ts";
import { createBatchService, type BatchService } from "./services/batch/index.ts";
import { createTriageStore } from "./stores/triage.ts";
import { createRatingsStore, type RatingsStore } from "./stores/ratings.ts";
import { CLAIM_MS, createTaskRunner, type TaskRunner, type Timers } from "./tasks.ts";
export interface AppDeps {
  readonly runtime: RuntimeMessaging & TabsDeps["runtime"] & ContextMenusDeps["runtime"] & { readonly id: string; reload?(): void };
  /** 工具栏图标的右键菜单。 */
  readonly contextMenus: ContextMenusDeps["menus"];
  /** 读扩展包里的一个文件，读到的是磁盘上现在的内容；读不到回 null。没给就不看文件换没换。 */
  readonly readOwnFile?: (path: string) => Promise<string | null>;
  readonly tabs: TabsDeps["tabs"];
  readonly sidePanel: TabsDeps["sidePanel"];
  readonly scripting: TabsDeps["scripting"] & RegisteredScriptsApi;
  readonly windows?: TabsDeps["windows"];
  readonly permissions: PermissionsApi;
  readonly storage: ExtensionStorage;
  /** 数据库。用到仓储时才取，没有时那次读写报错。 */
  readonly study?: import("./study/store.ts").Study;
  readonly indexedDB: () => IdbFactory | undefined;
  readonly locks: Locks;
  readonly siteRules: readonly SiteRules[];
  /** 各站的读取服务和读取环境。 */
  readonly sites: SiteAccess;
  /** 发模型请求、拉模型列表用。 */
  readonly fetch: ModelServiceFetch;
  readonly prompts: PromptTable;
  /** 任务在跑时隔一会儿调一次的扩展接口，撑着 service worker 不被回收。 */
  readonly ping: () => unknown;
  readonly timers: Timers;
  /** 端口表，默认用路由表旁边的那份；测试接上造好的端口。 */
  readonly ports?: Readonly<Record<string, AnyPortSpec>>;
  readonly log: Log;
  /** 浏览器的界面语言，语言设置是跟随浏览器时用。 */
  readonly uiLanguage: () => string;
}
export interface App {
  /** 后台每个事件先调一次：看看扩展目录里的文件是不是换成了别的构建。 */
  readonly onWake: () => void;
  readonly dispatch: Router["dispatch"];
  readonly connect: (port: PortLike) => void;
  /** 安装、更新、浏览器升级等都会来，reason 是浏览器给的原因。 */
  readonly onInstalled: (reason?: string) => Promise<void>;
  readonly onStartup: () => Promise<void>;
  /** 主机授权有增减（设置页、侧边栏里启用 YouTube，或者用户在扩展管理页里改了网站权限）。 */
  readonly onPermissionsChanged: () => Promise<void>;
  readonly onTabRemoved: (tabId: number) => void;
  readonly onStorageChanged: (changes: Readonly<Record<string, StorageChange>>, area: string) => Promise<void>;
  /** 标签页激活、任何标签页地址变了或加载完成、窗口焦点变了：打开就出结论把开着的视频标签页过一轮，前台的排最前。 */
  readonly onTabActivated: () => void;
  readonly onTabUpdated: (change: { readonly url?: string; readonly status?: string }, tabId?: number) => void;
  readonly onFocusChanged: (windowId: number) => void;
  readonly onMenuClicked: (info: MenuClick) => Promise<void>;
  /** 一个窗口的侧边栏开了或关了。 */
  readonly onPanelChanged: (windowId: number, open: boolean) => void;
}
/** 焦点离开了全部 Chrome 窗口。 */
const NO_WINDOW = -1;
interface Core {
  readonly settings: SettingsStore;
  /** 清除本机数据和各处本机写入之间的闸门，全后台一份。 */
  readonly clearGuard: ClearGuard;
  readonly ai: AiWiring;
  /** 任务表，只在内存里。 */
  readonly tasks: TaskRunner;
  readonly keepAlive: KeepAliveState;
  readonly cardLimits: CardLimits;
  readonly tabs: Tabs;
  readonly messenger: Messenger;
  readonly contentTabs: ContentTabs;
  readonly contentTargets: ContentTargets["all"];
  /** 往已开的视频页补注入内容脚本，启用确认不算数时什么都不做。 */
  readonly reinject: Reinject;
  readonly grants: Grants;
  /** 要用户另外授权的站：构建开关打开时才有。 */
  readonly siteSwitch: SiteSwitch | null;
  readonly channels: ChannelStore;
  readonly ratings: RatingsStore;
  /** 观看会话。拿不到任务和模型入口。 */
  readonly sessions: Sessions;
  readonly playbackLimits: PlaybackLimits;
  /** 哪些窗口开着侧边栏。 */
  readonly panels: OpenPanels;
  readonly transcript: TranscriptService;
  readonly overview: OverviewService;
  readonly verdict: VerdictService;
  readonly qa: QaService;
  readonly explain: ExplainService;
  readonly notes: NotesService;
  /** 翻译：经端口发起，译文单独存。 */
  readonly translate: TranslateService;
  /** 播放页记的笔记这会儿还能不能润色。 */
  readonly playerNotePolish: () => boolean;
  /** 设置页的备份和清除。 */
  readonly data: DataService;
  /** 稍后再看粗筛和本窗口全部生成。 */
  readonly batch: BatchService;
  /** 打开就出结论。 */
  readonly auto: AutoGenerate;
}
function assembleAi(deps: AppDeps, settings: SettingsStore, clearGuard: ClearGuard): AiWiring {
  return createAiWiring({
    settings,
    storage: deps.storage,
    permissions: createPermissions(deps.permissions, () => deps.runtime.getManifest()),
    fetch: deps.fetch,
    clearGuard,
    prompts: deps.prompts,
    uiLanguage: deps.uiLanguage,
  });
}
// 全后台一份保活（任务、批次、画面解释、笔记润色）：哪一份还在，就隔一会儿调一次扩展接口；文件换了自己重载前也看它忙不忙。
function assembleKeepAlive({ ping, timers }: AppDeps): KeepAliveState {
  return createKeepAlive({ ping, now: timers.now, setTimeout: timers.setTimeout, clearTimeout: (timer) => timers.clearTimeout(timer) });
}
function assembleTasks(deps: AppDeps, ai: AiWiring, messenger: Messenger, keepAlive: KeepAlive): TaskRunner {
  const { timers } = deps;
  return createTaskRunner({
    ai,
    keepAlive,
    timers,
    broadcast: (message) => void messenger.toPages(message),
    newId: () => crypto.randomUUID(),
  });
}
function assembleSessions(deps: AppDeps, clearGuard: ClearGuard, messenger: Messenger) {
  const channels = createChannelStore({
    driver: (deps.study?.driver<ChannelRecord>("channels") ?? lazyDriver<ChannelRecord>("channels", deps.indexedDB)),
    guard: clearGuard,
    now: deps.timers.now,
  });
  const sessions = createSessions({
    storage: deps.storage.session,
    channels,
    guard: clearGuard,
    now: deps.timers.now,
    broadcast: (message) => void messenger.toPages(message),
    log: deps.log,
  });
  return { channels, sessions, playbackLimits: createPlaybackLimits({ now: deps.timers.now }) };
}
// 取字幕：缓存、导入字幕两个仓储的驱动第一次读写时才建；概览仓储和概览服务共用一份，轻量读取只读它带回已有的。
// 官方总结附带的字幕兜底按官方总结模块的开关。移除导入的字幕以后读到了新字幕，告诉各页面这个视频的字幕换了。
function assembleTranscript(deps: AppDeps, clearGuard: ClearGuard, tabs: Tabs, overviews: OverviewStore, messenger: Messenger): TranscriptService {
  return createTranscriptService({
    sites: deps.sites,
    cache: createCacheStore<CachedTranscript>({ driver: (deps.study?.driver<CacheEntry<CachedTranscript>>("cache") ?? lazyDriver<CacheEntry<CachedTranscript>>("cache", deps.indexedDB)), guard: clearGuard, now: deps.timers.now }),
    imports: createImportStore({ driver: (deps.study?.driver<ImportRecord>("imports") ?? lazyDriver<ImportRecord>("imports", deps.indexedDB)), guard: clearGuard }),
    overviews,
    guard: clearGuard,
    tabTitle: tabs.title,
    timers: deps.timers,
    log: deps.log,
    officialCaptionsFallback: OFFICIAL_CAPTIONS_FALLBACK,
    replaced: (video) => void messenger.toPages({ type: "transcript.changed", video }),
  });
}
/** 概览和用官方总结写结论共用的部件：同一个概览仓储、同一道模型请求的并发闸门。 */
export interface OverviewParts {
  readonly settings: SettingsStore;
  readonly clearGuard: ClearGuard;
  readonly ai: AiWiring;
  readonly tasks: TaskRunner;
  readonly messenger: Messenger;
  readonly transcript: TranscriptService;
  readonly overviews: OverviewStore;
  readonly gate: Limiter;
}
// 用官方总结写结论：和概览写进同一个仓储，排同一道并发闸门。
function assembleVerdict(deps: AppDeps, parts: OverviewParts): VerdictService {
  return createVerdictService({
    tasks: parts.tasks,
    transcript: parts.transcript,
    overviews: parts.overviews,
    guard: parts.clearGuard,
    prompt: parts.ai.prompt,
    gate: parts.gate,
    broadcast: (message) => void parts.messenger.toPages(message),
    log: deps.log,
    now: deps.timers.now,
  });
}
/** 问答、划词解释和笔记：问答历史和笔记各一个仓储，笔记的链接按站点的规则现拼。 */
function assembleStudyStores(deps: AppDeps, clearGuard: ClearGuard): { readonly notes: NoteStore; readonly qa: QaStore; readonly translations: TranslationStore } {
  const rules = (platform: string) => deps.siteRules.find((rule) => rule.platform === platform);
  return {
    notes: createNoteStore({
      driver: (deps.study?.driver<NoteRecord>("notes") ?? lazyDriver<NoteRecord>("notes", deps.indexedDB)),
      guard: clearGuard,
      canonicalUrl: (ref, atSec) => rules(ref.platform)?.canonicalUrl(ref, atSec) ?? "",
    }),
    qa: createQaStore({ driver: (deps.study?.driver<QaRecord>("qa") ?? lazyDriver<QaRecord>("qa", deps.indexedDB)), guard: clearGuard }),
    // 翻译服务和备份共用这一个仓储：读—改—写排在同一条写入队列里。
    translations: createTranslationStore({ driver: (deps.study?.driver<TranslationRecord>("translations") ?? lazyDriver<TranslationRecord>("translations", deps.indexedDB)), guard: clearGuard, now: deps.timers.now }),
  };
}
function assembleStudy(deps: AppDeps, parts: OverviewParts, keepAlive: KeepAlive, stores: ReturnType<typeof assembleStudyStores>) {
  const { timers } = deps;
  const newId = () => crypto.randomUUID();
  const { notes } = stores;
  return {
    qa: createQaService({
      tasks: parts.tasks,
      transcript: parts.transcript,
      overviews: parts.overviews,
      qa: stores.qa,
      guard: parts.clearGuard,
      prompt: parts.ai.prompt,
      chunkOptions: async () => qaChunkOptions(await parts.settings.loadPublic()),
      log: deps.log,
      now: timers.now,
      newId,
    }),
    explain: createExplainService({ tasks: parts.tasks, transcript: parts.transcript, prompt: parts.ai.prompt, log: deps.log }),
    notes: createNotesService({
      notes,
      transcript: parts.transcript,
      ai: parts.ai,
      keepAlive,
      guard: parts.clearGuard,
      broadcast: (message) => void parts.messenger.toPages(message),
      defer: (work) => void timers.setTimeout(work, 0),
      log: deps.log,
      now: timers.now,
      newId,
    }),
    playerNotePolish: createPlayerNoteLimit({ now: timers.now }),
  };
}
// 翻译：译文按字幕版本单独存，清除全部数据时才清；分批的并发按自己的上限，不排概览那道闸门。
function assembleTranslate(deps: AppDeps, parts: OverviewParts, translations: TranslationStore): TranslateService {
  return createTranslateService({
    tasks: parts.tasks, transcript: parts.transcript, translations,
    freeze: parts.ai.freeze, prompt: parts.ai.prompt, outputLang: parts.ai.outputLang,
    guard: parts.clearGuard, timers: deps.timers, log: deps.log,
  });
}
function assembleBatch(deps: AppDeps, parts: OverviewParts, tabs: Tabs, keepAlive: KeepAlive, services: { readonly overview: OverviewService; readonly verdict: VerdictService; readonly pageTranscript: ReturnType<typeof pageTranscriptOf> }, watchPages: () => Promise<readonly string[]>): BatchService {
  return createBatchService({
    triage: createTriageStore({ storage: deps.study?.area ?? deps.storage.local, guard: parts.clearGuard, now: deps.timers.now }),
    sites: deps.sites,
    rules: deps.siteRules,
    windowTabs: async (windowId) => tabs.windowTabs(windowId, [...(await watchPages())]),
    transcript: parts.transcript,
    overviews: parts.overviews,
    ...services,
    tasks: parts.tasks,
    ai: parts.ai,
    guard: parts.clearGuard,
    keepAlive,
    timers: deps.timers,
    newId: () => crypto.randomUUID(),
    log: deps.log,
  });
}
function assembleData(deps: AppDeps, parts: OverviewParts, stores: ReturnType<typeof assembleStudyStores>, pages: Pick<DataServiceDeps, "openPages" | "toTabs">): DataService {
  const drivers = new Map<StoreName, ReturnType<typeof lazyDriver>>();
  const driverOf = (name: StoreName) => {
    let driver = drivers.get(name);
    if (!driver) drivers.set(name, (driver = (deps.study?.driver(name) ?? lazyDriver(name, deps.indexedDB))));
    return driver;
  };
  return createDataService({
    notes: stores.notes,
    overviews: parts.overviews,
    qa: stores.qa,
    translations: stores.translations,
    guard: parts.clearGuard,
    tasks: parts.tasks,
    settings: parts.settings,
    storage: deps.storage,
    forgetMemory: (scope) => parts.transcript.forget(scope),
    study: deps.study,
    clearStore: (name) => driverOf(name).clear(),
    broadcast: (message) => void parts.messenger.toPages(message),
    ...pages,
    now: deps.timers.now,
    timers: deps.timers,
  });
}
function assembleCore(deps: AppDeps): Core {
  const tabs = createTabs({
    tabs: deps.tabs, sidePanel: deps.sidePanel, runtime: deps.runtime, scripting: deps.scripting, ...(deps.windows ? { windows: deps.windows } : {}),
    videoAt: (url) => videoKeyOrNull(watchRefOf(url, deps.siteRules)),
  });
  const contentTabs = createContentTabs();
  const settings = createSettingsStore({ storage: deps.storage, locks: deps.locks });
  const clearGuard = createClearGuard();
  const ai = assembleAi(deps, settings, clearGuard);
  const messenger = createMessenger(deps.runtime, tabs.send);
  const enabled = async () => (await settings.activation()).state === "current";
  const sessionParts = assembleSessions(deps, clearGuard, messenger);
  // 关掉 YouTube 开关的构建里这一支连同站点开关的代码一起裁掉。
  const siteSwitch = FEATURE_YOUTUBE
    ? createSiteSwitch({ rules: deps.siteRules, permissions: createPermissions(deps.permissions, () => deps.runtime.getManifest()), scripts: createRegisteredScripts(deps.scripting), tabs, messenger, contentTabs, enabled, log: deps.log, forgetSessions: (platform) => sessionParts.sessions.forgetPlatform(platform) })
    : null;
  const keepAlive = assembleKeepAlive(deps);
  const tasks = assembleTasks(deps, ai, messenger, keepAlive);
  const overviews = createOverviewStore({ driver: (deps.study?.driver<OverviewRecord>("overviews") ?? lazyDriver<OverviewRecord>("overviews", deps.indexedDB)), guard: clearGuard, now: deps.timers.now });
  const transcript = assembleTranscript(deps, clearGuard, tabs, overviews, messenger);
  const generation: OverviewParts = { settings, clearGuard, ai, tasks, messenger, transcript, overviews, gate: createLimiter() };
  const studyStores = assembleStudyStores(deps, clearGuard);
  const overview = assembleOverview(deps, generation);
  const verdict = assembleVerdict(deps, generation);
  const sleep = (ms: number) => new Promise<void>((resolve) => void deps.timers.setTimeout(resolve, ms));
  const watchPages = watchPagesOf(tabs, siteSwitch?.grantedScripts);
  const pageTranscript = pageTranscriptOf({ ask: tabs.ask, transcript, sites: deps.sites });
  const autoParts = { autoReadable:deps.study?.autoReadable, locks:deps.locks,settings, tabs, watchPages, pageTranscript, sleep, rules: deps.siteRules, ai, tasks, overviews, transcript, overview, storage: deps.storage.session, guard: clearGuard };
  const targets = createContentTargets({ registered: contentTabs, tabs, siteScripts: siteSwitch?.grantedScripts, enabled });
  return {
    settings,
    clearGuard,
    ai,
    tasks,
    keepAlive,
    // 令牌和认领时限一样长：过了这个时间，没人认领的任务已经收掉了。
    cardLimits: createCardLimits({ now: deps.timers.now, newToken: () => crypto.randomUUID(), tokenTtlMs: CLAIM_MS }),
    tabs,
    messenger,
    contentTabs,
    contentTargets: targets.all,
    reinject: createReinject({ tabs, enabled, ...(siteSwitch ? { extraScripts: siteSwitch.grantedScripts } : {}), log: deps.log }),
    // 授权回收只碰授权接口：读不含密钥的设置，站点来源按设置推。
    grants: createGrants({ permissions: createPermissions(deps.permissions, () => deps.runtime.getManifest()), loadSettings: settings.loadPublic, siteOrigins: () => siteOriginsOf(deps.siteRules), logError: (message, detail) => deps.log.error(message, errorLabel(detail)) }),
    siteSwitch,
    ...sessionParts,
    ratings: createRatingsStore({
      storage: deps.study?.area ?? deps.storage.local, guard: clearGuard, sessions: sessionParts.sessions, enabled, now: deps.timers.now,
      videoIn: async (tab) => {
        const url = await tabs.currentUrl(tab);
        return url ? videoKeyOrNull(watchRefOf(url, deps.siteRules)) : null;
      },
    }),
    panels: createOpenPanels({ storage: deps.storage.session, anySidePanel: tabs.anySidePanel, broadcast: (message) => void messenger.toPages(message) }),
    transcript,
    overview,
    verdict,
    ...assembleStudy(deps, generation, keepAlive, studyStores),
    translate: assembleTranslate(deps, generation, studyStores.translations),
    data: assembleData(deps, generation, studyStores, { openPages: targets.all, toTabs: (tabIds, message) => messenger.toTabs(tabIds, message) }),
    batch: assembleBatch(deps, generation, tabs, keepAlive, { overview, verdict, pageTranscript }, watchPages),
    auto: createAutoWiring({ ...autoParts, now: deps.timers.now, broadcast: (message) => void messenger.toPages(message), log: deps.log }),
  };
}
function assembleRouter(deps: AppDeps, core: Core,ready?:(action?:string)=>Promise<boolean>): Router {
  const { settings, tabs, contentTabs } = core;
  return createRouter({
    ready,observeImport:since=>observeImport(core.clearGuard,since).release,
    clearEpoch: core.clearGuard.epoch,
    routes: createRoutes({ ...core, sessionStorage: deps.storage.session, now: deps.timers.now, pageTranscript: pageTranscriptOf({ ask: core.tabs.ask, transcript: core.transcript, sites: deps.sites }), frame: FEATURE_FRAME_EXPLAIN ? createFrameParts({ ...core, siteRules: deps.siteRules, storage: deps.storage.local, session: deps.storage.session, keepAlive: core.keepAlive, log: deps.log, now: deps.timers.now }) : null }),
    ports: deps.ports ?? createPorts({ ...core, log: deps.log, cardTranslate: core }),
    cardPort: { settings: settings.loadPublic, currentUrl: tabs.currentUrl, uiLanguage: deps.uiLanguage },
    senders: createSenders({ extensionId: deps.runtime.id, extensionUrl: (path) => deps.runtime.getURL(path), rules: deps.siteRules }),
    enabled: async () => (await settings.activation()).state === "current",
    ...(core.siteSwitch ? { siteGranted: core.siteSwitch.granted, retireSite: core.siteSwitch.retire } : {}),
    async cardEnabled() {
      try {
        return (await settings.loadPublic()).inPageCard;
      } catch {
        return false;
      }
    },
    contentTabs,
    openPanel: tabs.openSidePanel,
    log: deps.log,
  });
}
export function createApp(deps: AppDeps): App {
  const core = assembleCore(deps);
  const {first,ready}=startRecovery(deps,core.data)??{};
  const router = assembleRouter(deps, core,ready);
  const setPanelBehavior = () => core.tabs.setPanelBehavior().catch((error: unknown) => deps.log.error("设置侧边栏的打开方式失败", errorLabel(error)));
  const menu = createActionMenu({ menus: deps.contextMenus, runtime: deps.runtime, settings: core.settings, tabs: core.tabs, log: deps.log, uiLanguage: deps.uiLanguage });
  const consider = () => void (ready?ready().then(ok=>ok?core.auto.consider():undefined):core.auto.consider()).catch((error: unknown) => deps.log.error("打开就出结论的判断失败", errorLabel(error)));
  const selfUpdate = wireSelfUpdate({ ...deps, busy: () => core.keepAlive.busy() || core.batch.busy() || core.data.busy() || core.tasks.list().some((task) => task.state === "running") });
  return {
    onWake: () => void selfUpdate?.check(),
    dispatch: router.dispatch,
    connect: router.connect,
    async onInstalled(reason) {
      if (reason === "update") await core.settings.load();
      if(first)await first;
      void deps.study?.wake();
      // 扩展装上或换了版本，已开页面里的内容脚本不会自动换新；浏览器自己升级不影响它们。
      const reloaded = reason === "install" || reason === "update";
      // 浏览器在扩展更新时清掉动态注册：先按当前授权重新注册，再补注入。
      await core.siteSwitch?.sync({ fresh: reloaded });
      await Promise.all([setPanelBehavior(), menu.build(), reloaded ? core.reinject() : undefined]);
    },
    async onStartup() {
      if(first)await first;
      await core.data.recover?.(true).catch(()=>{});
      await Promise.all([setPanelBehavior(), menu.build(), core.siteSwitch?.sync()]);
    },
    async onPermissionsChanged() {
      await core.siteSwitch?.permissionsChanged();
      await core.translate.recheckCards();
    },
    onTabActivated: () => consider(),
    // 后台打开的标签页也算：地址变了或加载完成就把开着的视频标签页再过一遍；从它发起的翻译和整理字幕换了视频就停。
    onTabUpdated: (change, tabId) => (core.translate.tabChanged(tabId, change.url), Object.hasOwn(change, "url") || change.status === "complete" ? consider() : undefined),
    onFocusChanged: (windowId) => (windowId !== NO_WINDOW ? consider() : undefined),
    onMenuClicked: async (info) => {if(!ready||await ready())await menu.clicked(info);},
    onPanelChanged: (windowId, open) => void core.panels.changed(windowId, open).catch((error: unknown) => deps.log.error("记下侧边栏的开关失败", errorLabel(error))),
    onTabRemoved(tabId) {
      core.translate.tabChanged(tabId, null);
      core.contentTabs.remove(tabId);
      core.playbackLimits.forget(tabId);
      void core.sessions.onTabRemoved(tabId).catch((error: unknown) => deps.log.error("删掉关闭标签页的观看会话失败", errorLabel(error)));
    },
    async onStorageChanged(changes, area) {
      if (area === "local" && changes[KEY_EPOCH]) {
        core.ai.abortRequests?.();
        core.batch.stopAll();
        core.tasks.cancelAll({code:"TASK_CANCELED"});
      }
      // 先停端口和页面跟随。本机确认已经删掉时，后续清会话即便失败也不能再读标签页。
      if (activationLost(changes, area)) router.closeBusinessPorts("NOT_ENABLED");
      const dropped = activationDropped(changes, area);
      const lost = { type: "activation.changed", confirmed: false } as const;
      if (dropped) void core.messenger.toPages(lost);
      const recheck = area === "local" && changes[SETTINGS_STORAGE_KEY] ? core.translate.recheckCards() : undefined;
      // 存储事件中只响应用户切换自动生成开关。修订号可能先于密钥写入，不能据此恢复付费请求。
      if (autoSwitchToggled(changes, area)) await core.auto.resume().then(consider, (error: unknown) => deps.log.error("恢复自动生成失败", errorLabel(error)));
      // 内容脚本只按已登记的编号通知，不再按地址查标签页。
      await Promise.all([dropped ? core.messenger.toTabs(core.contentTabs.list(), lost) : undefined, activationFlipped(changes, area) ? core.siteSwitch?.sync() : undefined, recheck]);
      await menu.settingsChanged(changes, area);
      const message = appearanceChange(changes, area);
      if (!message) return;
      try {
        await core.messenger.toTabs(await core.contentTargets(), message);
      } catch (error) {
        deps.log.error("把外观变化发给视频页失败", errorLabel(error));
      }
    },
  };
}
