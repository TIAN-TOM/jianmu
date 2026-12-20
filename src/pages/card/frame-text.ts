// 只有打开画面解释的构建引用这份文字。设置、停止、准备中等沿用卡片通用文案。
import { byLang } from "../shared/ui-lang.ts";
import { CARD_FRAME_HANT } from "./frame-text-hant.ts";

const CARD_FRAME_ZH = {
  button: "解释画面",
  notice: "你选的模型会收到一帧画面和时间点。如果有视频标题或前后几句字幕，也会一并发送。模型服务可能收费或消耗额度。",
  send: "发送画面",
  capturing: "正在截取画面…",
  thinking: "正在解释画面…",
  recent: "最近的画面解释",
  unavailable: "现在还不能发送，请先到设置里检查模型服务。",
  login: "视频画面没有发出。请先登录 B 站，再试一次。",
  stopped: "已停止这次解释。如果请求已经发出，仍可能收费或消耗额度。",
  more: "查看更早的解释",
  less: "收起更早的解释",
};

export type CardFrameText = typeof CARD_FRAME_ZH;

const CARD_FRAME_EN: CardFrameText = {
  button: "Explain a frame",
  notice: "Your chosen model will receive a frame, its timestamp and, if available, the video title and nearby subtitle lines. Your model provider may charge for this or count it towards your quota.",
  send: "Send a frame",
  capturing: "Capturing a frame…",
  thinking: "Explaining the frame…",
  recent: "Recent frame explanations",
  unavailable: "Can't send a frame yet. Check your model provider in Settings first.",
  login: "The video frame wasn’t sent. Sign in to Bilibili, then try again.",
  stopped: "Explanation stopped. Your model provider may still charge for anything already sent or count it towards your quota.",
  more: "Show earlier explanations",
  less: "Hide earlier explanations",
};

export const cardFrameText = (): CardFrameText => byLang(CARD_FRAME_ZH, CARD_FRAME_EN, CARD_FRAME_HANT);
