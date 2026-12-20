// 同一字幕轨的文字稿和播放器来源不能靠轨名倒推。分段只能跟随真正读到的当前分 P。
import assert from "node:assert/strict";
import { test } from "node:test";
import { videoKey, type VideoRef } from "../../../../../src/core/video-ref.ts";
import type { SiteService } from "../../../../../src/sites/types.ts";
import { youtubeRules } from "../../../../../src/sites/youtube/url.ts";
import { failed, sampleInfo } from "../../../../helpers/fake-site-service.ts";
import { cachedRow, EN, harness, KEY, OTHER_REF, REF, sampleCues, view, type Row } from "../../../../helpers/transcript-service.ts";

const TUBE: VideoRef = { platform: "youtube", videoId: "CardSource1" };
const CHAPTERS = [{ title: "开场", start: 0, end: 12 }, { title: "演示", start: 12, end: 65 }];

function youtube(readVia: "panel" | "player", mismatch = false) {
  const calls: string[] = [];
  const other: SiteService = {
    rules: youtubeRules,
    async readVideoInfo(ref) {
      calls.push("info");
      return { ok: true, value: sampleInfo(ref) };
    },
    async listCaptionTracks() {
      calls.push("list");
      return { ok: true, value: [EN] };
    },
    async readCaptions() {
      calls.push("read");
      return { ok: true, value: mismatch ? [{ start: 400, duration: 2, text: "Late" }] : sampleCues(EN.lang), readVia };
    },
  };
  return { other, calls };
}

test("同一轨名也按实际读取路径标明来源，共用读取不重复请求，重新从本机读时不猜途径", async () => {
  for (const path of ["player", "panel"] as const) {
    const { other, calls } = youtube(path);
    const h = harness({ other });
    const replies = await Promise.all([1, 2].map(() => h.service.get(TUBE, { mode: "full", tabId: 7 })));
    for (const reply of replies) {
      assert.equal(view(reply).transcript.ref.kind, "human");
      assert.equal(view(reply).readVia, path);
    }
    assert.deepEqual(calls, ["info", "list", "read"]);
    assert.doesNotMatch(JSON.stringify(await h.rows()), /readVia|panel|player/);
    for (const mode of ["local", "cache-only", "full"] as const) {
      const reply = view(await h.service.get(TUBE, { mode }));
      assert.equal(reply.fromCache, true);
      assert.equal(reply.readVia, undefined);
    }
    assert.deepEqual(calls, ["info", "list", "read"]);
  }
});

test("缓存旧记录和时间轴有问题的文字不冒充本次有效途径", async () => {
  const { other, calls } = youtube("panel", true);
  const dirty = { ...cachedRow(EN, {}, TUBE), readVia: "player" } as Row;
  const seeded = harness({ other, seed: [dirty] });
  assert.equal(view(await seeded.service.get(TUBE, { mode: "local" })).readVia, undefined);
  assert.deepEqual(calls.slice(), []);
  const h = harness({ other });
  for (const mode of ["full", "local"] as const) {
    const mismatch = view(await h.service.get(TUBE, { mode }));
    assert.equal(mismatch.subtitleMismatch, true);
    assert.equal(mismatch.readVia, undefined);
  }
  assert.deepEqual(await h.rows(), []);
});

test("没有字幕、官方总结也没读到，仍把本次已核对的视频键和 UP 主分段交给卡片", async () => {
  const h = harness({ site: {
    tracks: () => ({ ok: true, value: [] }),
    chapters: () => ({ ok: true, value: CHAPTERS }),
    officialSummary: () => failed("NETWORK"),
  } });
  const part = { ...REF, segment: 2 };
  const reply = await h.service.get(part, { mode: "full", tabId: 4 });
  assert.ok(!reply.ok);
  assert.equal(reply.code, "NO_CAPTIONS");
  assert.equal(reply.chapterVideo, videoKey(part));
  assert.equal(reply.official?.status, "failed");
  assert.deepEqual(reply.chapters, CHAPTERS);
  assert.equal(h.site.count("readCreatorChapters"), 1);
  assert.equal(h.site.count("readOfficialSummary"), 1);
  assert.equal(h.site.count("listCaptionTracks"), 1);
  assert.equal(h.site.count("readCaptions"), 0);
  assert.deepEqual(await h.rows(), []);
});

test("失效的旧记录、明确拒绝、未登录、错片和空分段，都不附上分段归属", async () => {
  for (const reason of ["old", "rejected", "sign-in", "wrong", "empty"] as const) {
    const h = harness({
      ...(reason === "old" ? { seed: [cachedRow(EN, { chapters: CHAPTERS })] } : {}),
      site: {
        videoInfo: () => reason === "old" ? failed("NETWORK") : { ok: true, value: sampleInfo(reason === "wrong" ? OTHER_REF : REF) },
        tracks: () => reason === "rejected" ? failed("NETWORK", { rejected: true }) :
          reason === "sign-in" ? failed("NEED_LOGIN") : { ok: true, value: [] },
        chapters: () => ({ ok: true, value: reason === "empty" ? [] : CHAPTERS }),
      },
    });
    const reply = await h.service.get(REF, { mode: "full", fresh: true });
    assert.ok(!reply.ok, reason);
    assert.equal(reply.chapterVideo, undefined, reason);
    if (reason === "wrong" || reason === "old") assert.equal(h.site.count("readCreatorChapters"), 0);
    if (reason === "old") assert.equal((await h.rows())[0]?.videoKey, KEY);
  }
});

test("平台字幕、官方总结附带、用户导入三条路径不混用。重读旧记录或保留旧字幕时不标为本次读取", async () => {
  const source = harness();
  const read = view(await source.service.get(REF, { mode: "full" }));
  assert.equal(read.readVia, "track");
  assert.equal(read.fromCache, false);
  assert.doesNotMatch(JSON.stringify(await source.rows()), /readVia/);
  const calls = source.site.calls.length;
  assert.equal(view(await source.service.get(REF, { mode: "local" })).readVia, undefined);
  assert.equal(source.site.calls.length, calls);
  source.site.script.captions = () => ({ ok: true, value: [{ start: 900, duration: 1, text: "明显错位" }] });
  const kept = view(await source.service.get(REF, { mode: "full", fresh: true }));
  assert.equal(kept.refreshMismatched, true);
  assert.equal(kept.readVia, undefined);

  const official = harness({ officialCaptionsFallback: true, site: {
    tracks: () => ({ ok: true, value: [] }),
    officialSummary: () => ({ ok: true, value: { status: "ok", summary: "片段说明", outline: [], cues: sampleCues("zh") } }),
  } });
  const result = view(await official.service.get(REF, { mode: "full" }));
  assert.equal(result.transcript.ref.kind, "official-ai");
  assert.equal(result.readVia, undefined);
  assert.equal(official.site.count("readOfficialSummary"), 1);
  const file = harness();
  assert.ok((await file.service.importFile(REF, { name: "自行整理.srt", text: "1\n00:00:01,000 --> 00:00:02,000\n开场\n" })).ok);
  const imported = view(await file.service.get(REF, { mode: "local" }));
  assert.equal(imported.transcript.ref.kind, "imported");
  assert.equal(imported.readVia, undefined);
  assert.equal(file.site.calls.length, 0);
});

test("本次视频时长未知，不用分段推测可跳转的位置", async () => {
  const h = harness({ site: {
    videoInfo: (ref) => ({ ok: true, value: sampleInfo(ref, { durationSec: 0 }) }),
    tracks: () => ({ ok: true, value: [] }),
    chapters: () => ({ ok: true, value: CHAPTERS }),
  } });
  const reply = await h.service.get(REF, { mode: "full" });
  assert.ok(!reply.ok);
  assert.equal(reply.chapterVideo, undefined);
});

test("点名语言后文件失效，沿用既有重新列轨行为，只有最后成功的文件能标为本次读取", async () => {
  let count = 0;
  const h = harness({ site: {
    tracks: () => ({ ok: true, value: [EN] }),
    captions: () => ({ ok: true, value: ++count === 1 ? [] : sampleCues(EN.lang) }),
  } });
  const selected = view(await h.service.get(REF, { mode: "full", lang: EN.lang }));
  assert.equal(selected.readVia, "track");
  assert.equal(h.site.count("listCaptionTracks"), 2);
  assert.equal(h.site.count("readCaptions"), 2);
  assert.doesNotMatch(JSON.stringify(await h.rows()), /readVia/);
});
