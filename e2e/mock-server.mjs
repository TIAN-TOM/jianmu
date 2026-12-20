// 本机 HTTPS 模拟服务：一个端口扮演 B 站页面、接口和字幕文件主机，加两家模型服务，Chrome 把这几个主机解析到这里，按 Host 头分流。
// B 站的路由是纯函数，单元测试拿真实读取实现直接对着它跑。验签用 node:crypto 另写一份：
// 要是拿产品自己的实现验签，签名用的常量写错时两边照样对得上，只能证明自洽。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:https";
import { join } from "node:path";
import { createModelServices, MODEL_HOSTS } from "./mock-ai.mjs";
import { QUIET_MEDIA_PATH, quietWav, watchPageHtml } from "./watch-page.mjs";
import { TUBE_CAPTION_PATH, TUBE_HOST, TUBE_VIDEOS, tubeCaptionJson, tubePageHtml } from "./youtube-page.mjs";
import {
  COVER_SVG,
  FOURTH_VIDEO,
  KEYS,
  LOGIN_COOKIE,
  NO_SUMMARY,
  ROTATED_KEYS,
  VIDEOS,
  accountImages,
  captionFile,
  playerData,
  replyData,
  summaryData,
  untrustedTracks,
  viewData,
  watchLaterData,
} from "./fixtures.mjs";

/**
 * @typedef {{ host: string, path: string, query: URLSearchParams, cookie: string, now?: number }} MockRequest
 * @typedef {{ status: number, headers?: Record<string, string>, body?: string, bytes?: Buffer, unexpected?: true }} MockResponse
 * @typedef {import("./fixtures.mjs").Keys} Keys
 * @typedef {import("./fixtures.mjs").Video} Video
 * @typedef {{ query: URLSearchParams, scenario: string, now: number }} Read
 */

const PAGE_HOST = "www.bilibili.com";
const API_HOST = "api.bilibili.com";
const FILE_HOST_SUFFIX = ".hdslb.com";

const ACCOUNT_PATH = "/x/web-interface/nav";
const MAX_SIGNATURE_AGE_SEC = 600;

const REORDER = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41,
  13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34,
  44, 52,
];

/** 探针用的地址和取值写法：e2e 脚本不写主机名、路径和响应结构。 */
export const PROBE = Object.freeze({
  account: `https://${API_HOST}${ACCOUNT_PATH}`,
  file: `https://aisubtitle${FILE_HOST_SUFFIX}/bfs/subtitle/sample-zh.json`,
  login: `https://${PAGE_HOST}/e2e/login`,
  pageHost: PAGE_HOST,
  cookie: LOGIN_COOKIE,
  loginOf: "(body) => body.data.isLogin",
});

/** 播放页的地址：侧边栏跟着它认视频。 @param {string} bvid */
export const watchPage = (bvid) => `https://${PAGE_HOST}/video/${bvid}`;
/** 视频真的在播的播放页：视频元素放一段静音，自动播放。 */
/** @param {string} bvid */
export const playingWatchPage = (bvid) => `${watchPage(bvid)}?e2e-playing=1`;

/** @param {string} host */
export const apiHost = (host) => host === API_HOST;
/** @param {string} host */
export const fileHost = (host) => host.endsWith(FILE_HOST_SUFFIX);
/** 读视频内容的请求：接口主机上除登录检查以外的，加上字幕文件。 @param {{ host: string, path: string }} request */
export const contentRead = ({ host, path }) => (apiHost(host) && path !== ACCOUNT_PATH) || fileHost(host);
/** 读视频信息的请求：没登录也读。 @param {{ host: string, path: string }} entry */
export const infoRead = ({ host, path }) => apiHost(host) && path === VIEW_PATH;

/** 只把这几个主机映射到本机，其余域名解析失败。 @param {number} port */
export function hostRulesFor(port) {
  const hosts = [PAGE_HOST, API_HOST, `*${FILE_HOST_SUFFIX}`, TUBE_HOST, ...MODEL_HOSTS];
  // 127.0.0.1 留给测试自己起的本机 http 模型服务，不映射也不拦，别的主机一律解析不到。
  return [...hosts.map((host) => `MAP ${host} 127.0.0.1:${port}`), "EXCLUDE 127.0.0.1", "MAP * ~NOTFOUND"].join(", ");
}

/**
 * 慢场景里要拖住的几种读取：登录检查、视频信息、字幕列表、字幕文件。官方总结照常马上回，它有自己更短的时限。
 * @param {{ host: string, path: string }} request
 */
export function slowed({ host, path }) {
  if (apiHost(host)) return path === ACCOUNT_PATH || path === "/x/web-interface/view" || path === "/x/player/wbi/v2";
  return fileHost(host) && path.startsWith("/bfs/subtitle/");
}

/**
 * @param {number} status
 * @param {unknown} payload
 * @param {Record<string, string>} [headers]
 * @returns {MockResponse}
 */
function json(status, payload, headers = {}) {
  return { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers }, body: JSON.stringify(payload) };
}

/**
 * @param {number} status
 * @param {string} contentType
 * @param {string} body
 * @param {Record<string, string>} [headers]
 * @returns {MockResponse}
 */
function text(status, contentType, body, headers = {}) {
  return { status, headers: { "Content-Type": contentType, "Cache-Control": "no-store", ...headers }, body };
}

/** @param {MockResponse} [response] @returns {MockResponse} */
function unexpected(response = { status: 404 }) {
  return { ...response, unexpected: true };
}

/** @param {unknown} data */
const ok = (data) => json(200, { code: 0, message: "0", data });
/** @param {number} code */
const refused = (code) => json(200, { code, message: "sample refusal" });

/** @type {Readonly<Record<string, () => MockResponse>>} */
const REFUSALS = {
  "http-429": () => text(429, "text/plain", "sample refusal", { "Retry-After": "120" }),
  "code-limited": () => refused(-412),
  "human-check": () => json(200, { code: -352, message: "sample check", data: { challenge: "sample" } }),
  "html-200": () => text(200, "text/html", "<html>sample page</html>"),
  "api-403": () => text(403, "text/plain", "sample refusal"),
};

/** @param {string} scenario */
const servingKeys = (scenario) => (scenario === "sign-rejected-once" ? ROTATED_KEYS : KEYS);

/**
 * @param {Readonly<Record<string, string>>} params
 * @param {Keys} keys
 */
function signatureFor(params, keys) {
  const material = keys.imgKey + keys.subKey;
  const secret = REORDER.map((position) => material[position]).join("").slice(0, 32);
  const query = Object.keys(params)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]).replace(/[!'()*]/g, ""))}`)
    .join("&");
  return createHash("md5").update(query + secret).digest("hex");
}

/**
 * @param {URLSearchParams} query
 * @param {Keys} keys
 * @param {number} now
 */
function signedBy(query, keys, now) {
  const { w_rid: signature, ...params } = Object.fromEntries(query);
  const age = Math.abs(now / 1000 - Number(params["wts"]));
  return age < MAX_SIGNATURE_AGE_SEC && signature === signatureFor(params, keys);
}

/**
 * 签名要对、视频要认识，才轮到 read。换过密钥以后用旧密钥签的请求被拒一次。
 * @param {Read} request
 * @param {(video: Video) => MockResponse} read
 * @returns {MockResponse}
 */
function signedRead({ query, scenario, now }, read) {
  const keys = servingKeys(scenario);
  if (keys !== KEYS && signedBy(query, KEYS, now)) return refused(-352);
  if (!signedBy(query, keys, now)) return unexpected(refused(-352));
  const video = VIDEOS[query.get("bvid") ?? ""];
  if (!video || query.get("cid") !== String(video.cid)) return unexpected();
  return read(video);
}

/** 确认是付费或充电专属的内容到视频信息就该停，后面的读取发过来就是意外；确认不了是否付费的照读。 @param {string} scenario */
const isPaid = (scenario) => ["paid", "upower-only"].includes(scenario);

/** @param {Read} request */
function readView({ query, scenario }) {
  const video = VIDEOS[query.get("bvid") ?? ""];
  if (!video || scenario === "not-found") return refused(-404);
  if (scenario === "paid") return ok(viewData(video, { rights: { pay: 1 } }));
  if (scenario === "upower-only") return ok(viewData(video, { is_upower_exclusive: true }));
  // 付费标记缺一个，其余都是假。
  if (scenario === "paid-unknown") return ok(viewData(video, { rights: { pay: 0, ugc_pay: 0 } }));
  return ok(viewData(video));
}

/** @param {Read} request */
function readPlayer(request) {
  if (isPaid(request.scenario)) return unexpected();
  return signedRead(request, (video) => {
    if (request.scenario === "no-captions") return ok(playerData(video, { tracks: [] }));
    if (request.scenario === "untrusted-file-host") return ok(playerData(video, { tracks: untrustedTracks(video) }));
    return ok(playerData(video));
  });
}

/** @param {Read} request */
function readSummary(request) {
  if (isPaid(request.scenario)) return unexpected();
  return signedRead(request, (video) => ok(video.bvid === FOURTH_VIDEO.bvid ? NO_SUMMARY : summaryData()));
}

/** 评论区第一页：视频按 av 号认，只认视频评论、按热度排的那种。 @param {Read} request */
function readReplies({ query, scenario }) {
  if (isPaid(scenario)) return unexpected();
  const video = Object.values(VIDEOS).find((candidate) => String(candidate.aid) === query.get("oid"));
  if (!video || query.get("type") !== "1" || query.get("mode") !== "3" || query.has("next")) return unexpected();
  return ok(replyData(video));
}

/** @param {Read} request */
const readWatchLater = ({ scenario }) => ok(watchLaterData({ paid: scenario === "paid" }));

const VIEW_PATH = "/x/web-interface/view";
const SUMMARY_PATH = "/x/web-interface/view/conclusion/get";
const WATCH_LATER_PATH = "/x/v2/history/toview";
const REPLY_PATH = "/x/v2/reply/main";

/** @type {Readonly<Record<string, (request: Read) => MockResponse>>} */
const CONTENT_ROUTES = {
  [VIEW_PATH]: readView,
  "/x/player/wbi/v2": readPlayer,
  [SUMMARY_PATH]: readSummary,
  [WATCH_LATER_PATH]: readWatchLater,
  [REPLY_PATH]: readReplies,
};

/** 读官方总结的请求。 @param {{ host: string, path: string }} entry */
export const officialRead = ({ host, path }) => apiHost(host) && path === SUMMARY_PATH;
/** 读稍后再看列表的请求。 @param {{ host: string, path: string }} entry */
export const watchLaterRead = ({ host, path }) => apiHost(host) && path === WATCH_LATER_PATH;
/** 读评论区的请求。 @param {{ host: string, path: string }} entry */
export const replyRead = ({ host, path }) => apiHost(host) && path === REPLY_PATH;

/** @param {string} cookie @param {string} scenario */
function isLoggedIn(cookie, scenario) {
  return scenario !== "logged-out" && cookie.split(/;\s*/).includes(LOGIN_COOKIE);
}

/** @param {boolean} loggedIn @param {string} scenario */
function readAccount(loggedIn, scenario) {
  const data = { isLogin: loggedIn, wbi_img: accountImages(servingKeys(scenario)) };
  return json(200, { code: loggedIn ? 0 : -101, message: loggedIn ? "0" : "sample login required", data });
}

/**
 * @param {string} path
 * @param {boolean} loggedIn
 * @param {Read} request
 * @returns {MockResponse}
 */
function apiRoute(path, loggedIn, request) {
  if (path === ACCOUNT_PATH) return readAccount(loggedIn, request.scenario);
  const read = CONTENT_ROUTES[path];
  if (!read) return unexpected();
  // 视频信息没登录也读；别的没带登录状态就发到这里，说明登录门没挡住。
  if (!loggedIn && path !== VIEW_PATH) return unexpected(refused(-101));
  return REFUSALS[request.scenario]?.() ?? read(request);
}

/**
 * @param {string} path
 * @param {string} cookie
 * @param {string} scenario
 * @returns {MockResponse}
 */
function fileRoute(path, cookie, scenario) {
  if (cookie) return unexpected();
  if (/^\/bfs\/subtitle\/[\w-]+\.json$/.test(path)) {
    if (scenario === "file-429") return text(429, "text/plain", "sample refusal");
    return json(200, scenario === "empty-file" ? { body: [] } : captionFile());
  }
  if (/^\/bfs\/archive\/[\w-]+\.jpg$/.test(path)) return text(200, "image/svg+xml", COVER_SVG);
  return unexpected();
}

/** @param {string} path @param {URLSearchParams} query @returns {MockResponse} */
function pageRoute(path, query) {
  if (path === "/e2e/login") {
    const cookie = `${LOGIN_COOKIE}; Domain=.bilibili.com; Path=/; Secure; SameSite=Lax`;
    return text(200, "text/html; charset=utf-8", "<title>login</title>", { "Set-Cookie": cookie });
  }
  if (path === "/favicon.ico") return { status: 204 };
  if (path === QUIET_MEDIA_PATH) {
    // 带上长度，浏览器才把它当成有时长的文件，不当成直播流。
    const bytes = quietWav();
    return { status: 200, headers: { "Content-Type": "audio/wav", "Content-Length": String(bytes.length), "Cache-Control": "no-store" }, bytes };
  }
  const watched = VIDEOS[/^\/video\/(BV\w+)\/?$/.exec(path)?.[1] ?? ""];
  if (watched) return text(200, "text/html; charset=utf-8", watchPageHtml(watched, { playing: query.get("e2e-playing") === "1" }));
  return unexpected();
}

/**
 * YouTube 只有观看页、静音媒体和播放器自己取的字幕：简幕在 YouTube 上不发任何请求，别的路径一律算意外。
 * 只给标为播放器字幕的样例返回英文原文。
 * @param {string} path @param {URLSearchParams} query @returns {MockResponse}
 */
function tubeRoute(path, query) {
  if (path === "/favicon.ico") return { status: 204 };
  if (path === QUIET_MEDIA_PATH) {
    const bytes = quietWav();
    return { status: 200, headers: { "Content-Type": "audio/wav", "Content-Length": String(bytes.length), "Cache-Control": "no-store" }, bytes };
  }
  const id = query.get("v") ?? "";
  if (path === "/watch" && Object.hasOwn(TUBE_VIDEOS, id)) return text(200, "text/html; charset=utf-8", tubePageHtml(id));
  const video = TUBE_VIDEOS[/** @type {keyof typeof TUBE_VIDEOS} */ (id)];
  if (path === TUBE_CAPTION_PATH && video && "playerOnly" in video && query.get("lang") === "en" && !query.has("tlang")) {
    if ("webVtt" in video) return text(200, "text/vtt; charset=utf-8", [
      "WEBVTT", "Kind: captions", "Language: en", "",
      "00:01.250 --> 00:03.500 align:start", video.lines[0], "",
      "01:30.000 --> 01:33.000", video.lines[1], "",
      "06:25.250 --> 06:28.000", video.lines[2], "",
    ].join("\n"));
    return text(200, "application/json; charset=utf-8", tubeCaptionJson(id));
  }
  return unexpected();
}

/**
 * 回答一个请求。没带登录状态读视频信息以外的内容、路径不认识、字幕文件带了 Cookie，这些情况都带 unexpected。
 * @param {MockRequest} request
 * @param {string} [scenario] 场景开关，空串是一切正常
 * @returns {MockResponse}
 */
export function route({ host, path, query, cookie, now = Date.now() }, scenario = "") {
  if (host === PAGE_HOST) return pageRoute(path, query);
  if (host === TUBE_HOST) return tubeRoute(path, query);
  if (apiHost(host)) return apiRoute(path, isLoggedIn(cookie, scenario), { query, scenario, now });
  if (fileHost(host)) return fileRoute(path, cookie, scenario);
  return unexpected();
}

/** 临时自签证书，只活一次运行。 @param {string} dir */
function selfSignedCert(dir) {
  const keyPath = join(dir, "key.pem");
  const certPath = join(dir, "cert.pem");
  const args = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", certPath, "-days", "1", "-subj", "/CN=jianmu-e2e"];
  execFileSync("openssl", args, { stdio: "ignore" });
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

/**
 * 收到的每个请求记一条：at 是收到的时刻，answeredAt 是回完的时刻，aborted 是没等回答客户端就断了。
 * 一次站点请求。video 是请求里带的视频编号，没带时是空串。
 * @typedef {{ host: string, path: string, video: string, cookie: string, unexpected: boolean, at: number, answeredAt?: number, aborted?: true }} Logged
 */

/** @param {{ dir: string }} options 放临时证书的目录 */
export async function startMockServer({ dir }) {
  /** @type {Logged[]} */
  const requests = [];
  // 当前场景，空串是一切正常；测试中途可以换。慢场景拖多久由测试给，不超过读取实现的单次时限。
  let scenario = "";
  let delayMs = 0;
  /** @type {Set<ReturnType<typeof setTimeout>>} */
  const timers = new Set();
  const models = createModelServices({ record: (entry) => void requests.push(entry) });

  /** @param {import("node:http").ServerResponse} res @param {Logged} entry @param {MockResponse} answer */
  function answerWith(res, entry, answer) {
    if (res.destroyed) {
      entry.aborted = true;
      return;
    }
    res.writeHead(answer.status, answer.headers);
    res.end(answer.bytes ?? answer.body);
    entry.answeredAt = Date.now();
  }

  const server = createServer(selfSignedCert(dir), (req, res) => {
    const host = String(req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
    const { pathname: path, searchParams: query } = new URL(req.url ?? "/", "https://mock.invalid");
    if (models.serves(host)) {
      void models.handle(req, res, { host, path });
      return;
    }
    const cookie = req.headers.cookie ?? "";
    const answer = route({ host, path, query, cookie }, scenario);
    /** @type {Logged} */
    const entry = { host, path, video: query.get("bvid") ?? "", cookie, unexpected: answer.unexpected === true, at: Date.now() };
    requests.push(entry);
    if (scenario !== "slow" || !slowed({ host, path })) return answerWith(res, entry, answer);
    const timer = setTimeout(() => {
      timers.delete(timer);
      answerWith(res, entry, answer);
    }, delayMs);
    timers.add(timer);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("模拟服务器没有拿到端口");
  return {
    hostRules: hostRulesFor(address.port),
    requests,
    /** 两家模型服务：挂住、放行、按视频数请求。 */
    models,
    /**
     * 换场景，之后的请求按它回答。slow：登录检查、视频信息、字幕列表、字幕文件各拖 delayMs 才回。
     * @param {string} name
     * @param {{ delayMs?: number }} [options]
     */
    setScenario(name, options = {}) {
      scenario = name;
      delayMs = options.delayMs ?? 0;
    },
    close() {
      for (const timer of timers) clearTimeout(timer);
      models.close();
      server.closeAllConnections();
      server.close();
    },
  };
}

