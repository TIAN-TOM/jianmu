// 观看会话、播放上报、侧边栏报视频信息、模式切换、卡片手动展开收起和清除频道偏好这几条消息的请求和回复。
import type { CardOverride, Mode, SessionView } from "../../core/mode/types.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { EmptyRequest } from "./core.ts";

/** 内容脚本报这个视频的时长和频道，每个视频一条。视频要等于发送方标签页地址上的那个。 */
export interface PlaybackInfoRequest {
  readonly video: VideoKey;
  readonly durationSec?: number;
  /** 这个站上的频道编号，读不到时不带。 */
  readonly channel?: string;
}

/** 内容脚本从会话里的累计秒数接着计；不用再报时 report 是 false。 */
export interface PlaybackInfoReply {
  readonly playedSec: number;
  readonly report: boolean;
}

export interface PlaybackMilestoneRequest {
  readonly video: VideoKey;
  readonly playedSec: number;
}

export interface PlaybackMilestoneReply {
  readonly report: boolean;
}

/** 侧边栏报适配层读到的这个视频的时长和频道编号，读不到的不带。 */
export interface SessionDescribeRequest {
  readonly tabId: number;
  readonly video: VideoKey;
  readonly durationSec?: number;
  readonly channel?: string;
}

/** 侧边栏按标签页读；卡片只读自己所在的标签页，不带参数。 */
export type SessionGetRequest = { readonly tabId: number } | EmptyRequest;

export interface SessionReply {
  readonly session: SessionView | null;
}

/** 主动点模式切换记成手动并记住频道；撤销自动切换回到打开时的模式，不记频道。channel 是侧边栏读到的这个站上的频道编号。 */
export type SessionSetModeRequest =
  | { readonly tabId: number; readonly video: VideoKey; readonly intent: "manual"; readonly mode: Mode; readonly channel?: string }
  | { readonly tabId: number; readonly video: VideoKey; readonly intent: "undo-auto" };

export interface SessionChangedReply {
  readonly session: SessionView;
}

export interface SessionSetModeReply extends SessionChangedReply {
  /** 这次切换记住了频道，以后这个频道先进这个模式。 */
  readonly remembered: boolean;
}

/** 侧边栏点「不记」：忘掉这个标签页上视频所在的频道。频道按后台记在会话里的算，不收页面报的。 */
export interface ChannelForgetRequest {
  readonly tabId: number;
  readonly video: VideoKey;
}

export interface ChannelForgetReply {
  /** 真的忘掉了一个频道；会话里没记频道时是 false。 */
  readonly forgotten: boolean;
}

/** 设置页「速读和精读」一节写记住了几个。 */
export interface ChannelCountReply {
  readonly count: number;
}

/** 卡片在自己所在的标签页上手动展开或收起，换视频即失效。 */
export interface CardOverrideRequest {
  readonly video: VideoKey;
  readonly value: CardOverride;
}

export interface SessionApi {
  "playback.info": { req: PlaybackInfoRequest; res: PlaybackInfoReply };
  "playback.milestone": { req: PlaybackMilestoneRequest; res: PlaybackMilestoneReply };
  "session.get": { req: SessionGetRequest; res: SessionReply };
  "session.describe": { req: SessionDescribeRequest; res: SessionChangedReply };
  "session.setMode": { req: SessionSetModeRequest; res: SessionSetModeReply };
  "card.setOverride": { req: CardOverrideRequest; res: SessionChangedReply };
  /** 收起的卡片只读自己所在标签页的本机章节，不用读取站点。 */
  "card.chapters": { req: EmptyRequest; res: { readonly video: VideoKey; readonly chapters: readonly { readonly title: string; readonly timestampSeconds: number }[] } };
  "channels.clear": { req: EmptyRequest; res: EmptyRequest };
  "channels.forget": { req: ChannelForgetRequest; res: ChannelForgetReply };
  "channels.count": { req: EmptyRequest; res: ChannelCountReply };
}
