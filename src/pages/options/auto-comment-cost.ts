// 仅当概览会使用评论时，才把这段提示打进设置页。
import { byLang } from "../shared/ui-lang.ts";
import { AUTO_COMMENT_COST_HANT } from "./auto-comment-cost-hant.ts";

export const autoCommentCost = (): string => byLang(
  "观看前就可能发送字幕、视频信息和首批热评，并产生费用。",
  "Subtitles, video details and the first batch of top comments may be sent and charges may apply before you watch.",
  AUTO_COMMENT_COST_HANT,
);
