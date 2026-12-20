// 后台路由自己的错误码：发送方、不认识的请求、启用闸门、请求形状、卡片开关、存储写满和没料到的失败；
// 另有两个由页面的消息客户端给出：请求没送到后台，送到以后等回复时断了。
import type { ErrorCopy } from "./copy.ts";

export type RoutingErrorCode =
  | "FORBIDDEN"
  | "UNKNOWN_ROUTE"
  | "NOT_ENABLED"
  | "INVALID_REQUEST"
  | "CARD_DISABLED"
  | "STORAGE_FULL"
  | "BACKGROUND_FAILED"
  | "BACKGROUND_UNREACHABLE"
  | "BACKGROUND_DROPPED";

const NOT_ABOUT_ACCOUNTS = "这和视频网站的账号、模型服务的密钥和网络都无关。";

export const ROUTING_ERROR_TEXT: Readonly<Record<RoutingErrorCode, ErrorCopy>> = {
  FORBIDDEN: { cause: "当前页面不允许这项操作。", impact: "这项操作未执行。" },
  UNKNOWN_ROUTE: {
    cause: "简幕后台仍在运行旧版，无法处理这个请求。",
    impact: "这项操作未执行，笔记和概览不受影响。",
    next: "重新加载简幕后再试。",
  },
  NOT_ENABLED: { cause: "还没启用简幕。", impact: "简幕没有读取内容，也没有发送给模型。", next: "在侧边栏或设置页点「启用简幕」。" },
  INVALID_REQUEST: { cause: "请求内容有误。", impact: "这次请求未处理。", next: "请关闭当前页面，重新打开后再试。" },
  CARD_DISABLED: { cause: "播放页卡片已在设置中关闭。", next: "请在设置页的「播放页」一栏开启卡片，或使用侧边栏。" },
  STORAGE_FULL: {
    cause: "浏览器给简幕的存储空间满了。",
    impact: "这次未能保存，已有内容不受影响。",
    next: "请在设置页点击「清除缓存」腾出空间后重试。笔记和概览都会保留。",
  },
  BACKGROUND_FAILED: { cause: "简幕后台出错。", impact: "这次操作未完成。", next: "稍后再试。" },
  BACKGROUND_UNREACHABLE: {
    cause: "无法连接简幕后台，请求未发出。",
    impact: `这次没有向模型发送请求，也没有使用 API 额度。${NOT_ABOUT_ACCOUNTS}`,
    next:
      "请在浏览器的扩展管理页停用简幕，重新启用后再试。这样不会删除笔记和概览。"
      + "如果仍需重装，请先在设置页点击「导出备份」。卸载会清空当前 Chrome 个人资料里的简幕笔记和概览。重装后可用「恢复备份」导回。",
  },
  BACKGROUND_DROPPED: {
    cause: "处理请求时与简幕后台的连接中断，未收到结果。",
    impact: `请求可能已经发给了模型，仍可能产生费用。${NOT_ABOUT_ACCOUNTS}`,
    next: "请先不要重试。稍后重新打开这个视频，查看结果是否已保存。",
  },
};

const NOT_ABOUT_ACCOUNTS_EN = "This has nothing to do with your video site account, your AI service key or your network.";

export const ROUTING_ERROR_TEXT_EN: Readonly<Record<RoutingErrorCode, ErrorCopy>> = {
  FORBIDDEN: { cause: "This action isn’t available on this page.", impact: "The action wasn’t performed." },
  UNKNOWN_ROUTE: {
    cause: "Jianmu's background process is an older version and doesn't recognise this request.",
    impact: "The action wasn’t performed. Your notes and overviews aren’t affected.",
    next: "Reload Jianmu and try again.",
  },
  NOT_ENABLED: { cause: "Jianmu isn't turned on yet.", impact: "Nothing was read or sent to the model.", next: "Click “Turn on Jianmu” in the side panel or in settings." },
  INVALID_REQUEST: { cause: "The request wasn't valid.", impact: "It wasn't processed.", next: "Close and reopen this page, then try again." },
  CARD_DISABLED: { cause: "The video page card is turned off in settings.", next: "To use it, turn it on in the “Video page” section of settings, or use the side panel instead." },
  STORAGE_FULL: {
    cause: "The browser's storage for Jianmu is full.",
    impact: "This wasn't saved. Anything already saved is unaffected.",
    next: "Click “Clear cache” in settings to free up space, then try again. Notes and overviews are kept.",
  },
  BACKGROUND_FAILED: { cause: "Something went wrong in Jianmu's background process.", impact: "This wasn't finished.", next: "Try again later." },
  BACKGROUND_UNREACHABLE: {
    cause: "Jianmu's background process didn't respond, so the request wasn't sent.",
    impact: `Nothing was sent to the model, so no API credit was used. ${NOT_ABOUT_ACCOUNTS_EN}`,
    next:
      "Turn Jianmu off and on again on the browser's extensions page, then try again. This won't delete your notes or overviews. "
      + "If you still need to reinstall Jianmu, select “Export backup” in settings first. Uninstalling deletes your Jianmu notes and overviews from this Chrome profile. After reinstalling, select “Restore backup” to bring them back.",
  },
  BACKGROUND_DROPPED: {
    cause: "Jianmu's background process disconnected partway through, so no result came back.",
    impact: `The model may already have received your request, so your provider may still charge for it. ${NOT_ABOUT_ACCOUNTS_EN}`,
    next: "Don't retry straight away. Wait a moment, then reopen this video to see whether the result was saved.",
  },
};
