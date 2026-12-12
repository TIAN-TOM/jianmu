// 评分只在扩展内部流转。不发送标题、作者名和视频正文。
import type { VerdictStars } from "../../core/ai/verdict.ts";
import type { RatingSummary, RatingView, VideoKind } from "../../core/ratings.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { EmptyRequest } from "./core.ts";

export interface RatingRequest {
  readonly video: VideoKey;
  readonly kind: VideoKind | null;
  /** 已读到的视频信息里的频道编号。没有就由后台查本次观看会话。 */
  readonly channelId?: string;
  /** 侧边栏点名所在的标签页，卡片只能用自己这一页。 */
  readonly tabId?: number;
}

export interface RateRequest extends RatingRequest {
  /** null 表示撤销这个视频的评分。 */
  readonly stars: VerdictStars | null;
}

/** 只给已启用的粗筛页。只列本机稍后再看中有偏好差值的视频，不返回历史星级或频道标识。 */
export interface TriageAdjustments {
  readonly fetchedAt: number;
  readonly adjustments: Readonly<Record<string, number>>;
}

export interface RatingsApi {
  "ratings.get": { req: RatingRequest; res: RatingView };
  "ratings.set": { req: RateRequest; res: RatingView };
  "ratings.count": { req: EmptyRequest; res: { readonly count: number } };
  "ratings.summary": { req: EmptyRequest; res: RatingSummary };
  "ratings.triage": { req: EmptyRequest; res: TriageAdjustments };
  "ratings.clear": { req: EmptyRequest; res: EmptyRequest };
}
