/// <reference types="chrome" />
// 标签页、侧边栏、设置页和往页面里注入脚本的薄封装。下面的接口只列用到的方法，真实的接口和测试替身都按结构满足它们。
import type { VideoKey } from "../core/video-ref.ts";

export interface TabsApi {
  query(info: { url?: string[]; windowId?: number; active?: boolean }): Promise<readonly { readonly id?: number; readonly url?: string; readonly title?: string }[]>;
  get(tabId: number): Promise<{ readonly title?: string; readonly url?: string; readonly pendingUrl?: string }>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
  create(properties: { url: string }): Promise<unknown>;
  update(tabId: number, properties: { url: string; active: boolean }): Promise<unknown>;
}

export interface WindowsApi {
  getLastFocused(): Promise<{ readonly id?: number; readonly focused?: boolean }>;
  update(windowId: number, properties: { focused: boolean }): Promise<unknown>;
}

export interface SidePanelApi {
  open(options: { windowId: number }): Promise<void>;
  setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
}

export interface ScriptInjection {
  readonly target: { readonly tabId: number; readonly allFrames?: boolean };
  readonly files: string[];
  readonly world?: "MAIN";
}

export interface ScriptingApi {
  executeScript(injection: ScriptInjection): Promise<unknown>;
  insertCSS(injection: ScriptInjection): Promise<unknown>;
}

export interface ManifestPages {
  readonly options_page?: string;
  readonly options_ui?: { readonly page?: string };
  readonly content_scripts?: readonly {
    readonly matches?: readonly string[];
    readonly js?: readonly string[];
    readonly css?: readonly string[];
    readonly all_frames?: boolean;
  }[];
}

/** 清单里声明的一组内容脚本。 */
export interface ContentScript {
  readonly matches: readonly string[];
  readonly js: readonly string[];
  readonly css: readonly string[];
  readonly allFrames: boolean;
  /** 跑在页面主世界里；不写是扩展自己的隔离世界。 */
  readonly world?: "MAIN";
}

/** 扩展自己开着的一个页面。 */
export interface PageContext {
  readonly contextType: string;
  readonly documentUrl?: string;
  readonly tabId: number;
  readonly windowId: number;
}

export interface RuntimePages {
  getManifest(): ManifestPages;
  getURL(path: string): string;
  openOptionsPage(): Promise<void>;
  getContexts(filter: { contextTypes: ("TAB" | "SIDE_PANEL")[] }): Promise<readonly PageContext[]>;
}

export interface TabsDeps {
  readonly tabs: TabsApi;
  readonly sidePanel: SidePanelApi;
  readonly runtime: RuntimePages;
  readonly scripting: ScriptingApi;
  /** 不给时当作焦点不在任何 Chrome 窗口上。 */
  readonly windows?: WindowsApi;
  /** 从已授权的播放页地址核对视频。没有解析器时不能拿标签页标题替代视频标题。 */
  readonly videoAt?: (url: string) => VideoKey | null;
}

export interface Tabs {
  /** 清单里内容脚本匹配得上的已开标签页。清单没声明内容脚本时不查。只在确认启用之后调。 */
  readonly contentScriptTabs: () => Promise<readonly number[]>;
  /** 发给一个标签页。标签页正在导航或还没挂监听时浏览器会报错，这是常态，不往外抛。 */
  readonly send: (tabId: number, message: unknown) => Promise<void>;
  /** 发给一个标签页的内容脚本并等它回话。送不到时抛错，由调用方按没连上处理。 */
  readonly ask: (tabId: number, message: unknown) => Promise<unknown>;
  /** 打开这个窗口的侧边栏。要在用户手势还有效时同步调用，前面不能有任何等待；被拒绝时是 false。 */
  readonly openSidePanel: (windowId: number) => Promise<boolean>;
  /** 让工具栏图标打开侧边栏。 */
  readonly setPanelBehavior: () => Promise<void>;
  /** 这会儿有没有开着的侧边栏页面。浏览器不说它在哪个窗口，只知道有没有；问不到时当有。 */
  readonly anySidePanel: () => Promise<boolean>;
  /** 清单里有没有设置页：没有时打开设置页必然失败。 */
  readonly hasOptionsPage: () => boolean;
  readonly openOptionsPage: () => Promise<void>;
  /** 在新标签页里打开扩展自己的一个页面，路径相对扩展根目录。 */
  readonly openPage: (path: string) => Promise<void>;
  /** 打开设置页并定位到一节：已经开着就切到那个标签页、换上带节名的地址，没开着就新开一个。只在清单里有设置页时调。 */
  readonly openOptionsAt: (section: string) => Promise<void>;
  /** 清单里声明的内容脚本，没声明时是空的。 */
  readonly contentScripts: () => readonly ContentScript[];
  /** 地址匹配得上这几条规则的已开标签页。只在确认启用之后调。 */
  readonly tabsMatching: (matches: readonly string[]) => Promise<readonly number[]>;
  /** 全部已开标签页的编号。不带地址条件查，浏览器也不给没授权网站的地址和标题，所以什么时候都能调；查不到时是空的。 */
  readonly allTabIds: () => Promise<readonly number[]>;
  /** 往一个标签页补注入一组内容脚本，先样式后脚本。注入不进去时抛错。 */
  readonly inject: (tabId: number, script: ContentScript) => Promise<void>;
  /** 同一视频的标签页标题。正在导航、视频不符或读不到时是 null。只在确认启用之后调。 */
  readonly title: (tabId: number, video: VideoKey) => Promise<string | null>;
  /** 只在确认启用之后核对指定标签页。正在切换地址或没有授权时当作无法确认。 */
  readonly currentUrl: (tabId: number) => Promise<string | null>;
  /** 一个窗口里地址匹配得上这几条规则的标签页：编号、地址和标题，按标签页的顺序。只在确认启用之后调。 */
  readonly windowTabs: (windowId: number, matches: readonly string[]) => Promise<readonly WindowTab[]>;
  /** 各窗口里地址匹配得上这几条规则的标签页：编号和地址，按编号也就是打开的先后。只在确认启用之后调。 */
  readonly allTabs: (matches: readonly string[]) => Promise<readonly { readonly tabId: number; readonly url: string }[]>;
  /** 现在获得焦点的 Chrome 窗口；焦点不在 Chrome、或者读不到时是 null。 */
  readonly focusedWindow: () => Promise<number | null>;
  /** 一个窗口的活动标签页。没有主机权限的网站看不到地址。只在确认启用之后调。 */
  readonly activeTab: (windowId: number) => Promise<{ readonly id: number; readonly url?: string } | null>;
}

/** 窗口里开着的一个标签页。 */
export interface WindowTab {
  readonly tabId: number;
  readonly url: string;
  readonly title: string;
}

function stableUrl({ url, pendingUrl }: Awaited<ReturnType<TabsApi["get"]>>): string | null {
  return url && (!pendingUrl || pendingUrl === url) ? url : null;
}

export function createTabs(
  deps: TabsDeps = { tabs: chrome.tabs, sidePanel: chrome.sidePanel, runtime: chrome.runtime, scripting: chrome.scripting, windows: chrome.windows },
): Tabs {
  const { tabs, sidePanel, runtime, scripting, windows } = deps;
  async function tabsMatching(matches: readonly string[]): Promise<readonly number[]> {
    if (matches.length === 0) return [];
    const found = await tabs.query({ url: [...matches] });
    return found.flatMap(({ id }) => (typeof id === "number" ? [id] : []));
  }
  const optionsPath = (): string => {
    const { options_page: page, options_ui: ui } = runtime.getManifest();
    return page || ui?.page || "";
  };
  return {
    contentScriptTabs: () => tabsMatching((runtime.getManifest().content_scripts ?? []).flatMap(({ matches: list = [] }) => list)),
    allTabIds: () =>
      tabs.query({}).then(
        (found) => found.flatMap(({ id }) => (typeof id === "number" ? [id] : [])),
        () => [],
      ),
    send: (tabId, message) => tabs.sendMessage(tabId, message).then(
      () => undefined,
      () => undefined,
    ),
    ask: (tabId, message) => tabs.sendMessage(tabId, message),
    openSidePanel: (windowId) => sidePanel.open({ windowId }).then(
      () => true,
      () => false,
    ),
    setPanelBehavior: () => sidePanel.setPanelBehavior({ openPanelOnActionClick: true }),
    anySidePanel: () => runtime.getContexts({ contextTypes: ["SIDE_PANEL"] }).then(
      (contexts) => contexts.length > 0,
      () => true,
    ),
    hasOptionsPage: () => optionsPath() !== "",
    openOptionsPage: () => runtime.openOptionsPage(),
    openPage: (path) => tabs.create({ url: runtime.getURL(path) }).then(() => undefined),
    async openOptionsAt(section) {
      const page = runtime.getURL(optionsPath());
      const url = `${page}#${section}`;
      const contexts = await runtime.getContexts({ contextTypes: ["TAB"] });
      const open = contexts.find(({ documentUrl, tabId }) => tabId >= 0 && documentUrl?.split("#")[0]?.split("?")[0] === page);
      if (!open) {
        await tabs.create({ url });
        return;
      }
      // 只换地址里 # 后面的部分，页面不重新加载，由页面自己滚过去。
      await tabs.update(open.tabId, { url, active: true });
      if (windows && open.windowId >= 0) await windows.update(open.windowId, { focused: true });
    },
    contentScripts: () =>
      (runtime.getManifest().content_scripts ?? []).map(({ matches = [], js = [], css = [], all_frames: allFrames = false }) => ({
        matches,
        js,
        css,
        allFrames,
      })),
    tabsMatching,
    async currentUrl(tabId) {
      try {
        return stableUrl(await tabs.get(tabId));
      } catch {
        return null;
      }
    },
    async title(tabId, video) {
      try {
        const tab = await tabs.get(tabId);
        const url = stableUrl(tab);
        if (!url || !video || deps.videoAt?.(url) !== video) return null;
        const { title } = tab;
        return typeof title === "string" && title.trim() !== "" ? title : null;
      } catch {
        return null;
      }
    },
    async windowTabs(windowId, matches) {
      if (matches.length === 0) return [];
      const found = await tabs.query({ url: [...matches], windowId });
      return found.flatMap(({ id, url, title }) => (typeof id === "number" && typeof url === "string" ? [{ tabId: id, url, title: title ?? "" }] : []));
    },
    async allTabs(matches) {
      if (matches.length === 0) return [];
      const found = await tabs.query({ url: [...matches] });
      return found
        .flatMap(({ id, url }) => (typeof id === "number" && typeof url === "string" ? [{ tabId: id, url }] : []))
        .sort((a, b) => a.tabId - b.tabId);
    },
    async focusedWindow() {
      if (!windows) return null;
      try {
        const { id, focused } = await windows.getLastFocused();
        return focused === true && typeof id === "number" ? id : null;
      } catch {
        return null;
      }
    },
    async activeTab(windowId) {
      const [tab] = await tabs.query({ active: true, windowId });
      if (typeof tab?.id !== "number") return null;
      return typeof tab.url === "string" ? { id: tab.id, url: tab.url } : { id: tab.id };
    },
    async inject(tabId, { js, css, allFrames, world }) {
      const target = allFrames ? { tabId, allFrames } : { tabId };
      if (css.length > 0) await scripting.insertCSS({ target, files: [...css] });
      if (js.length > 0) await scripting.executeScript({ target, files: [...js], ...(world ? { world } : {}) });
    },
  };
}
