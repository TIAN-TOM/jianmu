// 解释当前画面的错误码和给用户看的三段话。只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进包，只从 errors.ts 的开关分支引用。
// 截帧的拒绝各对应一个码；模型不能看图单独一个码，提示去设置页换模型，不重试。
import type { ErrorCopy } from "./copy.ts";

export type FrameErrorCode =
  | "FRAME_NO_VIDEO"
  | "FRAME_AD_PLAYING"
  | "FRAME_VIDEO_CHANGED"
  | "FRAME_NOT_READY"
  | "FRAME_PROTECTED"
  | "FRAME_UNREADABLE"
  | "FRAME_NOT_FOREGROUND"
  | "FRAME_UNREACHABLE"
  | "FRAME_BAD_CAPTURE"
  | "FRAME_RATE_LIMITED"
  | "FRAME_INTERRUPTED"
  | "AI_IMAGE_UNSUPPORTED";

const NOT_SENT = "这次没有发送画面。";

export const FRAME_ERROR_TEXT: Readonly<Record<FrameErrorCode, ErrorCopy>> = {
  FRAME_NO_VIDEO: { cause: "页面上没找到视频。", impact: NOT_SENT, next: "请等视频加载后再试。" },
  FRAME_AD_PLAYING: { cause: "正在播广告。", impact: NOT_SENT, next: "请等广告结束后再试。" },
  FRAME_VIDEO_CHANGED: { cause: "页面上的视频换了，或者还在切换。", impact: NOT_SENT, next: "请等新视频开始播放后再试。" },
  FRAME_NOT_READY: { cause: "画面还没加载好。", impact: NOT_SENT, next: "请等视频画面加载后再试。" },
  FRAME_PROTECTED: { cause: "视频已加密，或暂时无法确认是否加密。", impact: "简幕没有截取或发送画面。" },
  FRAME_UNREADABLE: { cause: "浏览器不允许简幕读取这个视频的画面。", impact: NOT_SENT },
  FRAME_NOT_FOREGROUND: { cause: "视频页不在前台。", impact: NOT_SENT, next: "请切回视频页再试。" },
  FRAME_UNREACHABLE: { cause: "视频页还没连上简幕。", impact: NOT_SENT, next: "请刷新视频页后重试。" },
  FRAME_BAD_CAPTURE: { cause: "截取的画面异常，简幕没有使用。", impact: NOT_SENT, next: "请再试一次。" },
  FRAME_RATE_LIMITED: { cause: "这个标签页的画面解释已达到每分钟 6 次的上限。", impact: NOT_SENT, next: "请稍后再试。" },
  FRAME_INTERRUPTED: { cause: "简幕的后台进程中断，未能完成画面解释。", impact: "已发出的请求仍可能产生费用。", next: "请再试一次。" },
  AI_IMAGE_UNSUPPORTED: {
    cause: "画面解释所用的模型不支持图片输入。",
    impact: "这次未能获取结果。",
    next: "请在设置页的「按功能选模型」中，为画面解释选择支持图片输入的模型。",
  },
};

const NOT_SENT_EN = "The frame wasn't sent.";

export const FRAME_ERROR_TEXT_EN: Readonly<Record<FrameErrorCode, ErrorCopy>> = {
  FRAME_NO_VIDEO: { cause: "Jianmu couldn’t find a video on this page.", impact: NOT_SENT_EN, next: "Wait for the video to appear, then click again." },
  FRAME_AD_PLAYING: { cause: "An ad is playing.", impact: NOT_SENT_EN, next: "Wait for the ad to finish, then click again." },
  FRAME_VIDEO_CHANGED: { cause: "The video on the page has changed, or is still changing.", impact: NOT_SENT_EN, next: "Wait for the new video to start playing, then click again." },
  FRAME_NOT_READY: { cause: "The picture hasn't loaded yet.", impact: NOT_SENT_EN, next: "Wait until the video shows a picture, then click again." },
  FRAME_PROTECTED: { cause: "This video uses protected playback, or Jianmu can't tell whether it does.", impact: "Jianmu didn’t capture or send a frame." },
  FRAME_UNREADABLE: { cause: "The browser won't let Jianmu read this video's picture.", impact: NOT_SENT_EN },
  FRAME_NOT_FOREGROUND: { cause: "The video page isn't the active tab.", impact: NOT_SENT_EN, next: "Switch back to the video page, then click again." },
  FRAME_UNREACHABLE: { cause: "The video page isn't connected to Jianmu yet.", impact: NOT_SENT_EN, next: "Refresh the video page, then click again." },
  FRAME_BAD_CAPTURE: { cause: "The captured frame was invalid, so Jianmu didn’t use it.", impact: NOT_SENT_EN, next: "Click again." },
  FRAME_RATE_LIMITED: { cause: "This tab has reached the limit of 6 frame explanations per minute.", impact: NOT_SENT_EN, next: "Wait a moment, then click again." },
  FRAME_INTERRUPTED: { cause: "Jianmu’s background process stopped before the explanation was ready.", impact: "Your provider may still charge for requests already sent.", next: "Click again." },
  AI_IMAGE_UNSUPPORTED: {
    cause: "The model selected for frame explanations doesn’t accept images.",
    impact: "No result was returned.",
    next: "Under “Models per feature” in settings, choose a model that accepts images for frame explanations.",
  },
};
