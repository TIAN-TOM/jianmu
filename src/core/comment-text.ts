// 两站在截短长评之前共用的正文检查。只依赖纯文本，页面和后台都能用。
/** 站点读回来的一条评论，和站点契约里的形状一致。 */
export interface CommentInput {
  readonly text: string;
  readonly likes: number;
  readonly pinned: boolean;
}

/** 两站都只读首批。读到多少按去重后的正文算，联系方式过滤和模型引用都不能改变这个数。 */
export const COMMENT_BATCH_LIMIT = 20;

export interface CommentBatch {
  readonly readCount: number;
  readonly comments: readonly CommentInput[];
}

// 明显的联系方式和链接：邮箱、网址、手机号、带号码的社交账号。宁可多跳几条，不把别人的联系方式发出去。
const CONTACT_PATTERNS: readonly RegExp[] = [
  /(?<![\w.+-])[\w.+-]+@[\w-]+\.[\w.-]+/,
  /https?:\/\/|www\.|\b[\w-]+\.(?:com|cn|net|org|io|me|tv)\b/i,
  /(?<!\d)1[3-9]\d(?:[ -]?\d{4}){2}(?!\d)/,
  /\+\d[\d\s-]{7,}\d/,
  // 英文的账号名前后要是词的边界，后面的号码里要有数字，免得把 timeline、pipeline 这类普通词当成账号。
  /(?<![a-z])(?:qq|vx|wx|wechat|telegram|whatsapp|line\s*id)(?![a-z])\s*[号號]?\s*:?\s*(?=[\w-]*\d)[\w-]{5,}/i,
  /(?:微信|v信|电报|電報)\s*[号號]?\s*:?\s*[\w-]{5,}/i,
];

/** 正文里带了联系方式或链接。 */
export function hasContact(text: string): boolean {
  // 仅在识别时处理全角字符和不可见分隔符，不改写原文。
  const normal = squashComment(text.normalize("NFKC").replace(/\p{Cf}/gu, ""));
  return CONTACT_PATTERNS.some((pattern) => pattern.test(normal));
}

export const squashComment = (text: string): string => text.replace(/\s+/g, " ").trim();

/** 站点取满第一批后再裁剪。先看完整正文，不能把联系方式截掉以后又把前半条当成干净的评论。 */
export function clipSiteComments(batch: readonly CommentInput[], limit: number): CommentBatch {
  const comments = batch.flatMap((comment) => {
    if (hasContact(comment.text)) return [];
    if (comment.text.length <= limit) return [comment];
    return [{ ...comment, text: comment.text.slice(0, limit) }];
  });
  return { readCount: batch.length, comments };
}
