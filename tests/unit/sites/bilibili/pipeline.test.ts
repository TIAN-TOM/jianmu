// 整条读取管线：真实的 B 站读取实现接上真实的取字幕服务，只替换请求。换语言、字幕文件读不成时重新列轨、
// 选轨和去重、官方总结和 UP 主分段跟着字幕进缓存、没登录时只读视频信息、问一次登录；卡片的轻量读取没登录时也一样。
// 卡片列过的字幕轨，随后的完整读取接着用，不再发列表请求；列表空着时卡片说没有字幕。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTranscriptService, type TranscriptService } from "../../../../src/background/services/transcript/index.ts";
import type { CachedTranscript } from "../../../../src/background/services/transcript/write.ts";
import { createCacheStore, type CacheEntry } from "../../../../src/background/stores/cache.ts";
import { createImportStore, type ImportRecord } from "../../../../src/background/stores/imports.ts";
import { createOverviewStore } from "../../../../src/background/stores/overviews.ts";
import { createClearGuard } from "../../../../src/core/clear-guard.ts";
import type { OverviewRecord } from "../../../../src/core/notes/records.ts";
import { OFFICIAL_SUBTITLE_LABEL } from "../../../../src/core/transcript/sources.ts";
import type { VideoRef } from "../../../../src/core/video-ref.ts";
import { NAV_URL, PLAYER_URL, SUMMARY_URL, VIEW_URL } from "../../../../src/sites/bilibili/http.ts";
import { createBilibiliService } from "../../../../src/sites/bilibili/service.ts";
import { playerEnvelope } from "../../../helpers/bilibili-captions.ts";
import { fakeBackoff, fakeSite, siteCtx, type FakeSite, type Route, type SeenRequest } from "../../../helpers/bilibili-fetch.ts";
import { BVID, json, navLoggedIn, navLoggedOut, viewEnvelope } from "../../../helpers/bilibili-fixtures.ts";
import { manualTimers, type ManualTimers } from "../../../helpers/manual-timers.ts";
import { createMemoryDriver } from "../../../helpers/memory-driver.ts";
import { cachedRow, view } from "../../../helpers/transcript-service.ts";

type Row = CacheEntry<CachedTranscript>;

const REF: VideoRef = { platform: "bilibili", videoId: BVID, segment: 1 };
const FILES = "https://i0.hdslb.com/bfs/subtitle/";

const track = (lan: string, file: string, lan_doc = lan, extra: Record<string, unknown> = {}) => ({
  lan,
  lan_doc,
  subtitle_url: `//i0.hdslb.com/bfs/subtitle/${file}`,
  ...extra,
});
const ZH_HANS = track("zh-Hans", "zh.json", "中文（简体）");
const ENGLISH = track("en", "en.json", "English");
const BILINGUAL = [ZH_HANS, ENGLISH];

/** n 行字幕，每行半秒，都落在两分钟的样例视频里。 */
const body = (n: number, text = "样例台词"): Response =>
  json(200, { body: Array.from({ length: n }, (_, index) => ({ from: index / 2, to: index / 2 + 0.5, content: `${text} ${index + 1}` })) });

const fileName = (request: SeenRequest): string => request.endpoint.slice(FILES.length);

interface Script {
  /** 第 n 次列轨（从 1 数）回哪些字幕轨，view_points 另给。 */
  readonly tracks?: (n: number) => readonly unknown[];
  /** UP 主分段：固定一份，或者按第 n 次列轨给。 */
  readonly chapters?: readonly unknown[] | ((n: number) => readonly unknown[]);
  /** 字幕文件按请求回。 */
  readonly file?: (request: SeenRequest) => Response;
  readonly summary?: Route;
  /** 列轨的请求整个换掉：平台拒绝、回的不是该有的格式。 */
  readonly listing?: Route;
  readonly loggedOut?: boolean;
}

interface Rig {
  readonly fake: FakeSite;
  readonly timers: ManualTimers;
  readonly service: TranscriptService;
  readonly rows: () => Promise<Row[]>;
  readonly downloads: () => string[];
}

function rig(script: Script = {}, options: { readonly seed?: readonly Row[]; readonly fallback?: boolean } = {}): Rig {
  let listings = 0;
  const routes: Record<string, Route> = {
    [NAV_URL]: () => json(200, script.loggedOut ? navLoggedOut() : navLoggedIn()),
    [VIEW_URL]: () => json(200, viewEnvelope()),
    [PLAYER_URL]: (request) => {
      if (script.listing) return script.listing(request);
      listings += 1;
      const chapters = typeof script.chapters === "function" ? script.chapters(listings) : script.chapters;
      return json(200, playerEnvelope(script.tracks?.(listings) ?? BILINGUAL, chapters ? { view_points: chapters } : {}));
    },
    [SUMMARY_URL]: script.summary ?? (() => json(200, { code: 0, data: { code: -1, model_result: { summary: "", outline: [] } } })),
  };
  const fake = fakeSite(routes);
  // 字幕文件按文件名分路由：替身按不带查询串的地址找路由，这里统一交给 script.file。
  for (const name of ["zh.json", "en.json", "empty.json", "cn.json"]) fake.routes.set(`${FILES}${name}`, (request) => (script.file ?? (() => body(2)))(request));
  const timers = manualTimers(1_800_000_000_000);
  const guard = createClearGuard();
  const driver = createMemoryDriver<Row>("cache", options.seed ?? []);
  const site = createBilibiliService({ now: timers.now });
  const backoff = fakeBackoff();
  const service = createTranscriptService({
    sites: { service: () => site, ctx: (_platform, { signal }) => siteCtx(fake, backoff, signal) },
    cache: createCacheStore<CachedTranscript>({ driver, guard, now: timers.now }),
    imports: createImportStore({ driver: createMemoryDriver<ImportRecord>("imports"), guard }),
    overviews: createOverviewStore({ driver: createMemoryDriver<OverviewRecord>("overviews"), guard }),
    guard,
    tabTitle: async () => null,
    timers,
    log: { warn() {}, error() {} },
    officialCaptionsFallback: options.fallback ?? false,
  });
  const downloads = () => fake.requests.filter((request) => request.endpoint.startsWith(FILES)).map(fileName);
  return { fake, timers, service, rows: () => driver.getAll(), downloads };
}

const langOf = (rows: readonly Row[]): string | undefined => rows[0]?.transcript?.ref.lang;

for (const expired of [true, false]) {
  test(`合成契约：中文缓存后首次点名英文（列轨的内存记录${expired ? "已过期" : "还在"}）`, async () => {
    const h = rig({ file: (request) => (fileName(request) === "en.json" ? body(157, "English") : body(2, "中文")) });
    assert.equal(view(await h.service.get(REF, { mode: "full" })).transcript.ref.lang, "zh-Hans");
    if (expired) h.timers.advance(5 * 60_000 + 1);
    const before = h.fake.requests.length;
    const listingsBefore = h.fake.calls(PLAYER_URL).length;

    const result = view(await h.service.get(REF, { mode: "full", lang: "en" }));
    assert.equal(result.transcript.ref.lang, "en");
    assert.equal(result.transcript.cues.length, 157);
    assert.deepEqual(h.downloads().slice(1), ["en.json"]);
    assert.equal(h.fake.calls(PLAYER_URL).length, listingsBefore + 1, "换语言重新列轨");
    assert.equal(langOf(await h.rows()), "en");

    const count = h.fake.requests.length;
    assert.ok(count > before);
    assert.equal(view(await h.service.get(REF, { mode: "full", lang: "en" })).fromCache, true);
    assert.equal(h.fake.requests.length, count);
  });
}

test("指定 English 已消失：严格选轨返回缺轨，不下载中文或覆盖中文缓存", async () => {
  const h = rig({ tracks: () => [ZH_HANS] });
  await h.service.get(REF, { mode: "full" });
  const downloaded = h.downloads().length;

  const result = await h.service.get(REF, { mode: "full", lang: "en" });
  assert.equal(!result.ok && result.code, "SUBTITLE_TRACK_MISSING");
  assert.equal(!result.ok && result.tracks?.length, 1);
  assert.equal(h.downloads().length, downloaded);
  assert.equal((await h.rows()).length, 1);
  assert.equal(langOf(await h.rows()), "zh-Hans");
});

test("列轨记下的英文地址过期：重新列轨拿新签名的地址，始终不下载中文", async () => {
  const h = rig(
    {
      tracks: (n) => [ZH_HANS, track("en", `en.json?auth_key=${n}`, "English")],
      file: (request) => (request.query.get("auth_key") === "1" ? json(403, {}) : body(157, "English")),
    },
    { seed: [cachedRow(undefined, {}, REF)] },
  );

  const result = view(await h.service.get(REF, { mode: "full", lang: "en" }));
  assert.equal(result.transcript.cues.length, 157);
  const files = h.fake.requests.filter((request) => request.endpoint.startsWith(FILES));
  assert.deepEqual(
    files.map((request) => [fileName(request), request.query.get("auth_key")]),
    [
      ["en.json", "1"],
      ["en.json", "2"],
    ],
  );
  assert.equal(langOf(await h.rows()), "en");
});

test("首次英文下载失败：刷新列表后第二个签名成功，仅请求英文", async () => {
  const h = rig({
    tracks: (n) => [ZH_HANS, track("en", `en.json?auth_key=${n}`, "English")],
    file: (request) => (request.query.get("auth_key") === "1" ? json(403, {}) : body(157, "English")),
  });
  const result = view(await h.service.get(REF, { mode: "full", lang: "en" }));
  assert.equal(result.transcript.ref.lang, "en");
  assert.deepEqual(h.downloads(), ["en.json", "en.json"]);
  assert.equal(h.fake.calls(PLAYER_URL).length, 2);
});

test("英文持续 403 后用户强制重试：不命中中文缓存，不回退中文，恢复后写英文", async () => {
  let blocked = true;
  const h = rig({ file: (request) => (fileName(request) === "en.json" ? (blocked ? json(403, {}) : body(157, "English")) : body(2, "中文")) });
  await h.service.get(REF, { mode: "full" });
  const downloaded = h.downloads().length;

  const failed = await h.service.get(REF, { mode: "full", lang: "en" });
  assert.equal(!failed.ok && failed.code, "NETWORK");
  assert.equal(!failed.ok && failed.tracks?.length, 2);
  assert.equal(langOf(await h.rows()), "zh-Hans");

  blocked = false;
  const retried = view(await h.service.get(REF, { mode: "full", lang: "en", fresh: true }));
  assert.equal(retried.transcript.ref.lang, "en");
  assert.equal(retried.transcript.cues.length, 157);
  assert.ok(h.downloads().slice(downloaded).every((file) => file === "en.json"));
  assert.equal(langOf(await h.rows()), "en");
});

test("点名英文空占位：同语种 English 有正文时回退，不下载中文", async () => {
  const h = rig({
    tracks: () => [ZH_HANS, track("en-US", "empty.json", "English(US)"), ENGLISH],
    file: (request) => (fileName(request) === "empty.json" ? body(0) : body(157, "English")),
  });
  const result = view(await h.service.get(REF, { mode: "full", lang: "en-US" }));
  assert.equal(result.transcript.ref.lang, "en");
  assert.equal(result.transcript.cues.length, 157);
  assert.deepEqual(h.downloads(), ["empty.json", "en.json"]);
});

test("英文轨正文全空：返回 EMPTY_CAPTION_FILE，不能伪装成 NO_CAPTIONS 或中文成功", async () => {
  const h = rig({ file: () => body(0) });
  const result = await h.service.get(REF, { mode: "full", lang: "en" });
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.code, "EMPTY_CAPTION_FILE");
  assert.deepEqual(await h.rows(), []);
  assert.deepEqual(h.downloads(), ["en.json", "en.json"]);
});

test("同中文文件不同签名只留简体，独立有正文的地区中文仍保留并可回退", async () => {
  const h = rig({
    tracks: () => [
      track("zh", "empty.json?auth_key=alias", "中文"),
      track("zh-Hans", "empty.json?auth_key=specific", "中文（简体）"),
      track("zh-CN", "cn.json", "中文（中国）"),
    ],
    file: (request) => (fileName(request) === "empty.json" ? body(0) : body(90, "合成中文")),
  });
  const result = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.lang, "zh-CN");
  assert.equal(result.transcript.cues.length, 90);
  assert.equal(result.tracks.length, 2);
  assert.equal(result.tracks[0]?.lang, "zh-Hans");
  assert.deepEqual(h.downloads(), ["empty.json", "cn.json"]);
});

const summaryEnvelope = (lines?: readonly unknown[]) =>
  json(200, {
    code: 0,
    data: {
      code: 0,
      stid: "1",
      model_result: {
        summary: "合成总摘要",
        outline: [{ title: "第一段", timestamp: 3, part_outline: [{ timestamp: 5, content: "要点一" }] }],
        subtitle: lines ? [{ part_subtitle: lines }] : [],
      },
    },
  });

const accurateSummary = () => summaryEnvelope([
  { content: "开场", start_timestamp: 1, end_timestamp: 3 },
  { content: "结尾", start_timestamp: 116, end_timestamp: 119 },
]);
const wrongTimeline = () => json(200, { body: [{ from: 700, to: 703, content: "比两分钟的视频长多了" }] });

test("字幕文件有一段内容读不全或时间非法：不能把缺行的内容或虚构的零秒时间点存入缓存", async () => {
  for (const line of [
    { from: -3, to: 5, content: "时间为负" },
    { from: null, to: 5, content: "时间为空" },
    { from: " ", to: 5, content: "时间空白" },
    { from: 12, to: 11, content: "时间倒退" },
    { from: 8, to: 12, content: { text: "格式变化" } },
    { from: 8, to: 12, content: { toString: null } },
  ]) {
    const h = rig({
      tracks: () => [ZH_HANS, track("zh-CN", "cn.json")],
      file: (request) => fileName(request) === "zh.json"
        ? json(200, { body: [{ from: 0, to: 4, content: "开头" }, line] })
        : body(60, "备用文件"),
    });
    const result = view(await h.service.get(REF, { mode: "full" }));
    assert.equal(result.transcript.ref.lang, "zh-CN");
    assert.deepEqual(h.downloads(), ["zh.json", "cn.json"]);
    assert.equal(langOf(await h.rows()), "zh-CN");
  }
});

test("字幕列表字段格式变了：暂时读不懂，不能让卡片认定无字幕", async () => {
  for (const subtitle of [{ subtitles: {} }, "不是列表", { subtitles: [{ ...ZH_HANS, lan: { toString: null } }] }]) {
    const h = rig({ listing: () => json(200, { code: 0, data: { subtitle } }) });
    assert.equal((await h.service.light(REF, 7)).ok, true);
    const reply = await h.service.light(REF, 7);
    assert.equal(reply.ok && reply.value.transcriptError, undefined);
    const read = await h.service.get(REF, { mode: "full" });
    assert.equal(!read.ok && read.code, "MALFORMED");
    assert.deepEqual(h.downloads(), []);
  }
});

test("第一条字幕时间轴对不上：先试一条同语种的独立文件，不换成另一种语言", async () => {
  const h = rig({
    tracks: () => [ZH_HANS, ENGLISH, track("zh-CN", "cn.json")],
    file: (request) => fileName(request) === "zh.json" ? wrongTimeline() : body(220, "备用字幕"),
    summary: accurateSummary,
  }, { fallback: true });
  const result = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.lang, "zh-CN");
  assert.equal(result.transcript.ref.kind, "human");
  assert.equal(result.subtitleMismatch, undefined);
  assert.deepEqual(h.downloads(), ["zh.json", "cn.json"]);
  assert.equal(h.fake.calls(PLAYER_URL).length, 1);
  assert.equal(langOf(await h.rows()), "zh-CN");
});

test("两条中文轨时间轴都不符：用本次已拿到且时间相符的官方字幕，注明来源且不额外请求", async () => {
  const h = rig({
    tracks: () => [ZH_HANS, track("zh-CN", "cn.json"), track("zh-Hant", "empty.json"), ENGLISH],
    file: wrongTimeline,
    summary: accurateSummary,
  }, { fallback: true });
  const result = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.kind, "official-ai");
  assert.equal(result.transcript.label, OFFICIAL_SUBTITLE_LABEL);
  assert.equal(result.transcript.cues.at(-1)?.text, "结尾");
  assert.equal(result.subtitleMismatch, undefined);
  assert.deepEqual(h.downloads(), ["zh.json", "cn.json"], "只多核对一个同语种文件");
  assert.equal(h.fake.calls(SUMMARY_URL).length, 1);
  assert.equal((await h.rows())[0]?.transcript?.ref.kind, "official-ai");
});

test("时间轴冲突且没有可信替代：保留原字幕和警告，不跨语种、不覆盖指定轨、不写缓存", async () => {
  for (const [tracks, lang, summary] of [
    [[ZH_HANS, ENGLISH], "zh-Hans", accurateSummary],
    [[ENGLISH, ZH_HANS], "en", accurateSummary],
    [[ENGLISH], "", accurateSummary],
    [[ZH_HANS, ENGLISH], "", () => summaryEnvelope([{ content: "另一份也有问题", start_timestamp: 900, end_timestamp: 904 }])],
    [[ZH_HANS, ENGLISH], "", () => summaryEnvelope([{ content: "时间全是零", start_timestamp: 0, end_timestamp: 0 }])],
  ] as const) {
    const h = rig({ tracks: () => tracks, file: wrongTimeline, summary }, { fallback: true });
    const result = view(await h.service.get(REF, { mode: "full", lang }));
    assert.equal(result.transcript.ref.kind, "human");
    assert.equal(result.subtitleMismatch, true);
    assert.equal(h.downloads().length, 1);
    assert.deepEqual(await h.rows(), []);
  }
});

test("核对同语种备用轨时被限流：立刻停下，连已有的官方字幕也不用", async () => {
  const h = rig({
    tracks: () => [ZH_HANS, track("zh-CN", "cn.json"), ENGLISH],
    file: (request) => fileName(request) === "zh.json" ? wrongTimeline() : json(429, {}),
    summary: accurateSummary,
  }, { fallback: true });
  const result = await h.service.get(REF, { mode: "full" });
  assert.equal(!result.ok && result.code, "RATE_LIMITED");
  assert.deepEqual(h.downloads(), ["zh.json", "cn.json"]);
  assert.deepEqual(await h.rows(), []);
});

test("不能只看最后一秒：片头、片尾的残片，语言与标注冲突的字幕，或明显更少的正文不能纠错", async () => {
  const original = [
    { from: 0, to: 4, content: "这份字幕前半段还有一段能用的讲解。".repeat(12) },
    { from: 850, to: 855, content: "超出片长" },
  ];
  const pair = (start: number, end: number, content: string) => [
    { from: start, to: start + 1, content },
    { from: end - 1, to: end, content },
  ];
  for (const backup of [
    pair(0, 5, "片头残片".repeat(50)),
    pair(115, 119, "片尾残片".repeat(50)),
    pair(0, 1, "缺时间轴".repeat(50)).map((cue) => ({ ...cue, to: 119 })),
    pair(1, 118, "Wrong language. ".repeat(18)),
    pair(1, 118, "太短"),
    pair(1, 145, "仍然超过时长".repeat(40)),
  ]) {
    const h = rig({
      tracks: () => [ZH_HANS, track("zh-CN", "cn.json")],
      file: (request) => json(200, { body: fileName(request) === "zh.json" ? original : backup }),
      summary: () => summaryEnvelope(backup.map(({ from, to, content }) => ({ start_timestamp: from, end_timestamp: to, content }))),
    }, { fallback: true });
    const result = view(await h.service.get(REF, { mode: "full" }));
    assert.equal(result.transcript.ref.lang, "zh-Hans");
    assert.equal(result.subtitleMismatch, true);
    assert.deepEqual(await h.rows(), []);
  }
});

test("官方总结和字幕一起请求：带签名和 bvid/cid/up_mid，结果跟着字幕缓存存", async () => {
  const h = rig({ summary: () => summaryEnvelope() });
  const result = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.kind, "human");
  assert.equal(result.official?.status, "ok");
  assert.equal(result.official?.summary, "合成总摘要");
  assert.deepEqual(result.official?.outline[0]?.points, [{ timestamp: 5, content: "要点一" }]);

  const [asked, ...more] = h.fake.calls(SUMMARY_URL);
  assert.ok(asked);
  assert.deepEqual(more, []);
  assert.equal(asked.query.get("bvid"), BVID);
  assert.equal(asked.query.get("cid"), "2002");
  assert.equal(asked.query.get("up_mid"), "3003");
  assert.ok(asked.query.get("w_rid"), "带请求签名");
  assert.equal(asked.init.credentials, "include");
  assert.equal((await h.rows())[0]?.official?.summary, "合成总摘要");
  assert.equal(h.fake.calls(NAV_URL).length, 1, "登录检查和两路签名共用一次账号请求");
});

test("播放器没有字幕时，官方总结里的 AI 字幕接上整条管线", async () => {
  const h = rig(
    {
      tracks: () => [],
      summary: () =>
        summaryEnvelope([
          { content: "第二句", start_timestamp: 2.5, end_timestamp: 4 },
          { content: "第一句", start_timestamp: 0, end_timestamp: 2.5 },
        ]),
    },
    { fallback: true },
  );
  const result = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.kind, "official-ai");
  assert.equal(result.transcript.label, OFFICIAL_SUBTITLE_LABEL);
  assert.deepEqual(result.transcript.cues, [
    { text: "第一句", start: 0, duration: 2.5 },
    { text: "第二句", start: 2.5, duration: 1.5 },
  ]);
  assert.equal((await h.rows()).length, 1);
  assert.deepEqual(h.downloads(), []);
});

for (const [name, listing, code] of [
  ["拒绝访问", (): Response => new Response("", { status: 403 }), "NETWORK"],
  ["回的不是该有的格式", (): Response => new Response("<html>样例验证页</html>", { status: 200 }), "MALFORMED"],
] as const) {
  test(`列轨被平台${name}：站点进退避，官方总结带着 AI 字幕也不拿来顶上`, async () => {
    const h = rig({ listing, summary: () => summaryEnvelope([{ content: "第一句", start_timestamp: 0, end_timestamp: 2.5 }]) }, { fallback: true });
    const reply = await h.service.get(REF, { mode: "full" });
    assert.equal(reply.ok, false);
    assert.equal(!reply.ok && reply.code, code);
    assert.deepEqual(await h.rows(), []);
  });
}

test("两次读取共用一次被拒绝的列轨：没点名语言的那次同样不拿附带的字幕顶上", async () => {
  const h = rig(
    { listing: (): Response => new Response("<html>样例验证页</html>", { status: 200 }), summary: () => summaryEnvelope([{ content: "第一句", start_timestamp: 0, end_timestamp: 2.5 }]) },
    { fallback: true },
  );
  const [named, plain] = await Promise.all([h.service.get(REF, { mode: "full", lang: "en" }), h.service.get(REF, { mode: "full" })]);
  assert.equal(named.ok, false);
  assert.equal(plain.ok, false);
  assert.equal(!plain.ok && plain.code, "MALFORMED");
  assert.deepEqual(await h.rows(), []);
});

test("未登录：读了视频信息、只问一次登录就报需要登录，字幕和官方总结都不读，什么都不存", async () => {
  const h = rig({ loggedOut: true });
  const result = await h.service.get(REF, { mode: "full" });
  assert.equal(!result.ok && result.code, "NEED_LOGIN");
  assert.ok(!result.ok && result.info?.title, "带上视频信息，侧边栏能显示是哪个视频");
  assert.ok(!result.ok && (result.info?.durationSec ?? 0) > 0, "带上时长，能按时长定模式");
  assert.equal(!result.ok && result.official?.status, "need-login");
  assert.deepEqual(
    h.fake.requests.map((request) => request.endpoint),
    [VIEW_URL, NAV_URL],
  );
  assert.deepEqual(await h.rows(), []);
});

test("未登录：截帧前核对视频信息照旧要登录，只问一次登录", async () => {
  const h = rig({ loggedOut: true });
  const verified = await h.service.verify(REF);
  assert.equal(!verified.ok && verified.code, "NEED_LOGIN");
  assert.deepEqual(
    h.fake.requests.map((request) => request.endpoint),
    [NAV_URL],
  );
});

/** 卡片所在的标签页：卡片来读时才列字幕轨。 */
const CARD_TAB = 7;

const CHAPTERS = [
  { type: 2, from: 0, to: 60, content: "开场" },
  { type: 2, from: 60, to: 180, content: "正题" },
];

test("UP 主分段随字幕一起取回、进缓存；换语言重新列轨时分段照样带上", async () => {
  const h = rig({ chapters: CHAPTERS });
  const first = view(await h.service.get(REF, { mode: "full" }));
  assert.deepEqual(first.chapters, [
    { title: "开场", start: 0, end: 60 },
    { title: "正题", start: 60, end: 180 },
  ]);
  assert.equal((await h.rows())[0]?.chapters.length, 2);
  assert.equal(h.fake.calls(PLAYER_URL).length, 1, "不为分段多发请求");

  const english = view(await h.service.get(REF, { mode: "full", lang: "en" }));
  assert.equal(english.transcript.ref.lang, "en");
  assert.equal(h.fake.calls(PLAYER_URL).length, 2, "换语言重新列了一次轨");
  assert.equal(english.chapters.length, 2);
});

test("刷新时 UP 主分段跟着新列表走：列表记录还没过期也不拿旧分段写回缓存", async () => {
  const h = rig({ chapters: (n) => [{ type: 2, from: 0, to: 60, content: n === 1 ? "旧的分段" : "新的分段" }] });
  assert.deepEqual(view(await h.service.get(REF, { mode: "full" })).chapters.map((chapter) => chapter.title), ["旧的分段"]);

  const refreshed = view(await h.service.get(REF, { mode: "full", fresh: true }));
  assert.equal(h.fake.calls(PLAYER_URL).length, 2, "刷新重新列了一次轨，分段并在同一次请求上");
  assert.deepEqual(refreshed.chapters.map((chapter) => chapter.title), ["新的分段"]);
  assert.deepEqual((await h.rows())[0]?.chapters.map((chapter) => chapter.title), ["新的分段"]);
});

test("没有字幕时，失败结果里照样带着 UP 主分段", async () => {
  const h = rig({ tracks: () => [], chapters: CHAPTERS });
  const result = await h.service.get(REF, { mode: "full" });
  assert.equal(!result.ok && result.code, "NO_CAPTIONS");
  assert.equal(!result.ok && result.chapters?.length, 2);
});

test("UP 主自己只上传了英文、别人传了中文：不标原语言，按语言优先顺序选中文", async () => {
  const h = rig({ tracks: () => [{ ...ZH_HANS, author_mid: 99 }, { ...ENGLISH, author_mid: 3003 }] });
  const result = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.lang, "zh-Hans");
  assert.deepEqual(h.downloads(), ["zh.json"]);
});

// ============================================================
// 卡片的轻量读取：没登录时只提示，本机缓存照常给卡片用
// ============================================================

test("卡片未登录：读出视频信息摆标题，官方总结标成要登录，只问一次登录", async () => {
  const h = rig({ loggedOut: true });
  const reply = await h.service.light(REF, CARD_TAB);
  assert.ok(reply.ok && "mode" in reply.value, JSON.stringify(reply));
  assert.ok(reply.value.info.title);
  assert.equal(reply.value.official?.status, "need-login");
  assert.equal(reply.value.hasTranscript, false);
  assert.equal(reply.value.transcriptError, "NEED_LOGIN", "告诉卡片字幕要登录");
  assert.deepEqual(
    h.fake.requests.map((request) => request.endpoint),
    [VIEW_URL, NAV_URL],
  );
  assert.deepEqual(await h.rows(), []);
});

test("卡片没登录读过、随后登录：再读马上重问官方总结、列一次字幕轨，不等重问间隔，视频信息用记着的", async () => {
  const script = { loggedOut: true };
  const h = rig(script);
  await h.service.light(REF, CARD_TAB);
  script.loggedOut = false;
  const reply = await h.service.light(REF, CARD_TAB);
  assert.ok(reply.ok && "mode" in reply.value, JSON.stringify(reply));
  assert.notEqual(reply.value.official?.status, "need-login", "登录以后重问了官方总结");
  assert.equal(reply.value.transcriptError, undefined);
  assert.deepEqual(
    h.fake.requests.map((request) => request.endpoint),
    [VIEW_URL, NAV_URL, NAV_URL, SUMMARY_URL, PLAYER_URL],
  );
});

test("卡片未登录、本机已有缓存：照常摆缓存里的官方总结，一个请求都不发", async () => {
  const official = { status: "ok", summary: "缓存里的官方总结", outline: [], hasCaptions: false, fetchedAt: 1_800_000_000_000 } as const;
  const h = rig({ loggedOut: true }, { seed: [cachedRow(undefined, { official }, REF)] });
  const reply = await h.service.light(REF, CARD_TAB);
  assert.ok(reply.ok);
  assert.equal(reply.value.hasTranscript, true);
  assert.equal(reply.value.official?.summary, "缓存里的官方总结");
  assert.deepEqual(h.fake.requests, []);
});

// ============================================================
// 卡片列字幕轨：只看有没有，列到的完整读取接着用
// ============================================================

test("卡片列过字幕轨：随后点生成的完整读取不再发列表请求，直接读字幕文件", async () => {
  const h = rig();
  const card = await h.service.light(REF, CARD_TAB);
  assert.ok(card.ok && "mode" in card.value, JSON.stringify(card));
  assert.equal(card.value.transcriptError, undefined);
  assert.equal(h.fake.calls(PLAYER_URL).length, 1);
  assert.deepEqual(h.downloads(), [], "卡片不读字幕文件");

  const full = view(await h.service.get(REF, { mode: "full" }));
  assert.equal(full.transcript.ref.lang, "zh-Hans");
  assert.equal(h.fake.calls(PLAYER_URL).length, 1, "完整读取用卡片列到的");
  assert.deepEqual(h.downloads(), ["zh.json"]);
});

test("卡片和完整读取同时发：列表请求只发一次", async () => {
  const h = rig();
  const [card, full] = await Promise.all([h.service.light(REF, CARD_TAB), h.service.get(REF, { mode: "full" })]);
  assert.ok(card.ok);
  assert.equal(view(full).transcript.ref.lang, "zh-Hans");
  assert.equal(h.fake.calls(PLAYER_URL).length, 1);
});

test("卡片列表空着、兜底关着：告诉卡片没有字幕，不读字幕文件；随后点生成照样报没有字幕", async () => {
  const h = rig({ tracks: () => [] });
  const card = await h.service.light(REF, CARD_TAB);
  assert.ok(card.ok && "mode" in card.value, JSON.stringify(card));
  assert.equal(card.value.transcriptError, "NO_CAPTIONS");
  assert.deepEqual(h.downloads(), []);
  assert.deepEqual(await h.rows(), []);
  const full = await h.service.get(REF, { mode: "full" });
  assert.equal(!full.ok && full.code, "NO_CAPTIONS");
});

test("卡片列表空着、兜底开着、官方总结附带 AI 字幕：不说没有字幕，生成用附带的字幕", async () => {
  const h = rig({ tracks: () => [], summary: () => summaryEnvelope([{ content: "第一句", start_timestamp: 0, end_timestamp: 2.5 }]) }, { fallback: true });
  const card = await h.service.light(REF, CARD_TAB);
  assert.ok(card.ok && "mode" in card.value, JSON.stringify(card));
  assert.equal(card.value.transcriptError, undefined);
  assert.equal(view(await h.service.get(REF, { mode: "full" })).transcript.ref.kind, "official-ai");
});

for (const [name, listing] of [
  ["拒绝访问", (): Response => new Response("", { status: 403 })],
  ["回的不是该有的格式", (): Response => new Response("<html>样例验证页</html>", { status: 200 })],
] as const) {
  test(`卡片列轨被平台${name}：不说没有字幕，照常摆官方总结`, async () => {
    const h = rig({ listing });
    const card = await h.service.light(REF, CARD_TAB);
    assert.ok(card.ok && "mode" in card.value, JSON.stringify(card));
    assert.equal(card.value.transcriptError, undefined);
    assert.equal(card.value.hasTranscript, false);
  });
}
