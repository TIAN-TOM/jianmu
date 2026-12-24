// 替用户点开文字稿面板：用户点「读取字幕」、打开就出结论和本窗口全部生成读这个视频时由后台转来，只点简介里的入口或文字稿页签一下，
// 点了等结果，不连点、不重试、不滚动、不动播放器（后半读播放器字幕时开关字幕除外）、不换语言、不发请求；正在播广告、视频对不上、搜索框里有字时不点；入口还没出来时只看着等一会儿。
// 按结构找，不按文字找。读完后台可以叫这里关上这次从简介点开的面板：只关还开着、还是这个视频、搜索框里没字的那个，用户自己开的、从页签切过去的不关。
import type { VideoRef } from "../../../core/video-ref.ts";
import { askPlayerCaption } from "./caption-ask.ts";
import type { CaptionOutcome, CaptionReply, CaptionRequest, PlayerCaption } from "./caption-types.ts";
import type { CommentRequest, LoadOutcome, LoadReply } from "./comment-types.ts";
import { advertising, captionButton, closedPanelState, ENTRY, expanded, openPanelOf, PANEL_CLOSE, PANELS, searching, SEGMENTS, shellVideoId, TABS, usableCaptionButton, videoOnPage } from "./panel-dom.ts";
import { playerHasNoCaptions, type CloseTranscriptOutcome, type OpenTranscriptOutcome, type PlayerTracks } from "./panel-types.ts";
import { askPlayerTracks } from "./player-tracks.ts";
import { COMMENT_SECTION, commentsMatch, loadedComments } from "./read-comments.ts";

// 点了以后最多等这么久看面板开没开、段落出没出来，每隔这么久看一次。
const OPEN_WAIT_MS = 6000;
const OPEN_POLL_MS = 200;
// 入口还没出来时最多等这么久：慢一些的加载也等得到，真没有入口的视频不多拖。
export const ENTRY_WAIT_MS = 5000;

export interface PanelOpenerDeps {
  readonly tracks?: () => PlayerTracks | null;
  readonly waitedForEntry?: (videoId: string, button: HTMLElement) => number;
  readonly document: Document;
  readonly currentRef: () => VideoRef | null;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface PanelOpener {
  /** 认得的请求回 Promise，认不出的回 null。 */
  readonly handle: (message: unknown) => Promise<{ readonly outcome: OpenTranscriptOutcome | CloseTranscriptOutcome }> | null;
}

/** 视频简介里那个入口的按钮：同样的入口一直关着的面板里也有一份，那份不点；简介里没有就算没有入口。 */
function entryButton(document: Document): HTMLElement | null {
  const entry = Array.from(document.querySelectorAll(ENTRY)).find((candidate) => candidate.closest(PANELS) === null);
  return entry?.querySelector<HTMLElement>("button") ?? null;
}

/** 带页签的面板里没选中的那个页签：两个页签里文字稿排在章节后面，取没选中的最后一个。 */
function transcriptTab(panel: Element): HTMLElement | null {
  const idle = Array.from(panel.querySelectorAll<HTMLElement>(TABS)).filter((tab) => tab.getAttribute("aria-selected") !== "true");
  return idle.at(-1) ?? null;
}

export function createPanelOpener({
  document,
  currentRef,
  tracks = () => askPlayerTracks(document),
  waitedForEntry = () => 0,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: PanelOpenerDeps): PanelOpener {
  const panelsNow = (): Element[] => Array.from(document.querySelectorAll(PANELS));
  /** 打开着的面板里已经有段落了。 */
  const showing = (): boolean => {
    const { panel, chapters } = openPanelOf(panelsNow());
    return panel !== null && !chapters && panel.querySelector(SEGMENTS) !== null;
  };
  /** 最近一次从简介点开的面板和它的视频：读完可以关上的只有它。 */
  let openedHere: { readonly videoId: string; readonly panel: Element } | null = null;

  /** 这会儿页面上的样子：不用点就有结果的回结果，能点的回要点的那个，还没有能点的是 null。 */
  function look(videoId: string): OpenTranscriptOutcome | { readonly target: HTMLElement; readonly fromEntry: boolean } | null {
    // 首次加载时地址先于观看页的标记出现。只等缺失的标记，明确不符立即退出。
    if (currentRef()?.videoId !== videoId) return "video-changed";
    const shellId = shellVideoId(document);
    if (shellId === null) return null;
    if (shellId !== videoId) return "video-changed";
    if (advertising(document)) return "ad";
    const panels = panelsNow();
    const { panel, chapters } = openPanelOf(panels);
    if (panel && !chapters) return searching(panel) ? "searching" : "already-open";
    const target = chapters && panel ? transcriptTab(panel) : entryButton(document);
    if (target) return { target, fromEntry: !(chapters && panel) };
    if (panel || closedPanelState(document, panels) !== "no-entry") return null;
    // 只结束等入口这一步。后台仍会重读页面，优先用播放器已经取回的字幕。
    const button = FEATURE_YOUTUBE_CAPTION_CATCH ? captionButton(document) : null;
    if (button) return waitedForEntry(videoId, button) >= ENTRY_WAIT_MS ? "no-entry" : null;
    return playerHasNoCaptions(tracks(), videoId) ? "no-entry" : null;
  }

  async function open(videoId: string): Promise<OpenTranscriptOutcome> {
    const looking = now();
    let found = look(videoId);
    while (found === null && now() - looking < ENTRY_WAIT_MS) {
      await sleep(OPEN_POLL_MS);
      found = look(videoId);
    }
    if (found === null) return videoOnPage(document, currentRef()) === videoId ? "no-entry" : "video-changed";
    if (typeof found === "string") return found;
    const { target, fromEntry } = found;
    openedHere = null;
    target.click();
    const begun = now();
    while (now() - begun < OPEN_WAIT_MS) {
      await sleep(OPEN_POLL_MS);
      if (videoOnPage(document, currentRef()) !== videoId) return "video-changed";
      if (showing()) {
        const opened = openPanelOf(panelsNow()).panel;
        if (fromEntry && opened) openedHere = { videoId, panel: opened };
        return "opened";
      }
    }
    return "not-opened";
  }

  function close(videoId: string): CloseTranscriptOutcome {
    const opened = openedHere;
    openedHere = null;
    if (!opened || opened.videoId !== videoId || videoOnPage(document, currentRef()) !== videoId) return "kept";
    const { panel } = opened;
    if (!panel.isConnected || !expanded(panel) || searching(panel)) return "kept";
    const button = panel.querySelector<HTMLElement>(PANEL_CLOSE);
    if (!button) return "kept";
    button.click();
    return "closed";
  }

  return {
    handle(message) {
      const request = message as { readonly type?: unknown; readonly req?: { readonly videoId?: unknown } } | null;
      const videoId = request?.req?.videoId;
      if (typeof videoId !== "string") return null;
      if (request?.type === "youtube.openTranscript") return open(videoId).then((outcome) => ({ outcome }));
      if (request?.type === "youtube.closeTranscript") return Promise.resolve({ outcome: close(videoId) });
      return null;
    },
  };
}

// 点开字幕以后最多等这么久看小桥接没接住，每隔这么久看一次。
export const CAPTION_WAIT_MS = 6000;
const CAPTION_POLL_MS = 200;
// 读完要关字幕时正在播广告：等广告播完再关，最多等这么久，每隔这么久看一次；等不到就不关了。
export const CLOSE_AD_WAIT_MS = 180_000;
const CLOSE_AD_POLL_MS = 1000;

export interface CaptionToggleDeps {
  readonly document: Document;
  readonly currentRef: () => VideoRef | null;
  /** 小桥接住的这个视频的字幕；测试换替身。 */
  readonly caption?: (videoId: string) => PlayerCaption | null;
  readonly tracks?: () => PlayerTracks | null;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface CaptionToggle {
  /** 认得的请求回 Promise，认不出的回 null。 */
  readonly handle: (message: unknown) => Promise<CaptionReply> | null;
}

/**
 * 读播放器取回的字幕：只在构建开关打开、页面上没有文字稿时由后台转来。小桥里已经有就直接交；字幕关着时替用户点一下字幕按钮，
 * 等播放器自己去取，读完只关这次点开的那个（按钮还在、还能用、还标着开、还是这个视频）。一次只点一下，不连点、不重试；
 * 正在播广告、视频对不上、按钮不在或标着不可用时不点；按钮本来就开着却没接住的不点，照实报。
 * 读完要关时正在播广告：先交回结果，等广告播完再关，最多等 CLOSE_AD_WAIT_MS。
 */
export function createCaptionToggle({
  document,
  currentRef,
  caption = (videoId) => askPlayerCaption(document, videoId),
  tracks = () => askPlayerTracks(document),
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: CaptionToggleDeps): CaptionToggle {
  const onPage = (videoId: string): boolean => videoOnPage(document, currentRef()) === videoId;
  const reply = (outcome: CaptionOutcome, found: PlayerCaption | null = null): CaptionReply =>
    found ? { outcome: "caught", caption: found, player: tracks() } : { outcome, caption: null, player: null };
  const pressed = (button: Element): string | null => button.getAttribute("aria-pressed");

  // 关上这次点开的字幕。没在播广告时当场就点，在播就等它播完再看一遍按钮和视频。
  async function closeAfter(button: HTMLElement, videoId: string): Promise<void> {
    const begun = now();
    while (advertising(document)) {
      if (now() - begun >= CLOSE_AD_WAIT_MS) return;
      await sleep(CLOSE_AD_POLL_MS);
    }
    if (button.isConnected && usableCaptionButton(button) && pressed(button) === "true" && onPage(videoId)) button.click();
  }

  async function read(videoId: string): Promise<CaptionReply> {
    if (!onPage(videoId)) return reply("video-changed");
    const ready = caption(videoId);
    if (ready) return reply("caught", ready);
    if (advertising(document)) return reply("ad");
    const button = captionButton(document);
    if (!button) {
      const panels = Array.from(document.querySelectorAll(PANELS));
      const none = !openPanelOf(panels).panel && closedPanelState(document, panels) === "no-entry" && playerHasNoCaptions(tracks(), videoId);
      return reply(none ? "no-captions" : "no-button");
    }
    if (pressed(button) === "true") return reply("on-missed");
    button.click();
    const begun = now();
    let found: PlayerCaption | null = null;
    let changed = false;
    while (now() - begun < CAPTION_WAIT_MS) {
      await sleep(CAPTION_POLL_MS);
      if (!onPage(videoId)) {
        changed = true;
        break;
      }
      found = caption(videoId);
      if (found) break;
    }
    // 不让交回结果跟着等广告：没在播广告时这一步当场点完。
    void closeAfter(button, videoId).catch(() => undefined);
    if (changed) return reply("video-changed");
    return found ? reply("caught", found) : reply("not-caught");
  }

  return {
    handle(message) {
      const request = message as Partial<CaptionRequest> | null;
      const videoId = request?.req?.videoId;
      return request?.type === "youtube.caughtCaptions" && typeof videoId === "string" ? read(videoId) : null;
    },
  };
}

// 替用户滚到评论区（PRD 第 8.2 节第 9 条）：等页面自己加载出第一批评论，最多等这么久，每隔这么久看一次。
export const COMMENT_WAIT_MS = 6000;
const COMMENT_POLL_MS = 200;
// 先隔这么久看一下页面在不在滚：在滚就是用户正在动，不去抢。
const SCROLL_SETTLE_MS = 150;
// 等的时候这些操作说明用户自己接手了页面，就不再滚回去。
const USER_EVENTS = ["wheel", "touchstart", "keydown", "mousedown"] as const;
const EDITABLE = "input, textarea, select, [contenteditable=''], [contenteditable='true']";

export interface CommentLoaderDeps {
  readonly document: Document;
  readonly currentRef: () => VideoRef | null;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface CommentLoader {
  readonly stop: () => void;
  /** 认得的请求回 Promise，认不出的回 null。 */
  readonly handle: (message: unknown) => Promise<LoadReply> | null;
}

/**
 * 评论区还没加载时替用户滚过去一次（只在构建开关 FEATURE_COMMENTS 打开时进包）：只在标签页在前台时滚，
 * 正在播广告、视频对不上、用户正在打字或滚动时不滚；不往下翻更多，不换排序，不展开回复，不点任何东西。
 * 读完滚回原来的位置；等的时候用户自己动了页面或者换了视频，就不滚回去。
 */
export function createCommentLoader({ document, currentRef, now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }: CommentLoaderDeps): CommentLoader {
  const view = document.defaultView;
  const onPage = (videoId: string): boolean => videoId !== "" && videoOnPage(document, currentRef()) === videoId && commentsMatch(document, videoId);
  const editing = (): boolean => document.activeElement?.matches(EDITABLE) === true;

  let active: { readonly videoId: string; readonly loadId?: string } | null = null;
  async function load(videoId: string, stopped: () => boolean): Promise<LoadOutcome> {
    if (!onPage(videoId)) return "video-changed";
    if (document.visibilityState !== "visible" || !view) return "hidden";
    if (advertising(document)) return "ad";
    const section = document.querySelector<HTMLElement>(COMMENT_SECTION);
    if (!section) return "no-section";
    if (loadedComments(document).length > 0) return "loaded";
    if (editing()) return "busy";
    const before = { x: view.scrollX, y: view.scrollY };
    await sleep(SCROLL_SETTLE_MS);
    if (stopped()) return "interrupted";
    // 等的这一会儿里情况可能变了：换了视频、切到后台、开始播广告、用户动了页面，都在滚之前再看一遍。
    if (!onPage(videoId)) return "video-changed";
    if (document.visibilityState !== "visible") return "hidden";
    if (advertising(document)) return "ad";
    if (view.scrollX !== before.x || view.scrollY !== before.y || editing()) return "busy";
    if (loadedComments(document).length > 0) return "loaded";

    let interrupted = false;
    const mark = (): void => {
      interrupted = true;
    };
    for (const type of USER_EVENTS) document.addEventListener(type, mark, { capture: true, passive: true });
    let outcome: LoadOutcome = "timeout";
    try {
      section.scrollIntoView({ block: "start" });
      const begun = now();
      while (now() - begun < COMMENT_WAIT_MS) {
        await sleep(COMMENT_POLL_MS);
        if (stopped()) return "interrupted";
        if (!onPage(videoId)) {
          outcome = "video-changed";
          break;
        }
        if (loadedComments(document).length > 0) {
          outcome = "loaded";
          break;
        }
      }
    } finally {
      for (const type of USER_EVENTS) document.removeEventListener(type, mark, { capture: true });
    }
    if (outcome === "video-changed") return outcome;
    if (interrupted) return outcome === "loaded" ? "loaded" : "interrupted";
    view.scrollTo(before.x, before.y);
    return outcome;
  }

  return {
    stop: () => { active = null; },
    handle(message) {
      const request = message as Partial<CommentRequest> | null;
      const videoId = request?.req?.videoId;
      if (typeof videoId !== "string") return null;
      if (request?.type === "youtube.stopComments") {
        if (active?.videoId === videoId && typeof request.req?.loadId === "string" && active.loadId === request.req.loadId) active = null;
        return Promise.resolve({ videoId, outcome: "interrupted" });
      }
      if (request?.type !== "youtube.loadComments" || !request.req) return null;
      if (active) return Promise.resolve({ videoId, outcome: "busy" });
      const pending = request.req;
      active = pending;
      return load(videoId, () => active !== pending)
        .then((outcome) => ({ videoId: videoOnPage(document, currentRef()), outcome }))
        .finally(() => { if (active === pending) active = null; });
    },
  };
}
