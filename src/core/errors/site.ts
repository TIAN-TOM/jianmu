// 站点读取的错误码、失败的影响范围和给用户看的三段话。站点适配层和后台都用这一份，页面也要认得。
import type { DetailTable, ErrorCopy, SameDetails } from "./copy.ts";

export type SiteErrorCode =
  | "NEED_LOGIN"
  | "NO_CAPTIONS"
  | "EMPTY_CAPTION_FILE"
  | "RATE_LIMITED"
  | "UNPLAYABLE"
  | "NOT_FOUND"
  | "SEGMENT_OUT_OF_RANGE"
  | "VIDEO_CHANGED"
  | "TAB_NOT_READY"
  | "MALFORMED"
  | "NETWORK"
  | "TIMEOUT"
  | "PAGE_ACTION_NEEDED"
  | "UNAVAILABLE";

/** 读取失败波及多大：item 只是这一个视频这次读不成，批量处理记这一项、接着下一项；source 是这条读取路线这会儿整体读不了，批量处理停下。由读取实现判定，调用方据此分流时不解析 detail。 */
export type SiteFailureReach = "item" | "source";

// 读视频网站在调模型之前，读不到就不会往下走。
const NOT_READ = "这次没有读到所需内容，也没有发送给模型或使用 API 额度。";
const IMPORT_FILE = "如果有这个视频的字幕文件，可以点击「导入字幕文件」。";

export const SITE_ERROR_TEXT: Readonly<Record<SiteErrorCode, ErrorCopy>> = {
  NEED_LOGIN: { cause: "视频网站要求先登录。", impact: "这次未能读取字幕、官方总结或稍后再看列表。", next: "请登录后重试，或导入自己的字幕文件。" },
  NO_CAPTIONS: { cause: "这个视频没有可用的字幕。", impact: NOT_READ, next: IMPORT_FILE },
  EMPTY_CAPTION_FILE: { cause: "视频网站给的字幕文件是空的。", impact: NOT_READ, next: `稍后再试。${IMPORT_FILE}` },
  RATE_LIMITED: { cause: "视频网站暂时限制了请求频率。", impact: "简幕已暂停读取，不会反复重试。这次没有使用 API 额度。", next: "过几分钟再试。" },
  UNPLAYABLE: { cause: "这个视频现在无法播放。", impact: "简幕没有读取视频内容。" },
  NOT_FOUND: { cause: "找不到这个视频，可能已被删除或不再公开。", impact: "简幕没有读取视频内容。" },
  SEGMENT_OUT_OF_RANGE: { cause: "视频里没有这一 P。", impact: "简幕没有读取视频内容。", next: "刷新视频页，从分 P 列表里重新选。" },
  VIDEO_CHANGED: {
    cause: "页面上的视频已经换了。",
    impact: "为避免把数据存到其他视频，这次读到的内容没有采用。",
    next: "回到原来的视频再试，或者在新视频上重新开始。",
  },
  TAB_NOT_READY: { cause: "视频页还没加载好。", impact: NOT_READ, next: "请等页面加载完再试。若仍无法读取，请刷新视频页。" },
  MALFORMED: { cause: "简幕无法识别视频网站返回的内容。", impact: NOT_READ, next: "请稍后再试。若仍无法读取，可能是网站改版了，请留意简幕更新。" },
  NETWORK: { cause: "无法连接视频网站。", impact: NOT_READ, next: "检查一下网络再试。" },
  TIMEOUT: { cause: "读取视频网站数据超时。", impact: NOT_READ, next: "稍后再试。" },
  PAGE_ACTION_NEEDED: {
    cause: "视频页的文字稿尚未打开。",
    impact: NOT_READ,
    next: "请在 YouTube 视频说明中点击「显示转写文稿」（Show transcript）。等文字出现后，再点击「读取字幕」。",
  },
  UNAVAILABLE: { cause: "暂时读不到这个视频的字幕。", impact: NOT_READ, next: `稍后再试。${IMPORT_FILE}` },
};

/** 同一个码按读取实现给的 detail 换说法：付费内容单独提示。 */
const SITE_DETAILS = {
  PAGE_ACTION_NEEDED: {
    reopen: {
      cause: "连接视频页之前，文字稿就已打开。简幕无法确认它是否属于当前视频。",
      impact: NOT_READ,
      next: "请刷新视频页，重新打开文字稿。等文字出现后，点击「读取字幕」。",
    },
    filtered: { cause: "视频页上的文字稿正在按搜索词筛选，只显示了一部分。", impact: NOT_READ, next: "请清空文字稿上方的搜索框，再点击「读取字幕」。" },
    ad: { cause: "正在播放广告。", impact: "广告期间，简幕暂停读取字幕。", next: "请等广告结束后再点击「读取字幕」。" },
    chapters: { cause: "面板当前显示的是章节。", impact: NOT_READ, next: "请在面板上方切换到文字稿（Transcript）。等文字出现后，点击「读取字幕」。" },
  },
  UNAVAILABLE: {
    stale: { cause: "文字稿还没有切换到当前视频。", impact: "简幕未采用这份文字稿，以免混入其他视频的内容。", next: "请刷新视频页，重新打开文字稿，再点击「读取字幕」。" },
    "no-entry": { cause: "这个视频页上找不到文字稿入口。", impact: NOT_READ, next: `这个视频可能没有文字稿，也可能是页面改版了。${IMPORT_FILE}` },
    "no-page": { cause: "简幕暂时无法连接视频页。", impact: NOT_READ, next: "请回到视频页点击「读取字幕」。若仍无法读取，请刷新页面。" },
    "player-none": { cause: "这个视频页上没有文字稿，播放器里也没读到字幕。", impact: NOT_READ, next: `这个视频可能本来就没有字幕。${IMPORT_FILE}` },
    "player-missed": { cause: "播放器已开启字幕，但简幕没有获取到字幕内容。", impact: NOT_READ, next: "请刷新视频页。等视频开始播放后，点击「读取字幕」。" },
  },
  UNPLAYABLE: {
    paid: { cause: "这是付费内容。", impact: "简幕不读取付费内容，这次也没有向模型发送内容。" },
  },
} satisfies DetailTable<SiteErrorCode>;

/** 按 detail 换说法的码和 detail，英文、繁体那份照它对齐。 */
export type SiteDetails = typeof SITE_DETAILS;

export const SITE_DETAIL_TEXT: DetailTable<SiteErrorCode> = SITE_DETAILS;

const NOT_READ_EN = "Nothing was read or sent to the model, so no API credit was used.";
const IMPORT_FILE_EN = "If you have a subtitle file for this video, select “Import subtitle file”.";

export const SITE_ERROR_TEXT_EN: Readonly<Record<SiteErrorCode, ErrorCopy>> = {
  NEED_LOGIN: { cause: "The video site requires you to sign in.", impact: "Jianmu couldn’t read the subtitles, official summary or Watch Later list this time.", next: "Sign in and try again, or import your own subtitle file." },
  NO_CAPTIONS: { cause: "This video has no subtitles Jianmu can use.", impact: NOT_READ_EN, next: IMPORT_FILE_EN },
  EMPTY_CAPTION_FILE: { cause: "The subtitle file from the video site is empty.", impact: NOT_READ_EN, next: `Try again later. ${IMPORT_FILE_EN}` },
  RATE_LIMITED: { cause: "The video site is temporarily limiting requests.", impact: "Jianmu has paused and won't keep retrying. No API credit was used.", next: "Try again in a few minutes." },
  UNPLAYABLE: { cause: "This video can't be played right now.", impact: "Jianmu didn't read its content." },
  NOT_FOUND: { cause: "This video can't be found. It may have been deleted or made private.", impact: "Jianmu didn't read its content." },
  SEGMENT_OUT_OF_RANGE: { cause: "This video doesn't have that part.", impact: "Jianmu didn't read its content.", next: "Refresh the video page and choose again from the list of parts." },
  VIDEO_CHANGED: {
    cause: "The video on the page has changed.",
    impact: "Jianmu discarded the results to avoid saving them against the wrong video.",
    next: "Go back to the original video and try again, or start again on the new one.",
  },
  TAB_NOT_READY: { cause: "The video page hasn't finished loading.", impact: NOT_READ_EN, next: "Wait for the page to load and try again. If that doesn't work, refresh the video page." },
  MALFORMED: { cause: "Jianmu couldn’t read the video site’s response.", impact: NOT_READ_EN, next: "Try again later. If it keeps happening, the site may have changed, and Jianmu will need an update." },
  NETWORK: { cause: "Jianmu couldn't reach the video site.", impact: NOT_READ_EN, next: "Check your internet connection and try again." },
  TIMEOUT: { cause: "Reading from the video site timed out.", impact: NOT_READ_EN, next: "Try again later." },
  PAGE_ACTION_NEEDED: {
    cause: "The transcript on the video page isn't open yet.",
    impact: NOT_READ_EN,
    next: "In the YouTube video description, select “Show transcript”. Once the text appears, select “Read subtitles” in Jianmu.",
  },
  UNAVAILABLE: { cause: "Jianmu can't read this video's subtitles right now.", impact: NOT_READ_EN, next: `Try again later. ${IMPORT_FILE_EN}` },
};

export const SITE_DETAIL_TEXT_EN: SameDetails<typeof SITE_DETAILS> = {
  PAGE_ACTION_NEEDED: {
    reopen: {
      cause: "The transcript was already open when Jianmu connected. It may belong to a different video.",
      impact: NOT_READ_EN,
      next: "Refresh the video page, open the transcript again, wait for the text to appear, then click “Read subtitles”.",
    },
    filtered: { cause: "The transcript on the video page is filtered by a search term, so only part of it is showing.", impact: NOT_READ_EN, next: "Clear the search box above the transcript, then click “Read subtitles”." },
    ad: { cause: "An ad is playing.", impact: "Jianmu pauses subtitle reading during ads.", next: "Wait for the ad to finish, then click “Read subtitles”." },
    chapters: { cause: "The panel is showing the video’s chapters.", impact: NOT_READ_EN, next: "Switch to the Transcript tab at the top of the panel, wait for the text to appear, then click “Read subtitles”." },
  },
  UNAVAILABLE: {
    stale: { cause: "The transcript hasn’t updated for the current video.", impact: "Jianmu discarded the transcript to avoid using it with the wrong video.", next: "Refresh the video page, open the transcript again, then click “Read subtitles”." },
    "no-entry": { cause: "Jianmu couldn’t find a transcript button on this page.", impact: NOT_READ_EN, next: `This video may not have a transcript, or the page layout may have changed. ${IMPORT_FILE_EN}` },
    "no-page": { cause: "Jianmu can’t reach the video page right now.", impact: NOT_READ_EN, next: "Return to the video page and select “Read subtitles”. If that doesn’t work, refresh the page." },
    "player-none": { cause: "There's no transcript on this video page, and Jianmu couldn't get subtitles from the player either.", impact: NOT_READ_EN, next: `This video may not have subtitles. ${IMPORT_FILE_EN}` },
    "player-missed": { cause: "Subtitles are on in the player, but Jianmu didn't receive the subtitle data.", impact: NOT_READ_EN, next: "Refresh the video page, wait for the video to start playing, then click “Read subtitles”." },
  },
  UNPLAYABLE: {
    paid: { cause: "This is paid content.", impact: "Jianmu doesn't read paid content, so nothing was read or sent to the model." },
  },
};
