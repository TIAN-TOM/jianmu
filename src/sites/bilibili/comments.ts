// 读当前视频按热度排的第一页评论（PRD F23）：只读正文、点赞数和是否置顶，不读评论者身份。
// 只在构建开关 FEATURE_COMMENTS 打开时进包，只从 service.ts 的开关分支引用。
import { clipSiteComments, COMMENT_BATCH_LIMIT, type CommentBatch } from "../../core/comment-text.ts";
import type { SiteCtx, SiteResult, TopComment, VideoInfo } from "../types.ts";
import { REPLY_URL, type BiliHttp } from "./http.ts";
import { platformId, readVideoInfo } from "./video-info.ts";

interface RawReply {
  readonly oid?: unknown;
  readonly rpid?: unknown;
  readonly like?: unknown;
  readonly invisible?: unknown;
  readonly content?: { readonly message?: unknown } | null;
}

interface ReplyPage {
  readonly replies?: unknown;
  readonly top_replies?: unknown;
}

/** 一次最多交出的条数，和平台第一页一样多。 */
export const COMMENT_LIMIT = COMMENT_BATCH_LIMIT;
/** 单条正文最多留的字数，超出的截掉，免得一条长评占满材料。 */
export const COMMENT_MAX_CHARS = 1000;

const HOT_ORDER = "3";
const VIDEO_KIND = "1";

function parseReply(raw: RawReply, pinned: boolean): TopComment | null {
  const text = typeof raw.content?.message === "string" ? raw.content.message.trim() : "";
  if (!text) return null;
  const likes = typeof raw.like === "number" || typeof raw.like === "string" ? Number(raw.like) : 0;
  return { text, likes: Number.isFinite(likes) && likes > 0 ? Math.floor(likes) : 0, pinned };
}

function listOf(value: unknown): readonly (RawReply | null)[] {
  return Array.isArray(value) ? value : [];
}

/** 置顶的排前面，同一条在两处都出现时只留置顶那份，最多交出 COMMENT_LIMIT 条。 */
export function parseTopComments(data: unknown, videoNumber?: string): SiteResult<CommentBatch> {
  if (typeof data !== "object" || data === null) return { ok: false, code: "MALFORMED", reach: "item", detail: "no-reply-data" };
  const page = data as ReplyPage;
  if (page.replies === undefined && page.top_replies === undefined) {
    return { ok: false, code: "MALFORMED", reach: "item", detail: "no-reply-data" };
  }
  if ([page.replies, page.top_replies].some((list) => list != null && !Array.isArray(list))) {
    return { ok: false, code: "MALFORMED", reach: "item", detail: "replies-not-list" };
  }
  const seen = new Set<string>();
  const comments: TopComment[] = [];
  for (const [rows, pinned] of [[listOf(page.top_replies), true], [listOf(page.replies), false]] as const) {
    for (const raw of rows) {
      if (comments.length >= COMMENT_LIMIT) break;
      if (!raw || raw.invisible === true) continue;
      // 只用平台另带的视频编号复核归属，不把它随评论交出去。冲突时整批跳过，不另读一遍。
      if (videoNumber && raw.oid !== undefined && platformId(raw.oid) !== videoNumber) return { ok: false, code: "VIDEO_CHANGED" };
      const id = typeof raw.rpid === "number" || typeof raw.rpid === "string" ? String(raw.rpid) : "";
      if (id && seen.has(id)) continue;
      const entry = parseReply(raw, pinned);
      if (!entry) continue;
      if (id) seen.add(id);
      comments.push(entry);
    }
  }
  return { ok: true, value: clipSiteComments(comments, COMMENT_MAX_CHARS) };
}

/**
 * 读一次，不翻页；登录门、限速和退避都在请求出口里，被拒或限流就照实交回，不另外再试。
 * 手上的视频信息里没有站内编号时先读一次视频信息，付费的在那一步就停下。
 */
export async function readTopComments(http: BiliHttp, info: VideoInfo, ctx: SiteCtx): Promise<SiteResult<CommentBatch>> {
  let siteRef = info.siteRef;
  if (!siteRef) {
    const read = await readVideoInfo(http, info.ref, ctx);
    if (!read.ok) return read;
    siteRef = read.value.siteRef;
  }
  if (!siteRef) return { ok: false, code: "MALFORMED", reach: "item", detail: "no-video-number" };
  const params = { oid: siteRef, type: VIDEO_KIND, mode: HOT_ORDER };
  const data = await http.getData({ url: REPLY_URL, params }, ctx);
  return data.ok ? parseTopComments(data.value, siteRef) : data;
}

/** 给站点服务的那一项。 */
export function commentReader(http: BiliHttp): (info: VideoInfo, ctx: SiteCtx) => Promise<SiteResult<CommentBatch>> {
  return (info, ctx) => readTopComments(http, info, ctx);
}
