// 播放页上「解释当前画面」的图标：和笔记图标同一个浮层。只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进包，只从开关分支引用。
// 点了先在页面上看能不能截（没视频、正在播广告、视频还在切换就地提示），能截就交给后台：后台先打开侧边栏，
// 再向这个页面要当前一帧、请模型解释，结果显示在侧边栏里。截下的画面不落盘，只用于那一次请求。
// 模块顶层只放字面量和函数，理由见 frame.ts 开头。
import { describe } from "../core/errors.ts";
import { inLang, type OutputLang } from "../core/output-lang.ts";
import type { VideoKey } from "../core/video-ref.ts";
import type { FrameRefusal } from "../shared/messages/content.ts";
import { INJECTED } from "../shared/names.ts";
import type { MainVideo } from "../sites/page-types.ts";
import { FRAME_ICON_HANT } from "./frame-icon-hant.ts";
import type { FrameTool } from "./frame.ts";
import type { HoverIconEntry, HoverIcons, IconSpec } from "./hover-icons.ts";
import type { ContentRuntime } from "./runtime.ts";

const FRAME_ZH = {
  title: "解释当前画面",
  panelHint: "点击浏览器工具栏上的简幕图标，可在侧边栏查看结果。",
  sending: "发送中…",
  tooMany: "点击太频繁",
  notSent: "未发送",
  inPanel: "结果在侧边栏",
  clickIcon: "点简幕图标看结果",
  // 闪在图标旁边的短说法，完整说明放在悬停提示里。
  refusals: {
    NO_VIDEO: { short: "没找到视频", long: "页面上没找到视频，所以没有截取画面。" },
    AD_PLAYING: { short: "正在播广告", long: "正在播广告，等广告放完再试。" },
    VIDEO_CHANGED: { short: "视频还在切换", long: "视频已更换或正在切换，这次没有截取画面。" },
    FRAME_NOT_READY: { short: "画面加载中", long: "请等视频画面加载后再试。" },
    PROTECTED: { short: "画面受保护", long: "视频已加密，或暂时无法确认是否加密，因此没有截取画面。" },
    CANVAS_TAINTED: { short: "读不到画面", long: "浏览器限制读取视频画面，因此没有截取画面。" },
    NOT_FOREGROUND: { short: "视频页不在前台", long: "请切回视频页再试。" },
  } satisfies Readonly<Record<FrameRefusal, { readonly short: string; readonly long: string }>>,
};

export type FrameIconText = typeof FRAME_ZH;

const FRAME_EN: FrameIconText = {
  title: "Explain this frame",
  panelHint: "The result is in the side panel. Click the Jianmu icon in the browser toolbar to open it.",
  sending: "Sending…",
  tooMany: "Try again shortly",
  notSent: "Not sent",
  inPanel: "Result in side panel",
  clickIcon: "Click the Jianmu icon",
  refusals: {
    NO_VIDEO: { short: "No video found", long: "No video found on the page, so nothing was captured." },
    AD_PLAYING: { short: "Ad playing", long: "An ad is playing. Wait for it to finish, then try again." },
    VIDEO_CHANGED: { short: "Switching videos", long: "The video changed or is still loading, so nothing was captured." },
    FRAME_NOT_READY: { short: "Frame not ready", long: "Wait for the video to load, then try again." },
    PROTECTED: { short: "Frame is protected", long: "This video is encrypted, or Jianmu can't tell whether it is, so nothing was captured." },
    CANVAS_TAINTED: { short: "Can't read frame", long: "The browser won't let Jianmu read this video's frames, so nothing was captured." },
    NOT_FOREGROUND: { short: "Return to the video", long: "Switch back to the video tab and try again." },
  },
};

const frameIconText = (lang: OutputLang): FrameIconText => inLang(lang, FRAME_ZH, FRAME_EN, FRAME_ICON_HANT);

export function frameIcon(lang: OutputLang): IconSpec {
  return {
    id: INJECTED.frameButton,
    labelClass: INJECTED.frameLabel,
    title: frameIconText(lang).title,
    // 取景框四个角，中间一个点。
    paths: ["M2.5 5.5v-2a1 1 0 0 1 1-1h2", "M10.5 2.5h2a1 1 0 0 1 1 1v2", "M13.5 10.5v2a1 1 0 0 1-1 1h-2", "M5.5 13.5h-2a1 1 0 0 1-1-1v-2", "M8 8h.01"],
  };
}

/** 浮层里排在笔记图标下面的那一项；没有截帧工具时不排。 */
export function frameIconEntries(tool: FrameTool | undefined, onPress: () => void, lang: OutputLang): HoverIconEntry[] {
  return tool ? [{ spec: frameIcon(lang), onPress }] : [];
}

/** 界面语言变了：图标的悬停提示跟着换。 */
export function retitleFrameIcon(icons: Pick<HoverIcons, "icon">, lang: OutputLang): void {
  icons.icon(INJECTED.frameButton)?.setTitle(frameIconText(lang).title);
}

export interface FramePressDeps {
  readonly icons: HoverIcons;
  /** 交给后台：先打开侧边栏，再截帧、请模型解释。 */
  readonly runtime: Pick<ContentRuntime, "send">;
  readonly currentKey: () => VideoKey | null;
  readonly findMainVideo: () => MainVideo;
  /** 播放器确实在放当前地址上的视频。 */
  readonly confirmed: () => boolean;
  /** 扩展断了联系：交给界面收场。 */
  readonly gone: () => boolean;
  readonly onGone: () => void;
  /** 界面语言。 */
  readonly lang: () => OutputLang;
}

/** 回点图标时要做的事：页面上看得出的拒绝就地提示，不发；其余交给后台，结果在侧边栏里看。 */
export function createFramePress({ icons, runtime, currentKey, findMainVideo, confirmed, gone, onGone, lang }: FramePressDeps): () => Promise<void> {
  let busy = false;
  const icon = (): ReturnType<HoverIcons["icon"]> => icons.icon(INJECTED.frameButton);
  const text = (): FrameIconText => frameIconText(lang());
  const refuse = (code: FrameRefusal): void => {
    const refusal = text().refusals[code];
    icon()?.setTitle(refusal.long);
    icon()?.flash(refusal.short);
  };

  return async () => {
    if (gone()) return onGone();
    if (busy) return;
    const video = currentKey();
    const main = findMainVideo();
    if (!video || main.status === "none") return refuse("NO_VIDEO");
    if (main.status === "ad") return refuse("AD_PLAYING");
    if (!confirmed()) return refuse("VIDEO_CHANGED");
    busy = true;
    icon()?.flash(text().sending, 0);
    try {
      const reply = await runtime.send("frame.explainHere", { video });
      if (gone()) return onGone();
      if (!reply.ok) {
        icon()?.setTitle(describe(reply.code, reply.detail, lang()));
        icon()?.flash(reply.code === "FRAME_RATE_LIMITED" ? text().tooMany : text().notSent);
        return;
      }
      icon()?.setTitle(reply.value.opened ? text().title : text().panelHint);
      icon()?.flash(reply.value.opened ? text().inPanel : text().clickIcon);
    } finally {
      busy = false;
    }
  };
}
