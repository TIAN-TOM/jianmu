// 模拟 B 站接口用的响应样例，全部自造：视频号、密钥和文字都不来自真实响应。

const KEY_IMAGE_BASE = "https://i0.hdslb.com/bfs/wbi";
const CAPTION_FILE_BASE = "//aisubtitle.hdslb.com/bfs/subtitle";
const COVER_BASE = "https://i0.hdslb.com/bfs/archive";

export const LOGIN_COOKIE = "e2e_session=1";

/** @typedef {{ imgKey: string, subKey: string }} Keys */

/** @type {Keys} */
export const KEYS = { imgKey: "0123456789abcdef0123456789abcdef", subKey: "fedcba98765432100123456789abcdef" };
/** 平台换过的密钥。 @type {Keys} */
export const ROTATED_KEYS = { imgKey: "aaaa0000bbbb1111cccc2222dddd3333", subKey: "eeee4444ffff55556666777788889999" };

/**
 * @typedef {object} Video
 * @property {string} bvid
 * @property {number} aid
 * @property {number} cid
 * @property {number} mid
 * @property {string} title
 * @property {string} owner
 * @property {number} duration
 */

/** @type {Video} */
export const FIRST_VIDEO = { bvid: "BV1Sample001", aid: 1001, cid: 2001, mid: 3001, title: "样例长视频", owner: "样例作者", duration: 1800 };
/** @type {Video} */
export const SECOND_VIDEO = { bvid: "BV1Sample002", aid: 1002, cid: 2002, mid: 3002, title: "第二个样例视频", owner: "另一位样例作者", duration: 900 };

/** 只在稍后再看里出现的两个：别的步骤不读它们，粗筛第一步要真的向平台问。 @type {Video} */
export const THIRD_VIDEO = { bvid: "BV1Sample003", aid: 1003, cid: 2003, mid: 3003, title: "稍后再看的样例视频", owner: "第三位样例作者", duration: 1200 };
/** 没有官方总结的那个。 @type {Video} */
export const FOURTH_VIDEO = { bvid: "BV1Sample004", aid: 1004, cid: 2004, mid: 3004, title: "没有官方总结的样例视频", owner: "第四位样例作者", duration: 600 };

/** 打开就出结论用的三个，别的步骤不碰：两个超过门槛的、一个不到门槛的。 @type {Video} */
export const AUTO_LONG = { bvid: "BV1Sample005", aid: 1005, cid: 2005, mid: 3005, title: "自动生成的样例长视频", owner: "第五位样例作者", duration: 1500 };
/** @type {Video} */
export const AUTO_SHORT = { bvid: "BV1Sample006", aid: 1006, cid: 2006, mid: 3006, title: "自动生成的样例短视频", owner: "第六位样例作者", duration: 720 };
/** @type {Video} */
export const AUTO_BACKGROUND = { bvid: "BV1Sample007", aid: 1007, cid: 2007, mid: 3007, title: "后台打开的样例长视频", owner: "第七位样例作者", duration: 1500 };

/** 打开就出结论两个在跑时排着、等到空位接着生成的那个。 @type {Video} */
export const AUTO_QUEUED = { bvid: "BV1Sample012", aid: 1012, cid: 2012, mid: 3012, title: "排着的样例长视频", owner: "第九位样例作者", duration: 1500 };
/** 打开就出结论排着时关掉标签页的那个。 @type {Video} */
export const AUTO_DROPPED = { bvid: "BV1Sample015", aid: 1015, cid: 2015, mid: 3015, title: "排着就关掉的样例长视频", owner: "第十二位样例作者", duration: 1500 };
/** 打开就出结论被限流时一起开的两个。 @type {Video} */
export const AUTO_LIMITED_A = { bvid: "BV1Sample013", aid: 1013, cid: 2013, mid: 3013, title: "被限流的样例长视频甲", owner: "第十位样例作者", duration: 1500 };
/** @type {Video} */
export const AUTO_LIMITED_B = { bvid: "BV1Sample014", aid: 1014, cid: 2014, mid: 3014, title: "被限流的样例长视频乙", owner: "第十一位样例作者", duration: 1500 };

/** 不到 5 分钟的短视频：打开就进精读。 @type {Video} */
export const BRIEF_VIDEO = { bvid: "BV1Sample008", aid: 1008, cid: 2008, mid: 3008, title: "样例短片", owner: "第八位样例作者", duration: 180 };

/**
 * 打开就出结论的端到端步骤用：只带编号和标题，步骤脚本里不写平台的字段名。
 * @param {Video} video
 */
const sample = (video) => Object.freeze({ id: video.bvid, title: video.title });
/** 在卡片内阅读字幕、问答和记笔记的长视频。 */
export const READER_SAMPLE = sample(FIRST_VIDEO);
export const AUTO_SAMPLES = Object.freeze({
  long: sample(AUTO_LONG),
  short: sample(AUTO_SHORT),
  background: sample(AUTO_BACKGROUND),
  queued: sample(AUTO_QUEUED),
  dropped: sample(AUTO_DROPPED),
  limitedA: sample(AUTO_LIMITED_A),
  limitedB: sample(AUTO_LIMITED_B),
});
/** 页面测试里真的播放、播满 1 分钟自动切到精读的长视频，带频道编号。 */
export const PLAYING_SAMPLE = Object.freeze({ id: SECOND_VIDEO.bvid, channel: String(SECOND_VIDEO.mid) });
/** 页面测试里打开就进精读的短视频。 */
export const BRIEF_SAMPLE = sample(BRIEF_VIDEO);

/** @type {Readonly<Record<string, Video>>} */
export const VIDEOS = {
  [FIRST_VIDEO.bvid]: FIRST_VIDEO,
  [SECOND_VIDEO.bvid]: SECOND_VIDEO,
  [THIRD_VIDEO.bvid]: THIRD_VIDEO,
  [FOURTH_VIDEO.bvid]: FOURTH_VIDEO,
  [AUTO_LONG.bvid]: AUTO_LONG,
  [AUTO_SHORT.bvid]: AUTO_SHORT,
  [AUTO_BACKGROUND.bvid]: AUTO_BACKGROUND,
  [AUTO_QUEUED.bvid]: AUTO_QUEUED,
  [AUTO_DROPPED.bvid]: AUTO_DROPPED,
  [AUTO_LIMITED_A.bvid]: AUTO_LIMITED_A,
  [AUTO_LIMITED_B.bvid]: AUTO_LIMITED_B,
  [BRIEF_VIDEO.bvid]: BRIEF_VIDEO,
};

/** 写结论时模拟服务给 1 星的视频，粗筛分组用；其余给 3 星。 */
export const SKIPPED_VIDEO = THIRD_VIDEO.bvid;

/** @param {Keys} keys */
export function accountImages(keys) {
  return { img_url: `${KEY_IMAGE_BASE}/${keys.imgKey}.png`, sub_url: `${KEY_IMAGE_BASE}/${keys.subKey}.png` };
}

/**
 * @param {Video} video
 * @param {Record<string, unknown>} [overrides]
 */
export function viewData(video, overrides = {}) {
  return {
    bvid: video.bvid,
    aid: video.aid,
    cid: video.cid,
    title: video.title,
    desc: `${video.title}的简介`,
    duration: video.duration,
    owner: { name: video.owner, mid: video.mid },
    rights: { pay: 0, ugc_pay: 0, arc_pay: 0 },
    is_upower_exclusive: false,
    pages: [{ page: 1, cid: video.cid, part: video.title, duration: video.duration }],
    ...overrides,
  };
}

/** @param {Video} video */
function trackList(video) {
  return [
    { lan: "zh-CN", lan_doc: "中文（中国）", subtitle_url: `${CAPTION_FILE_BASE}/sample-zh.json`, ai_status: 0, ai_type: 0, author_mid: video.mid },
    { lan: "ai-en", lan_doc: "English", subtitle_url: `${CAPTION_FILE_BASE}/sample-en.json`, ai_status: 2, ai_type: 0, author_mid: 0 },
  ];
}

/**
 * @param {Video} video
 * @param {{ tracks?: readonly unknown[] }} [options]
 */
export function playerData(video, { tracks = trackList(video) } = {}) {
  return {
    need_login_subtitle: false,
    subtitle: { subtitles: tracks },
    view_points: [
      { content: "样例分段一", from: 0, to: 600 },
      { content: "样例分段二", from: 600, to: 1800 },
    ],
  };
}

/** 字幕地址放在不可信的主机上。 @param {Video} video */
export function untrustedTracks(video) {
  return trackList(video).map((track) => ({ ...track, subtitle_url: "https://files.example.com/bfs/subtitle/sample.json" }));
}

/** 平台说这个视频没有官方总结。 */
export const NO_SUMMARY = { code: 1, stid: "1" };

export function summaryData() {
  return {
    code: 0,
    stid: "1",
    model_result: {
      summary: "这是自造的样例总结。",
      outline: [
        {
          title: "样例小节",
          timestamp: 30,
          part_outline: [{ timestamp: 30, content: "样例要点" }],
        },
      ],
      subtitle: [{ part_subtitle: [{ content: "样例总结里的台词", start_timestamp: 0, end_timestamp: 2 }] }],
    },
  };
}

/**
 * @param {Video} video
 * @param {boolean} paid
 */
function watchLaterItem(video, paid) {
  return {
    bvid: video.bvid,
    cid: video.cid,
    title: video.title,
    pic: `${COVER_BASE}/${video.bvid}.jpg`,
    desc: `${video.title}的简介`,
    duration: video.duration,
    owner: { name: video.owner, mid: video.mid },
    videos: 1,
    count: 1,
    progress: 0,
    add_at: 1800000000,
    state: 0,
    rights: paid ? { pay: 1 } : { pay: 0, ugc_pay: 0, arc_pay: 0 },
  };
}

/** @param {{ paid?: boolean }} [options] 第一项要不要带付费标记 */
export function watchLaterData({ paid = false } = {}) {
  const list = [watchLaterItem(FIRST_VIDEO, paid), watchLaterItem(THIRD_VIDEO, false), watchLaterItem(SECOND_VIDEO, false), watchLaterItem(FOURTH_VIDEO, false)];
  return { count: list.length, list };
}

/** 评论区第一页：一条置顶，几条热评；没有官方总结的那个视频评论区是空的。 @param {Video} video */
export function replyData(video) {
  if (video.bvid === FOURTH_VIDEO.bvid) return { replies: [], top_replies: [] };
  const reply = (/** @type {number} */ id, /** @type {string} */ message, /** @type {number} */ like) => ({ rpid: id, like, content: { message }, member: { uname: "样例昵称" } });
  return {
    top_replies: [reply(video.aid * 10 + 1, "样例置顶：前五分钟是背景介绍。", 12)],
    replies: [reply(video.aid * 10 + 2, "样例热评：后半段的对比讲得很清楚。", 230), reply(video.aid * 10 + 3, "样例热评：12:30 那里的数字好像写错了。", 88)],
  };
}

// 样例视频共用这一份。时间轴要和各个视频的时长都对得上（不超出最短的 10 分钟那个，也覆盖 30 分钟那个的三成以上），
// 否则取字幕服务当它挂错了视频，不写缓存。
export function captionFile() {
  return {
    body: [
      { from: 0, to: 2.5, content: "样例台词一" },
      { from: 597.5, to: 600, content: "样例台词二" },
    ],
  };
}

export const COVER_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

/**
 * 两家模拟的模型服务：设置里的服务商、自造的密钥和型号。
 * @typedef {{ presetId: string, origin: string, key: string, model: string }} ModelService
 */

/** @type {ModelService} */
export const ANTHROPIC = { presetId: "anthropic", origin: "https://api.anthropic.com", key: "e2e-anthropic-sample-key", model: "claude-e2e-sample" };
/** @type {ModelService} */
export const OPENAI = { presetId: "openai", origin: "https://api.openai.com", key: "e2e-openai-sample-key", model: "gpt-e2e-sample" };
