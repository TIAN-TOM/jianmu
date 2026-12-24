// 扩展内部的消息类型汇总：发送方、页面发给后台的消息、后台的广播、端口名。
// 各领域的请求和回复在 messages/ 下各一份，这里每个领域一行。
import type { ErrorCode, Result } from "../core/errors.ts";
import type { SessionView } from "../core/mode/types.ts";
import type { LanguageSetting } from "../core/output-lang.ts";
import type { LearningAnalysis } from "../core/notes/records.ts";
import type { TaskView } from "../core/tasks.ts";
import type { Platform, VideoKey } from "../core/video-ref.ts";
import type { AiApi, AutoPauseReason } from "./messages/ai.ts";
import type { BatchApi, BatchIn, BatchOut } from "./messages/batch.ts";
import type { CoreApi } from "./messages/core.ts";
import type { BackupExportIn, BackupExportOut, BackupImportIn, BackupImportOut, DataApi } from "./messages/data.ts";
import type { FrameApi } from "./messages/frame.ts";
import type { YoutubeApi } from "./messages/youtube.ts";
import type { GrantsApi } from "./messages/grants.ts";
import type { ImportsApi } from "./messages/imports.ts";
import type { NotesApi } from "./messages/notes.ts";
import type { OverviewApi } from "./messages/overview.ts";
import type { QaApi } from "./messages/qa.ts";
import type { RatingsApi } from "./messages/ratings.ts";
import type { SessionApi } from "./messages/session.ts";
import type { TaskApi } from "./messages/tasks.ts";
import type { TranscriptApi } from "./messages/transcript.ts";
import type { TranslateIn, TranslateOut } from "./messages/translate.ts";
import type { AccentTheme } from "./settings-schema.ts";

/** 各站的内容脚本，按平台细分。 */
export type ContentSender = `content:${Platform}`;

/** 路由表按这几类放行。page 再按页面细分，内容脚本按站点细分。 */
export type SenderKind = "panel" | "page" | "card" | ContentSender;

// 平台表：加了平台这里不补就过不了类型检查，内容脚本的发送方跟着它生成。
const PLATFORMS: Readonly<Record<Platform, true>> = { bilibili: true, youtube: true };
export const isPlatform = (value: unknown): value is Platform => typeof value === "string" && Object.hasOwn(PLATFORMS, value);

/** 所有站的内容脚本：放行各站内容脚本的路由用它，不逐个写站名。 */
export const CONTENT_SENDERS: readonly ContentSender[] = (Object.keys(PLATFORMS) as Platform[]).map((platform) => `content:${platform}` as const);

/** 扩展页面里，路由能点名放行的几个。认不出的扩展页面一律不放行。 */
export type PageName = "options" | "triage";

export interface Api extends
  CoreApi,
  AiApi,
  TaskApi,
  SessionApi,
  GrantsApi,
  TranscriptApi,
  ImportsApi,
  OverviewApi,
  QaApi,
  RatingsApi,
  NotesApi,
  DataApi,
  BatchApi,
  FrameApi,
  YoutubeApi {}

export type RouteName = keyof Api;

export type Envelope = { [K in RouteName]: { readonly type: K; readonly req: Api[K]["req"] } }[RouteName];

export type Reply<K extends RouteName> = Result<Api[K]["res"]>;

export type Broadcast =
  | { readonly type: "task.changed"; readonly task: TaskView }
  | { readonly type: "overview.preview"; readonly video: VideoKey; readonly taskId: string; readonly analysis: LearningAnalysis; readonly done: number; readonly total: number }
  | { readonly type: "overview.updated"; readonly video: VideoKey; readonly verdictPending: boolean }
  | { readonly type: "notes.changed"; readonly deleted?:true; readonly id?:string; readonly video?: VideoKey }
  /** 只通知重新算，不广播视频、频道和星级。 */
  | { readonly type: "ratings.changed" }
  /** 卡片导入或移除字幕文件时仅刷新本机，不借变更通知重问平台。 */
  | { readonly type: "transcript.changed"; readonly video: VideoKey; readonly local?: true }
  | { readonly type: "session.changed"; readonly tabId: number; readonly session: SessionView }
  | { readonly type: "data.cleared"; readonly scope: "cache" | "all" }
  | { readonly type: "panel.follow"; readonly tabId: number }
  /** 这个窗口的侧边栏开了或关了：同一窗口里的卡片据此让位或回来。 */
  | { readonly type: "panel.changed"; readonly windowId: number; readonly open: boolean }
  | { readonly type: "appearance.changed"; readonly accentTheme: AccentTheme; readonly inPageCard: boolean; readonly language: LanguageSetting }
  | { readonly type: "activation.changed"; readonly confirmed: boolean }
  | { readonly type: "auto.changed"; readonly paused: AutoPauseReason | null }
  /** 要用户另外授权的站（YouTube）授权有了变化：撤权时那个站上的内容脚本整套撤下，侧边栏重新认当前页。 */
  | { readonly type: "site.changed"; readonly platform: Platform; readonly enabled: boolean }
  /** 播放器图标只让本标签页、本片的卡片打开确认。 */
  | { readonly type: "frame.requested"; readonly tabId: number; readonly video: VideoKey }
  /** 解释有了变化，卡片和侧边栏按标签页重读。 */
  | { readonly type: "frame.changed"; readonly tabId: number };

export type BroadcastType = Broadcast["type"];

/** 页面和后台之间的长连接：翻译、批量处理，导出和导入备份。 */
export type PortName = "translate" | "batch" | "backup.export" | "backup.import";

/** 各端口两个方向的消息，由各领域在 messages/ 下定义后填进来。 */
export interface PortApi {
  translate: { readonly in: TranslateIn; readonly out: TranslateOut };
  batch: { readonly in: BatchIn; readonly out: BatchOut };
  "backup.export": { readonly in: BackupExportIn; readonly out: BackupExportOut };
  "backup.import": { readonly in: BackupImportIn; readonly out: BackupImportOut };
}

/** 后台在端口上回页面的通知：这条消息没收，或者启用失效、马上断开。 */
export interface PortNotice {
  readonly type: "port.error";
  readonly code: ErrorCode;
}

export type PortMessage<P extends PortName> = PortApi[P]["in"];
export type PortEvent<P extends PortName> = PortApi[P]["out"] | PortNotice;
