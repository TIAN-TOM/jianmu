// 先用观看页上看得到的资料。页面已经给出的结构化信息只补缺项，先核对它属于当前视频，不请求其他页面。
import { parseWatchUrl } from "../url.ts";
import { END_SLACK_SEC, PANEL_LIMITS, type PanelInfo } from "./panel-types.ts";
import { squash } from "./values.ts";

const VIDEO_OBJECTS = '[itemscope][itemtype$="/VideoObject"]';
const CHANNEL = /^UC[\w-]{1,62}$/;
const DURATION = /^PT(?:(\d{1,2})H)?(?:(\d{1,4})M)?(?:(\d{1,5}(?:\.\d+)?)S)?$/;

const content = (parent: ParentNode, selector: string): string => parent.querySelector(selector)?.getAttribute("content")?.trim() ?? "";

function markedDuration(text: string): number {
  const match = DURATION.exec(text);
  if (!match) return 0;
  const [, hours = "0", minutes = "0", seconds = "0"] = match;
  const total = Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  return total > 0 && total <= PANEL_LIMITS.seconds ? total : 0;
}

function markedInfo(document: Document, videoId: string): PanelInfo | null {
  const matches = Array.from(document.querySelectorAll(VIDEO_OBJECTS)).filter((node) => {
    const link = node.querySelector(':scope > link[itemprop="url"]')?.getAttribute("href");
    return link && parseWatchUrl(link)?.videoId === videoId && content(node, ':scope > meta[itemprop="videoId"]') === videoId;
  });
  const [node] = matches;
  if (!node || matches.length !== 1) return null;
  const channel = content(node, ':scope > meta[itemprop="channelId"]');
  return {
    title: squash(content(node, ':scope > meta[itemprop="name"]')).slice(0, PANEL_LIMITS.title),
    author: squash(content(node, ':scope > [itemprop="author"] [itemprop="name"]')).slice(0, PANEL_LIMITS.author),
    description: content(node, ':scope > meta[itemprop="description"]').slice(0, PANEL_LIMITS.description),
    durationSec: markedDuration(content(node, ':scope > meta[itemprop="duration"]')),
    channelId: CHANNEL.test(channel) ? channel : null,
  };
}

function conflicts(shown: PanelInfo, marked: PanelInfo): boolean {
  if (shown.title && marked.title && shown.title !== marked.title) return true;
  if (shown.author && marked.author && shown.author !== marked.author) return true;
  if (shown.channelId && marked.channelId && CHANNEL.test(shown.channelId) && shown.channelId !== marked.channelId) return true;
  return shown.durationSec > 0 && marked.durationSec > 0 && Math.abs(shown.durationSec - marked.durationSec) > END_SLACK_SEC;
}

export function mediaDuration(video: HTMLVideoElement | null): number {
  return video && video.duration > 0 && video.duration <= PANEL_LIMITS.seconds ? video.duration : 0;
}

export function pageInfo(document: Document, videoId: string, channel: string | null, video: HTMLVideoElement | null): PanelInfo {
  const shown: PanelInfo = {
    title: squash(document.querySelector("ytd-watch-metadata h1")?.textContent).slice(0, PANEL_LIMITS.title),
    author: squash(document.querySelector("ytd-watch-metadata ytd-channel-name a")?.textContent).slice(0, PANEL_LIMITS.author),
    channelId: channel && channel.length <= PANEL_LIMITS.channelId ? channel : null,
    description: (document.querySelector("ytd-watch-metadata #description-inline-expander")?.textContent ?? "").trim().slice(0, PANEL_LIMITS.description),
    durationSec: mediaDuration(video),
  };
  if (!videoId || (shown.title && shown.author && shown.channelId && shown.description && shown.durationSec)) return shown;
  const marked = markedInfo(document, videoId);
  if (marked && conflicts(shown, marked)) return shown;
  // 站内换视频时，页头和正文可能先后更新。没有对应的观看页链接，不拿页头标题补缺。
  const headTitle = !shown.title && parseWatchUrl(content(document, 'head meta[property="og:url"]'))?.videoId === videoId
    ? squash(content(document, 'head meta[property="og:title"]')).slice(0, PANEL_LIMITS.title) : "";
  if (headTitle && marked?.title && headTitle !== marked.title) return shown;
  // 仅在主视频已挂上、时长还没加载时补时长。广告、直播和找不到主视频时都不推断。
  const waiting = video && (Number.isNaN(video.duration) || video.duration === 0);
  return {
    title: shown.title || marked?.title || headTitle,
    author: shown.author || marked?.author || "",
    channelId: shown.channelId ?? marked?.channelId ?? null,
    description: shown.description || marked?.description || "",
    durationSec: waiting && marked ? marked.durationSec : shown.durationSec,
  };
}
