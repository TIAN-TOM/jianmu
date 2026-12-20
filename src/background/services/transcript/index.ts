// 取字幕服务：缓存优先，然后是内存里记着的对不上的字幕、用户导入的字幕文件，都没有再向平台读，官方总结跟着一起问。
// 侧边栏和卡片常为同一个视频同时取字幕，同一视频同一语言的在途读取合并成一次；卡片只用轻量读取（light.ts）。
// 结果按发起时的视频写回缓存，读取途中侧边栏换了视频也不写到别的视频上。缓存仓储里已有清除闸门，这里不再包一层。
import type { ClearEpoch, ClearGuard, ClearScope } from "../../../core/clear-guard.ts";
import { fail, ok, type ErrorCode, type Result } from "../../../core/errors.ts";
import { transcriptFingerprint } from "../../../core/transcript/fingerprint.ts";
import { videoKeyOrNull, type VideoKey, type VideoRef } from "../../../core/video-ref.ts";
import type { EmptyRequest } from "../../../shared/messages/core.ts";
import type { ImportReceipt, ImportVersion } from "../../../shared/messages/imports.ts";
import type { GuidesReply, TranscriptFailure, VideoInfoView, TranscriptReadMode, TranscriptReply, TranscriptView } from "../../../shared/messages/transcript.ts";
import type { SiteCtx, VideoInfo } from "../../../sites/types.ts";
import { errorLabel, type Log } from "../../log.ts";
import type { ImportRecord, ImportStore } from "../../stores/imports.ts";
import type { OverviewStore } from "../../stores/overviews.ts";
import type { Timers } from "../../tasks.ts";
import { assembleImported, createImports } from "./imports.ts";
import { createLight, type JoinableRead, type ReadingGuides } from "./light.ts";
import { createMismatchMemory, timelineMismatch } from "./memory.ts";
import { createOfficials, PLATFORM_RETRY_MS, type OfficialRead } from "./official.ts";
import { readFromSite, sameVideo, type ReadGuides, type SiteAccess } from "./read.ts";
import {
  chaptersView,
  createTranscriptWriter,
  hasTranscript,
  infoView,
  officialView,
  tracksView,
  viewOf,
  type CachedTranscript,
  type StoredOfficial,
  type TranscriptCache,
  type TranscriptRecord,
  type TranscriptWriter,
} from "./write.ts";

export type { SiteAccess } from "./read.ts";

export interface TranscriptDeps {
  readonly sites: SiteAccess;
  readonly cache: TranscriptCache;
  readonly imports: ImportStore;
  /** 轻量读取带回本机已有的概览和结论。 */
  readonly overviews: Pick<OverviewStore, "find">;
  readonly guard: ClearGuard;
  /** 视频信息没读到时拿标签页的标题显示。 */
  readonly tabTitle: (tabId: number, video: VideoKey) => Promise<string | null>;
  readonly timers: Pick<Timers, "now" | "setTimeout" | "clearTimeout">;
  readonly log: Log;
  /** 经页面读取的站要核对页面上还是不是这个视频，留给那时接上；直接向平台读的站靠视频信息核对和这次读取的绑定。 */
  readonly stillCurrent?: (ref: VideoRef) => Promise<boolean>;
  /** 播放器字幕取不到时，拿官方总结附带的 AI 字幕兜底。生产里由装配函数按官方总结模块的开关给。 */
  readonly officialCaptionsFallback: boolean;
  /** 移除导入的字幕文件以后，读到的字幕第一次写进缓存时调：卡片据此重读，和概览依据的那份比。 */
  readonly replaced?: (video: VideoKey) => void;
}

export interface TranscriptGetOptions {
  readonly mode: Exclude<TranscriptReadMode, "light">;
  readonly expectedMediaVersion?: string | undefined; // 速览只读缓存时要与列表里的媒体版本相符。
  readonly lang?: string | undefined;
  readonly fresh?: boolean | undefined;
  readonly tabId?: number | undefined;
}

/** 给概览、问答、笔记、翻译用的字幕快照。 */
export interface TranscriptSnapshot {
  readonly view: TranscriptView;
  /** 读之前记下的这个视频的字幕代数：写回前和 generation() 比，变了说明这期间换过字幕文件。 */
  readonly generation: number;
}

export interface TranscriptService {
  get(ref: VideoRef, options: TranscriptGetOptions): Promise<TranscriptReply>;
  /**
   * 生成和问答取字幕：和没点名语言的完整读取同一条读取顺序（缓存、内存里对不上的、导入的、平台），
   * 同一视频在途的读取合并，卡片轻量读取记着的官方总结接着用。
   */
  ensure(ref: VideoRef): Promise<Result<TranscriptSnapshot>>;
  /** 卡片的轻量读取：视频信息、官方总结和本机已有的概览，不读字幕正文。tabId 是卡片所在的标签页。 */
  light(ref: VideoRef, tabId?: number): Promise<GuidesReply>;
  /** 后台自己读到过的视频时长：只看缓存、内存和轻量读取记着的，不发请求；不知道时是 null。 */
  knownDuration(ref: VideoRef): Promise<number | null>;
  /** 原视频还在不在：只有平台明确说找不到才算不在，别的失败都放行。 */
  checkAvailable(ref: VideoRef): Promise<boolean>;
  /** 向平台重新读一次视频信息：确认已登录、不是付费内容、视频还在。不看缓存、不写缓存，读不成就原样回失败。 */
  verify(ref: VideoRef, signal?: AbortSignal): Promise<Result<VideoInfoView>>;
  /** 导入字幕文件：解析、存下，作废缓存里原来的字幕。不向平台发请求。 */
  importFile(ref: VideoRef, file: { readonly name: string; readonly text: string }, expect?: ImportVersion | null): Promise<Result<ImportReceipt>>;
  /** 移除导入的字幕文件，作废缓存里用它组装的那份。 */
  removeImport(ref: VideoRef, expect?: ImportVersion): Promise<Result<EmptyRequest>>;
  /** 这个视频的字幕代数：导入、移除字幕文件时加一。拿字幕快照做事的调用方写回前核对它。 */
  generation(ref: VideoRef): number;
  /** 缓存记录的读—改—写，和读取的写回排在同一条队列里。 */
  readonly writer: TranscriptWriter;
  /** 清除本机数据时调：忘掉内存里记着的字幕和轻量读取记着的；在途读取不再给之后的调用合并，回来时也不写缓存和内存。 */
  forget(scope: ClearScope): void;
}

// 这几种情况读不到视频信息，用标签页标题顶上。
const TITLE_FALLBACK: ReadonlySet<ErrorCode> = new Set<ErrorCode>(["NEED_LOGIN", "RATE_LIMITED", "UNPLAYABLE", "NETWORK", "TIMEOUT"]);

/** 缓存里已有平台或导入的字幕：官方总结附带的字幕不顶替它。只认真进了缓存的，内存里记着的对不上的那份不算。 */
const keepsCaptions = (current: CachedTranscript | null): current is TranscriptRecord => hasTranscript(current) && current.transcript.ref.kind !== "official-ai";

/** 每个调用方拿自己的一层外壳，谁往结果上补字段都不影响一起等的另一方。 */
const shell = (reply: TranscriptReply): TranscriptReply => (reply.ok ? { ok: true, value: { ...reply.value } } : { ...reply });

/** 一次读取开头记下的：清除代数、内存记录的代数、这个视频的字幕代数。回来时任何一个变了，结果只交给调用方。 */
interface ReadStart {
  readonly since: ClearEpoch | undefined;
  readonly memory: number;
  readonly generation: number;
}

interface SettleOptions {
  readonly readVia?: TranscriptView["readVia"];
  /** 对得上的写进缓存。视频信息是拿标题顶上的就不写。 */
  readonly persist: boolean;
  /** 只交给这次的调用方，缓存和内存都不碰。 */
  readonly callerOnly?: boolean;
  readonly keep?: ((current: CachedTranscript | null) => current is TranscriptRecord) | undefined;
  /** 这次读取还在等的官方总结：记进内存以后回来的，补填进去。 */
  readonly late?: Promise<OfficialRead> | undefined;
}

/** 一次在途的完整读取：读到视频信息以后登记下来，卡片等不及时接着用。 */
interface InFlight {
  readonly video: VideoKey;
  readonly reply: Promise<TranscriptReply>;
  readonly reading: { current?: ReadingGuides };
}

export function createTranscriptService(deps: TranscriptDeps): TranscriptService {
  const { cache, guard, timers, log } = deps;
  /** 在途读取，键是「视频、语言、要不要重新列轨」。 */
  const inFlight = new Map<string, InFlight>();
  const memory = createMismatchMemory(guard);
  const generations = new Map<VideoKey, number>();
  const generationOf = (video: VideoKey): number => generations.get(video) ?? 0;
  /** 移除了导入的字幕文件、还没有新字幕写进缓存的视频。 */
  const awaitingReplacement = new Set<VideoKey>();

  // 缓存改了以后才发起的读取，不能再并进改之前的在途读取：那份结果是改之前的快照。已经在等的照旧拿各自的结果。
  function forgetVideo(video: VideoKey): void {
    for (const [key, entry] of inFlight) if (entry.video === video) inFlight.delete(key);
    light.drop(video);
  }

  const writer = createTranscriptWriter({ cache, changed: forgetVideo, log });
  const officials = createOfficials({
    writer,
    guard,
    timers,
    log,
    captionsFallback: deps.officialCaptionsFallback,
    patchMemory: (video, mutate) => memory.patch(video, mutate),
  });
  const imports = createImports({
    store: deps.imports,
    cache,
    writer,
    guard,
    now: timers.now,
    log,
    changed(video) {
      generations.set(video, generationOf(video) + 1);
      memory.drop(video);
      forgetVideo(video);
    },
  });

  // 卡片并进的只认没点名语言的完整读取：点名语言的可能因为没有那条轨而失败，卡片不该跟着报错。
  function joinable(video: VideoKey): JoinableRead | undefined {
    const entry = inFlight.get(JSON.stringify([video, "", false])) ?? inFlight.get(JSON.stringify([video, "", true]));
    return entry ? { reply: entry.reply, reading: () => entry.reading.current } : undefined;
  }

  const light = createLight({
    sites: deps.sites,
    cache,
    overviews: deps.overviews,
    officials,
    guard,
    timers,
    log,
    captionsFallback: deps.officialCaptionsFallback,
    joinable,
    fromCache: (ref, video, cached) => fromCache(ref, video, cached),
    local: (ref) => service.get(ref, { mode: "local" }),
    importedFingerprint: async (video) => {
      const imported = await imports.load(video);
      return imported ? transcriptFingerprint(imported.cues) : null;
    },
  });

  const invalidated = (video: VideoKey, start: ReadStart): boolean =>
    guard.clearedSince(start.since, "cache") || memory.epoch() !== start.memory || generationOf(video) !== start.generation;

  async function titleOf(tabId: number | undefined, video: VideoKey, start: ReadStart): Promise<string | null> {
    if (tabId === undefined || invalidated(video, start)) return null;
    const title = await deps.tabTitle(tabId, video);
    return invalidated(video, start) ? null : title;
  }

  // 读到一份字幕以后：对得上的写缓存；对不上的只记在内存里，缓存里已有对得上的就以缓存为准。
  // keep：轮到写的那一刻缓存里已有的就留着它，交回它（官方总结附带字幕的兜底不顶替平台字幕）。
  async function settle(video: VideoKey, record: TranscriptRecord, lang: string, start: ReadStart, options: SettleOptions): Promise<TranscriptReply> {
    const { persist, keep, late } = options;
    const stale = (): boolean => invalidated(video, start);
    const mismatch = timelineMismatch(record);
    const marks = mismatch ? ({ subtitleMismatch: true } as const) : { readVia: options.readVia };
    // 读取途中清除过本机数据或换过字幕文件，或者这份只给调用方：结果照样交回去，不写缓存，也不记进内存。
    if (options.callerOnly || stale()) return ok(viewOf(video, record, false, marks));
    async function save(candidate: TranscriptRecord, protect = keep): Promise<TranscriptReply> {
      // 写不进去（存储出错）也照样把这次读到的交给调用方。
      const saved = persist ? await writer.save(video, candidate, start.since, stale, protect) : null;
      if (saved?.wrote && awaitingReplacement.delete(video)) deps.replaced?.(video);
      if (saved?.kept) return ok(viewOf(video, saved.kept, true));
      if (!stale()) memory.drop(video);
      return ok(viewOf(video, candidate, false, candidate === record ? marks : {}));
    }
    if (!mismatch) return save(record);
    // 刷新、换语言时缓存里可能已有对得上的字幕：以它为准，免得页面和后台各用一份。导入的是用户自己选的，照样用它。
    const stored = record.transcript.ref.kind === "imported" ? null : await cache.load(video);
    if (hasTranscript(stored)) {
      if (stored.info.mediaVersion === record.info.mediaVersion && hasTranscript(stored, lang)) return ok(viewOf(video, stored, true, { refreshMismatched: true }));
      return { ...fail("SUBTITLE_MISMATCH"), info: infoView(record.info), tracks: tracksView(record.tracks), chapters: chaptersView(record.chapters) };
    }
    const fallback = await officials.forMismatch(video, record, lang, late);
    if (fallback) return save(fallback, keepsCaptions);
    if (!stale()) {
      memory.remember(video, record, start.since);
      // 官方总结可能在上面核对缓存的工夫回来了：那时内存里还没有这份，回填落了空，这里补上。
      if (late && record.official?.status === "pending") void late.then(({ record: official }) => patchPending(video, record, official, start.since));
    }
    return ok(viewOf(video, record, false, marks));
  }

  function patchPending(video: VideoKey, record: TranscriptRecord, official: StoredOfficial, since: ClearEpoch | undefined): void {
    if (guard.clearedSince(since, "cache")) return;
    const waiting = (current: TranscriptRecord): boolean => current.official?.status === "pending" && current.info.mediaVersion === record.info.mediaVersion;
    memory.patch(video, (current) => (waiting(current) ? { ...current, official } : null));
  }

  async function fromImport(ref: VideoRef, video: VideoKey, imported: ImportRecord, cached: CachedTranscript | null, start: ReadStart, tabId: number | undefined): Promise<TranscriptReply> {
    const title = !cached?.info && !imported.info ? await titleOf(tabId, video, start) : null;
    const { record, known } = await assembleImported(ref, video, imported, cached, title);
    // 视频信息是拿标题顶上的就不进缓存：别的读取会把它当成读到的视频信息。导入的文件一直在，下次再组装。
    return settle(video, record, "", start, { persist: known });
  }

  // 播放器字幕取不到：能兜底就用官方总结附带的字幕，不然带上已经知道的报原来的错。
  async function afterFailure(
    video: VideoKey,
    read: { readonly failure: TranscriptFailure; readonly guides: ReadGuides; readonly official?: Promise<OfficialRead> | undefined },
    cached: CachedTranscript | null,
    lang: string,
    start: ReadStart,
    tabId: number | undefined,
  ): Promise<TranscriptReply> {
    const official = read.official ? await read.official : undefined;
    const fallback = official ? await officials.fallback(video, read.failure, official, lang, read.guides) : null;
    if (fallback && !keepsCaptions(await cache.load(video))) return settle(video, fallback, "", start, { persist: true, keep: keepsCaptions });
    const { failure, guides } = read;
    const info = guides.info ?? cached?.info;
    const tabTitle = !info && TITLE_FALLBACK.has(failure.code) ? await titleOf(tabId, video, start) : null;
    return {
      ...failure,
      ...(info ? { info: infoView(info) } : {}),
      ...(tabTitle ? { tabTitle } : {}),
      ...(guides.tracks ? { tracks: tracksView(guides.tracks) } : {}),
      ...(guides.chapters ? { chapters: chaptersView(guides.chapters) } : {}),
      ...(official ? { official: officialView(official.record) } : {}),
    };
  }

  // 命中缓存：过了重问时间的官方总结在后台重问，这次先交缓存里的；只有占位（上次先交了字幕）要等，
  // 它多半就是还在路上的那次，不等的话页面会说成没有官方总结。
  // 只读本机或使用导入的字幕时不向平台重问，占位只接还在路上的那次回填。
  async function fromCache(ref: VideoRef, video: VideoKey, cached: TranscriptRecord, local = false): Promise<TranscriptReply> {
    if (local || cached.transcript.ref.kind === "imported") return ok(viewOf(video, await officials.settled(video, cached), true));
    const site = deps.sites.service(ref.platform);
    const ask = site?.readOfficialSummary?.bind(site);
    const refreshing = ask ? officials.refresh(video, cached, (info) => ask(info, deps.sites.ctx(ref.platform, { signal: new AbortController().signal }))) : null;
    if (refreshing && cached.official?.status === "pending") return ok(viewOf(video, { ...cached, official: await refreshing }, true));
    return ok(viewOf(video, cached, true));
  }

  /** 缓存里是官方总结附带的字幕、没点名语言、离上次向平台读字幕过了重试间隔：再试一次平台字幕。 */
  function platformRetryDue(cached: TranscriptRecord, lang: string): boolean {
    if (lang || cached.transcript.ref.kind !== "official-ai") return false;
    const { triedAt } = cached.transcript;
    return typeof triedAt !== "number" || timers.now() - triedAt >= PLATFORM_RETRY_MS;
  }

  // 记下这次试过平台字幕的时间：只记还是同一份附带字幕的那条。
  async function markTried(video: VideoKey, fingerprint: string, since: ClearEpoch | undefined): Promise<void> {
    const same = (current: CachedTranscript | null): current is TranscriptRecord =>
      hasTranscript(current) && current.transcript.ref.kind === "official-ai" && current.transcript.ref.fingerprint === fingerprint;
    try {
      await writer.update(video, (current) => (same(current) ? { ...current, transcript: { ...current.transcript, triedAt: timers.now() } } : null), since);
    } catch (error) {
      log.warn("记下重试平台字幕的时间失败", errorLabel(error));
    }
  }

  // 用着官方总结附带的字幕时再试一次平台字幕：读到了就换掉附带的那份；官方总结是同一媒体版本的就沿用缓存里的，
  // 换了版本按这次读到的视频信息重新问。读不到交回 null，照旧用缓存。站点在退避里时一个请求都不发，也不算试过；
  // 别的结果都记下试过的时间，隔一段时间才再试。
  async function retryPlatform(ref: VideoRef, video: VideoKey, cached: TranscriptRecord, start: ReadStart, tabId: number | undefined): Promise<TranscriptReply | null> {
    if (await imports.load(video)) return null;
    const site = deps.sites.service(ref.platform);
    if (!site) return null;
    const ask = site.readOfficialSummary?.bind(site);
    const kept = cached.official;
    const official = ask
      ? (info: VideoInfo, ctx: SiteCtx): Promise<OfficialRead> =>
          kept && info.mediaVersion === cached.info.mediaVersion ? Promise.resolve({ record: kept, cues: [] }) : officials.lookup(video, info, () => ask(info, ctx))
      : undefined;
    const read = await readFromSite({
      site,
      ref,
      video,
      lang: "",
      fresh: false,
      knownTracks: cached.tracks.length > 0,
      ctx: (signal) => deps.sites.ctx(ref.platform, { signal, tabId }),
      timers,
      official,
    });
    if (!read.ok && read.failure.code === "RATE_LIMITED" && read.failure.detail === "blocked") return null;
    await markTried(video, cached.transcript.ref.fingerprint, start.since);
    if (!read.ok) return null;
    const attached = await officials.attach(video, read.record, read.official, start.since);
    return settle(video, attached, "", start, { persist: true, late: read.official, readVia: read.readVia });
  }

  async function load(ref: VideoRef, video: VideoKey, lang: string, fresh: boolean, tabId: number | undefined, reading: InFlight["reading"], local = false): Promise<TranscriptReply> {
    const start: ReadStart = { since: guard.epoch(), memory: memory.epoch(), generation: generationOf(video) };
    const cached = await cache.load(video);
    if (!fresh && hasTranscript(cached, lang)) {
      // 只看本机时不重试平台字幕。
      const retried = !local && platformRetryDue(cached, lang) ? await retryPlatform(ref, video, cached, start, tabId) : null;
      return retried ?? fromCache(ref, video, cached, local);
    }
    const remembered = fresh ? null : memory.get(video, lang);
    if (remembered) return ok(viewOf(video, remembered, false, { subtitleMismatch: true }));
    // 导入的字幕排在读视频信息之前，命中就不向平台发任何请求；刷新也用它。点名语言时要的是平台的那条轨。
    const imported = await imports.load(video);
    if (imported && !lang) return fromImport(ref, video, imported, cached, start, tabId);
    // 只看本机：缓存、内存和导入的文件都没有，就到此为止。
    if (local) return fail("NOT_CACHED");
    const site = deps.sites.service(ref.platform);
    if (!site) return fail("SITE_UNSUPPORTED");
    const ask = site.readOfficialSummary?.bind(site);
    const read = await readFromSite({
      site,
      ref,
      video,
      lang,
      fresh: fresh || lang !== "",
      knownTracks: (cached?.tracks.length ?? 0) > 0,
      ctx: (signal) => deps.sites.ctx(ref.platform, { signal, tabId }),
      timers,
      // 刷新时不接轻量读取记着的官方总结，要的就是重新问。
      official: ask ? officials.forRead(video, cached, { lang, refresh: fresh, remembered: fresh ? undefined : () => light.remembered(video) }, ask) : undefined,
      onInfo: (info, official) => {
        reading.current = { info, official };
      },
    });
    if (!read.ok) return afterFailure(video, read, cached, lang, start, tabId);
    // 用户导入了字幕时，点名语言读到的平台字幕只给这次的调用方：进了缓存或内存，之后没点名语言的读取就拿它顶掉导入的那份。
    const attached = await officials.attach(video, read.record, read.official, start.since);
    return settle(video, attached, lang, start, { persist: true, callerOnly: imported !== null, late: read.official, readVia: read.readVia });
  }

  // 只读缓存：缓存和内存里记着的那份，导入的文件不拿来组装，一个请求都不发。官方总结的占位只接还在路上的回填。
  async function cacheOnly(video: VideoKey, lang: string, version?: string): Promise<TranscriptReply> {
    const cached = await cache.load(video);
    if (hasTranscript(cached, lang) && (!version || (cached.info.mediaVersion === version && sameVideo(cached.info, video)))) return ok(viewOf(video, await officials.settled(video, cached), true));
    const remembered = memory.get(video, lang);
    return remembered && (!version || (remembered.info.mediaVersion === version && sameVideo(remembered.info, video))) ? ok(viewOf(video, await officials.settled(video, remembered), false, { subtitleMismatch: true })) : fail("NOT_CACHED");
  }

  const service: TranscriptService = {
    async get(ref, { mode, lang = "", fresh = false, tabId, expectedMediaVersion }) {
      const video = videoKeyOrNull(ref);
      if (!video) return fail("INVALID_REQUEST");
      // 这个视频正在导入或移除字幕文件：等做完再读。
      const changing = imports.pending(video);
      if (changing) await changing;
      if (mode === "cache-only") return cacheOnly(video, lang, expectedMediaVersion);
      const local = mode === "local";
      // 只看本机的读法另起一份，不和要向平台读的合并；别的键照旧，卡片并进完整读取时按它找。
      const key = JSON.stringify(local ? [video, lang, fresh, "local"] : [video, lang, fresh]);
      let entry = inFlight.get(key);
      if (!entry) {
        const reading: InFlight["reading"] = {};
        const reply = load(ref, video, lang, fresh, tabId, reading, local);
        const created = { video, reply, reading };
        entry = created;
        inFlight.set(key, created);
        const settled = (): void => {
          if (inFlight.get(key) === created) inFlight.delete(key);
        };
        reply.then(settled, settled);
      }
      return shell(await entry.reply);
    },

    async ensure(ref) {
      const video = videoKeyOrNull(ref);
      if (!video) return fail("INVALID_REQUEST");
      // 代数在读之前记：读的工夫换了字幕文件，调用方写回前就看得出来。
      const generation = generationOf(video);
      const reply = await service.get(ref, { mode: "full" });
      return reply.ok ? ok({ view: reply.value, generation }) : reply;
    },

    async light(ref, tabId) {
      const video = videoKeyOrNull(ref);
      if (!video) return fail("INVALID_REQUEST");
      const changing = imports.pending(video);
      if (changing) await changing;
      return light.read(ref, video, tabId);
    },

    async knownDuration(ref) {
      const video = videoKeyOrNull(ref);
      if (!video) return null;
      const known = (seconds: number | undefined): number | null => (typeof seconds === "number" && seconds > 0 ? seconds : null);
      try {
        const cached = known((await cache.load(video))?.info.durationSec);
        if (cached !== null) return cached;
      } catch (error) {
        log.warn("读字幕缓存里的时长失败", errorLabel(error));
      }
      return known(memory.get(video, "")?.info.durationSec) ?? (await light.durationOf(video));
    },

    async verify(ref, signal) {
      const site = deps.sites.service(ref.platform);
      if (!site || !videoKeyOrNull(ref)) return fail("NOT_FOUND");
      try {
        // 截帧前的核对照旧要登录。独立请求不与其他调用方合并，可以单独停止。
        const read = await site.readVideoInfo(ref, deps.sites.ctx(ref.platform, { signal: signal ?? new AbortController().signal }));
        return read.ok ? ok(infoView(read.value)) : read;
      } catch (error) {
        log.warn("核对视频信息失败", errorLabel(error));
        return fail("NETWORK");
      }
    },

    async checkAvailable(ref) {
      const site = deps.sites.service(ref.platform);
      if (!site || !videoKeyOrNull(ref)) return true;
      try {
        const read = await site.readVideoInfo(ref, deps.sites.ctx(ref.platform, { signal: new AbortController().signal }));
        return read.ok || read.code !== "NOT_FOUND";
      } catch (error) {
        // 查不出来时不挡用户，让平台自己说。
        log.warn("查原视频还在不在失败", errorLabel(error));
        return true;
      }
    },

    async importFile(ref, file, expect) {
      const video = videoKeyOrNull(ref);
      if (!video) return fail("INVALID_REQUEST");
      const added = await imports.add(video, file, expect);
      if (added.ok) awaitingReplacement.delete(video);
      return added;
    },

    async removeImport(ref, expect) {
      const video = videoKeyOrNull(ref);
      if (!video) return fail("INVALID_REQUEST");
      const removed = await imports.remove(video, expect);
      if (removed.ok) awaitingReplacement.add(video);
      return removed;
    },

    generation(ref) {
      const video = videoKeyOrNull(ref);
      return video ? generationOf(video) : 0;
    },

    writer,

    // 两种清除都清：内存里记着的只是缓存的替身，清除缓存也该没有。
    forget(_scope) {
      inFlight.clear();
      awaitingReplacement.clear();
      memory.forget();
      officials.forget();
      light.forget();
    },
  };
  return service;
}
