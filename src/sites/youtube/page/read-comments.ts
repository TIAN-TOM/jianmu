// 读观看页上已经加载出来的评论（PRD F23、第 8.2 节第 9 条）：只看不动，不点、不滚、不发请求。
// 只读每条顶层评论的正文、点赞数和是否置顶，不读昵称、头像和评论者的频道。只在构建开关 FEATURE_COMMENTS 打开时进包。
import { clipSiteComments } from "../../../core/comment-text.ts";
import type { VideoRef } from "../../../core/video-ref.ts";
import { COMMENT_LIMITS, likesOf, type CommentReply, type CommentRequest, type PageComment } from "./comment-types.ts";
import { videoOnPage } from "./panel-dom.ts";
import { squash } from "./values.ts";

// 评论区和其中的每一条顶层评论；回复在另一块里，不读。
export const COMMENT_SECTION = "ytd-comments#comments";
const THREADS = "ytd-comment-thread-renderer";
const TOP_LEVEL = "#comment-container";
const TEXT = "#content-text";
const LIKES = "#vote-count-middle";
const PINNED_BADGE = "#pinned-comment-badge";

/** 页面上已经加载出来的顶层评论，最多 COMMENT_LIMITS.count 条。 */
export function loadedComments(document: Document): PageComment[] {
  const section = document.querySelector(COMMENT_SECTION);
  if (!section) return [];
  const comments: PageComment[] = [];
  for (const thread of Array.from(section.querySelectorAll(THREADS))) {
    if (comments.length >= COMMENT_LIMITS.count) break;
    const top = thread.querySelector(TOP_LEVEL);
    const text = squash(top?.querySelector(TEXT)?.textContent);
    if (!top || !text) continue;
    const pinned = squash(top.querySelector(PINNED_BADGE)?.textContent) !== "";
    comments.push({ text, likes: likesOf(top.querySelector(LIKES)?.textContent), pinned });
  }
  return comments;
}

export interface CommentReaderDeps {
  readonly document: Document;
  readonly currentRef: () => VideoRef | null;
}

export interface CommentReader {
  readonly videoChanged: () => void;
  /** 认得的请求回 Promise，认不出的回 null。 */
  readonly handle: (message: unknown) => Promise<CommentReply> | null;
}

export function createCommentReader({ document, currentRef }: CommentReaderDeps): CommentReader {
  // 站内切换时，网址和播放器可能已经更新，评论仍是上一条视频的。
  // 只记节点身份，不保留正文。首批仍夹着旧节点时，这一轮都不用。
  const previous = new WeakSet<Element>();
  let current = currentRef()?.videoId;
  const threads = () => document.querySelector(COMMENT_SECTION)?.querySelectorAll(THREADS) ?? [];
  const videoChanged = (): void => {
    const next = currentRef()?.videoId;
    if (current === next) return;
    if (current) for (const thread of threads()) previous.add(thread);
    current = next;
  };
  return {
    videoChanged,
    handle(message) {
      const request = message as Partial<CommentRequest> | null;
      if (request?.type !== "youtube.comments" || typeof request.req?.videoId !== "string") return null;
      videoChanged();
      const videoId = videoOnPage(document, currentRef());
      if (videoId && videoId === request.req.videoId && Array.from(threads()).some((thread) => previous.has(thread))) {
        return Promise.resolve({ videoId: "", readCount: 0, comments: [] });
      }
      // 页面上不是问的那个视频时不交评论，免得把上一个视频的评论算到这一个头上。
      // 加载判断仍看原来的页面。即使全被过滤掉，也不应再滚到评论区。
      const batch = videoId === request.req.videoId ? loadedComments(document) : [];
      return Promise.resolve({ videoId, ...clipSiteComments(batch, COMMENT_LIMITS.text) });
    },
  };
}
