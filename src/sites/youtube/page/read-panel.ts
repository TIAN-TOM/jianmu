// 读观看页上已经显示的文字稿面板（新旧两种面板都认）：只看不动，不点、不滚动、不打开面板、不换页签，不碰播放器，不发请求。后台也可以只问页面现在是哪个视频、播放器上已有哪些字幕轨。
// 字幕段落最后一次真的变了时页面放的是当前视频才认，同样的内容重建（切页签、关上再开）沿用原来的归属；简幕接上之前
// 就有的内容认不出是谁的，要用户刷新视频页再开。读到的时间不超过视频时长，超过的整份不用；播广告时不拿时长。
import { repeat } from "../../../core/concurrency.ts";
import type { VideoRef } from "../../../core/video-ref.ts";
import { advertising, captionButton, ENTRY, LANGUAGE_LABEL, MAIN_VIDEO, openPanelOf, PANELS, searching, SEGMENTS, SEGMENT_TEXT, SEGMENT_TIME, transcriptShell, videoOnPage } from "./panel-dom.ts";
import {
  appendCue,
  END_SLACK_SEC,
  PANEL_LIMITS,
  type PanelCue,
  type PanelCurrent,
  type PanelInfo,
  type PanelRequest,
  type PanelSnapshot,
  type PanelState,
  type PanelTracks,
  type PlayerTracks,
} from "./panel-types.ts";
import { squash } from "./values.ts";

// 观看页的标题、作者和简介。
const TITLE = "ytd-watch-metadata h1";
const AUTHOR = "ytd-watch-metadata ytd-channel-name a";
const METADATA = "ytd-watch-metadata";
const DESCRIPTION = "ytd-watch-metadata #description-inline-expander";

const TIME = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/;
// 段落签名的校验和：32 位 FNV-1a。只用来看出变没变，不防伪造。
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
// 用户把面板关上再打开以后这么久里段落换掉，算页面为当前视频重新取来的。
const REOPEN_WINDOW_MS = 5000;
// 面板内容还在变时等它停下：隔这么久没变就算加载完，最多等这么久。
const SETTLE_MS = 400;
const LOADING_LIMIT_MS = 4000;

export interface PanelReaderDeps {
  readonly document: Document;
  readonly currentRef: () => VideoRef | null;
  readonly channelId: () => string | null;
  /** 播放器上已有的字幕轨列表，读到面板时、后台只问字幕轨时各问一次；没有就是 null。 */
  readonly playerTracks?: () => PlayerTracks | null;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly every?: (ms: number, run: () => void) => () => void;
  readonly observe?: (target: Element, run: () => void) => () => void;
}

export interface PanelReader {
  /** 认得的请求回 Promise，认不出的回 null。 */
  readonly handle: (message: unknown) => Promise<PanelSnapshot | PanelCurrent | PanelTracks> | null;
  readonly stop: () => void;
}

const ATTACH_MS = 800;

function watchSubtree(target: Element, run: () => void): () => void {
  if (typeof MutationObserver !== "function") return () => undefined;
  const observer = new MutationObserver(run);
  observer.observe(target, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["visibility"] });
  return () => observer.disconnect();
}

/** 「1:02:03」「12:34」「0:05」换成秒；认不出是 null。 */
export function parseTimestamp(text: string): number | null {
  const match = TIME.exec(text.trim());
  if (!match) return null;
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  const value = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return Number(seconds) < 60 && (match[1] === undefined || Number(minutes) < 60) ? value : null;
}

const clip = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);

/** 全部段落文字的校验和：中间哪一段变了也看得出，又不用把全部文字拼成一个大字符串。 */
function checksumOf(texts: readonly string[]): string {
  let hash = FNV_OFFSET;
  for (const text of texts) {
    for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), FNV_PRIME) >>> 0;
    hash = Math.imul(hash ^ 0x0a, FNV_PRIME) >>> 0;
  }
  return hash.toString(16);
}

/** 一段的时间和文字，读不全时交给调用方等页面补齐。 */
function cueOf(segment: Element): PanelCue | null {
  const timeNode = segment.querySelector(SEGMENT_TIME);
  const textNode = segment.querySelector(SEGMENT_TEXT);
  const time = squash(timeNode?.textContent);
  const whole = squash(segment.textContent);
  // 新式面板没有这两个类名：时间是开头那一截，剩下的是文字。
  const leading = time || (/^(\d{1,2}(?::\d{2}){1,2})(?![\d:])/.exec(whole)?.[1] ?? "");
  const start = parseTimestamp(leading);
  if (start === null) return null;
  const text = textNode ? squash(textNode.textContent) : squash(whole.slice(whole.indexOf(leading) + leading.length));
  return text ? { start, text } : null;
}

export function createPanelReader({
  document,
  currentRef,
  channelId,
  playerTracks = () => null,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  every = repeat,
  observe = watchSubtree,
}: PanelReaderDeps): PanelReader {
  /**
   * 面板里的字幕属于哪个视频：从空面板填进来、或者用户关上再打开面板后不久换掉的，记下这时页面放的视频；
   * 同一个视频里换语言照旧；面板一直开着、换视频以后在里面直接换了内容的记成空串，不认；null 是简幕接上之前就有的。
   */
  let owner: string | null = null;
  /** 面板现在是空的，或者刚换了一个面板：下一次填进来的是新内容。 */
  let fresh = false;
  /** 段落变空之前的那份和它的归属：重建出来的还是同一份（切页签、关上再开），就沿用原来的归属，不当成新取来的。 */
  let emptied: { readonly content: string; readonly owner: string | null } | null = null;
  /** 简幕接上时各个面板里就有的内容（开着的、收着的都算）：之后在哪个面板、什么时候原样出现，都认不出是谁的。 */
  const leftovers = new Set<string>();
  /** 面板上次是不是展开着，和最近一次从收起变成展开的时刻。 */
  let wasExpanded = false;
  /** 上次打开着的那个面板：页面整个换了一个面板，里面的内容按新取来的算。 */
  let lastOpen: Element | null = null;
  let reopenedAt = Number.NEGATIVE_INFINITY;
  let reopenedFor = "";
  /** 上次看段落时搜索框里有没有字：搜索滤空、清掉搜索词恢复的段落都不是页面新取来的。 */
  let wasSearching = false;
  let lastLabel = "";
  let stamp = 0;
  /** 上次看到的段落签名，比它变了才算段落变了。 */
  let lastContent = "";
  let lastChangeTime = 0;
  /** 在看着的面板和各自的停止函数：面板会被页面换掉，定时重认一次。 */
  const watched = new Map<Element, () => void>();

  const panelsNow = (): Element[] => Array.from(document.querySelectorAll(PANELS));

  const videoNow = (): string => videoOnPage(document, currentRef());

  const labelOf = (panel: Element | null): string => clip(squash(panel?.querySelector(LANGUAGE_LABEL)?.textContent), PANEL_LIMITS.label);

  /** 只看段落判断归属。换视频后语言菜单可能先更新，旧正文仍然属于原视频。 */
  const contentOf = (panel: Element | null): string => {
    const segments = panel ? Array.from(panel.querySelectorAll(SEGMENTS)) : [];
    if (segments.length === 0) return "";
    const texts = segments.map((segment) => squash(segment.textContent));
    return [String(segments.length), checksumOf(texts)].join("\n");
  };

  // 面板有变化时看段落本身变没变：变了才判这些字幕属于谁。只看打开着的那个面板，关上了段落就算没了。
  const changed = (): void => {
    const { panel } = openPanelOf(panelsNow());
    const open = panel !== null;
    const replaced = panel !== null && lastOpen !== null && panel !== lastOpen;
    if (panel !== null) lastOpen = panel;
    if (open && !wasExpanded) {
      reopenedAt = now();
      reopenedFor = videoNow();
    }
    wasExpanded = open;
    const filtering = searching(panel);
    const afterSearch = filtering || wasSearching;
    const label = labelOf(panel);
    const controlsChanged = wasSearching !== filtering || lastLabel !== label;
    wasSearching = filtering;
    lastLabel = label;
    const previous = lastContent;
    const content = contentOf(panel);
    if (content === previous && !controlsChanged) return;
    stamp += 1;
    lastChangeTime = now();
    // 只改了搜索词或语言菜单：让旧快照失效，不改变正文归属。
    if (content === previous) return;
    if (replaced) fresh = true;
    lastContent = content;
    if (!content) {
      // 搜索把段落滤空了不算面板清空：清掉搜索词以后回来的还是原来那份。
      if (!filtering) {
        fresh = true;
        if (previous) emptied = { content: previous, owner };
      }
      return;
    }
    const current = videoNow();
    const justReopened = current !== "" && reopenedFor === current && now() - reopenedAt <= REOPEN_WINDOW_MS;
    if (leftovers.has(content)) owner = null;
    else if (fresh && emptied?.content === content) owner = emptied.owner;
    else if (!afterSearch && (fresh || justReopened)) owner = current;
    else if (owner !== current || current === "") owner = owner === null ? null : "";
    fresh = false;
    emptied = null;
  };

  // 面板会被页面换掉或新加进来，定时重认一次，新出现的也看着。
  let attached = false;
  const attach = (): void => {
    const panels = panelsNow();
    let added = false;
    for (const [panel, stop] of watched) {
      if (panels.includes(panel)) continue;
      stop();
      watched.delete(panel);
    }
    for (const panel of panels) {
      if (watched.has(panel)) continue;
      watched.set(panel, observe(panel, changed));
      added = true;
    }
    if (attached) {
      if (added) changed();
      return;
    }
    // 接上时就在的内容记下来但不认；关着的面板里留着的段落也记下，之后原样打开时同样认不出。
    const { panel: open } = openPanelOf(panels);
    lastContent = contentOf(open);
    lastLabel = labelOf(open);
    fresh = lastContent === "";
    wasExpanded = open !== null;
    lastOpen = open;
    for (const panel of panels) {
      const content = contentOf(panel);
      if (content) leftovers.add(content);
    }
  };
  attach();
  attached = true;
  const stopAttach = every(ATTACH_MS, attach);

  function durationOf(videoId: string): number {
    const video = videoId && !advertising(document) ? document.querySelector<HTMLVideoElement>(MAIN_VIDEO) : null;
    return video && Number.isFinite(video.duration) && video.duration > 0 && video.duration <= PANEL_LIMITS.seconds ? video.duration : 0;
  }

  function info(videoId: string): PanelInfo {
    const title = squash(document.querySelector(TITLE)?.textContent);
    const author = squash(document.querySelector(AUTHOR)?.textContent);
    const channel = channelId();
    return {
      title: clip(title, PANEL_LIMITS.title),
      author: clip(author, PANEL_LIMITS.author),
      channelId: channel && channel.length <= PANEL_LIMITS.channelId ? channel : null,
      description: clip((document.querySelector(DESCRIPTION)?.textContent ?? "").trim(), PANEL_LIMITS.description),
      durationSec: durationOf(videoId),
    };
  }

  function closedState(panels: readonly Element[]): "loading" | "closed" | "no-entry" {
    // 观看页的标题区都还没出来时只是没加载完，不说没有入口。
    if (!document.querySelector(METADATA)) return "loading";
    return document.querySelector(ENTRY) || panels.some(transcriptShell) ? "closed" : "no-entry";
  }

  // 列表为空还不能排除文字稿和播放器字幕。只看入口和面板结构，不读段落文字，也不点任何按钮。
  function tracksForCard(asked: string): PanelTracks {
    const player = playerTracks();
    const videoId = videoNow();
    if (videoId === "" || videoId !== asked || player?.videoId !== asked || !player.playable || player.tracks.length > 0) {
      return { videoId, player, noEntry: false };
    }
    const panels = panelsNow();
    const noEntry = !advertising(document) && !openPanelOf(panels).panel && closedState(panels) === "no-entry" &&
      !(FEATURE_YOUTUBE_CAPTION_CATCH && captionButton(document));
    return { videoId, player, noEntry };
  }

  function stateOf(videoId: string): { readonly state: PanelState; readonly cues: PanelCue[] } {
    const panels = panelsNow();
    const { panel, chapters } = openPanelOf(panels);
    if (!panel) return { state: closedState(panels), cues: [] };
    if (chapters) return { state: "chapters", cues: [] };
    // 文字稿上方的搜索框里有字：只显示了一部分，滤空了也一样。
    if (searching(panel)) return { state: "filtered", cues: [] };
    const segments = Array.from(panel.querySelectorAll(SEGMENTS));
    // 没有段落：在加载，或者加载失败只显示了一句话，等一会儿还没有就按加载中报。太长的也不按完整的交。
    if (segments.length === 0 || segments.length > PANEL_LIMITS.cues) return { state: "loading", cues: [] };
    if (owner === null) return { state: "reopen", cues: [] };
    if (!videoId || owner !== videoId) return { state: "stale", cues: [] };
    const cues: PanelCue[] = [];
    let total = 0;
    for (const segment of segments) {
      const cue = cueOf(segment);
      if (!cue) return { state: "loading", cues: [] };
      total += cue.text.length;
      if (total > PANEL_LIMITS.totalText || !appendCue(cues, cue, PANEL_LIMITS)) return { state: "loading", cues: [] };
    }
    return { state: "ready", cues };
  }

  /** 时间往后走、最后一句不晚于视频时长，才算一份完整、属于这个视频的文字稿。 */
  function plausible(cues: readonly PanelCue[], durationSec: number): boolean {
    let last = -1;
    for (const cue of cues) {
      if (cue.start < last) return false;
      last = cue.start;
    }
    return durationSec <= 0 || last <= durationSec + END_SLACK_SEC;
  }

  async function snapshot(asked: string): Promise<PanelSnapshot> {
    const begun = now();
    // 内容还在变、或者还在加载时等一会儿，等到停下来再读。
    for (;;) {
      attach();
      // 观察者的回调可能还没轮到：读之前先看一眼段落变没变。
      changed();
      const videoId = videoNow();
      const { state, cues } = stateOf(videoId);
      const settling = now() - lastChangeTime < SETTLE_MS;
      // 用户刚把面板关上再打开，页面还在取这个视频的文字稿：旧段落还没换掉，等一会儿。
      const refetching = state === "stale" && videoId !== "" && reopenedFor === videoId && now() - reopenedAt < REOPEN_WINDOW_MS;
      // 带页签的面板刚切到文字稿时，文字稿内容还没放进来，看着像选的是章节：也等一会儿。
      if ((state === "loading" || state === "chapters" || refetching || (state === "ready" && settling)) && now() - begun < LOADING_LIMIT_MS) {
        await sleep(SETTLE_MS / 2);
        continue;
      }
      const details = info(videoId);
      const usable = videoId === asked && state === "ready" && plausible(cues, details.durationSec);
      const shown: PanelState = state === "ready" && !usable ? "stale" : state;
      const ready = shown === "ready";
      return { videoId, state: shown, stamp, label: lastLabel, cues: ready ? cues : [], info: details, player: ready ? playerTracks() : null };
    }
  }

  return {
    handle(message) {
      const request = message as Partial<PanelRequest> | null;
      const videoId = typeof request?.req?.videoId === "string" ? request.req.videoId : null;
      if (videoId === null) return null;
      if (request?.type === "youtube.panel") return snapshot(videoId);
      if (request?.type === "youtube.current") {
        changed();
        const current = videoNow();
        return Promise.resolve({ videoId: current, stamp, label: lastLabel, durationSec: durationOf(current) });
      }
      if (request?.type === "youtube.tracks") return Promise.resolve(tracksForCard(videoId));
      return null;
    },
    stop() {
      stopAttach();
      for (const stop of watched.values()) stop();
      watched.clear();
    },
  };
}
