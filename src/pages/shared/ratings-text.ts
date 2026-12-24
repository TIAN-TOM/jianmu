import type { VideoKind } from "../../core/ratings.ts";
import { RATINGS_HANT } from "./ratings-text-hant.ts";
import { byLang } from "./ui-lang.ts";

const ZH = {
  rate: "我来评",
  mine: "我的评分",
  count: (n: number) => `已评 ${n} 个视频。`,
  clear: "清空个人评分",
  question: "删除所有评分和推荐偏好？模型原分和频道的阅读模式会保留。此操作无法撤销。",
  confirm: "确认清空",
  cleared: "已清空评分和推荐偏好。",
  clearFailed: "未能清空评分，请重试。",
  rated: (stars: number) => `我打了 ${stars} 星`,
  stars: (stars: number) => `${stars} 星`,
  undo: "撤销评分",
  notice: "简幕只在本机保留最近 500 个视频的评分，按视频类型和频道调整推荐分。评分不会上传或备份，可在设置中清空。",
  loading: "正在读取评分…",
  failed: "未能读取评分，请重试。",
  notSaved: "未能保存评分，请重试。",
  retry: "重试",
  original: (stars: number) => `模型原分 ${stars}`,
  recommended: (stars: string) => `推荐 ${stars}`,
  type: (name: string) => `视频类型 · ${name}`,
  channel: "同一频道",
  match: (what: string) => `参考你对${what}的评分`,
  and: "和",
  kinds: {
    interview: "访谈", review: "评测", course: "课程", tutorial: "教程", documentary: "纪录片",
    science: "科普", news: "新闻", music: "音乐", travel: "旅行", vlog: "生活记录",
  } satisfies Record<VideoKind, string>,
};

export type RatingsText = typeof ZH;

const EN: RatingsText = {
  rate: "Rate video",
  mine: "My rating",
  count: (n) => `You’ve rated ${n} ${n === 1 ? "video" : "videos"}.`,
  clear: "Clear my ratings",
  question: "Delete all your ratings and recommendation preferences? Model scores and each channel’s reading mode will be kept. This can’t be undone.",
  confirm: "Clear ratings",
  cleared: "Ratings and recommendation preferences cleared.",
  clearFailed: "Couldn’t clear your ratings. Try again.",
  rated: (stars) => `My rating ${stars}/5`,
  stars: (stars) => `${stars} ${stars === 1 ? "star" : "stars"}`,
  undo: "Remove rating",
  notice: "Jianmu keeps your 500 most recent video ratings on this device. It uses them to adjust recommendation scores by genre and channel. Ratings are never uploaded or backed up. You can clear them in settings.",
  loading: "Loading your rating…",
  failed: "Couldn’t load your rating. Try again.",
  notSaved: "Couldn’t save your rating. Try again.",
  retry: "Try again",
  original: (stars) => `Model score ${stars}`,
  recommended: (stars) => `For you ${stars}`,
  type: (name) => `Genre · ${name}`,
  channel: "this channel",
  match: (what) => `Based on your ratings for ${what}`,
  and: " and ",
  kinds: {
    interview: "interviews", review: "reviews", course: "courses", tutorial: "tutorials", documentary: "documentaries",
    science: "science", news: "news", music: "music", travel: "travel", vlog: "vlogs",
  },
};

export const ratingsText = (): RatingsText => byLang(ZH, EN, RATINGS_HANT);
