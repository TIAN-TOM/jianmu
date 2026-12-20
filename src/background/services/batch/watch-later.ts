// 稍后再看这个来源：读列表、逐个取官方总结（不花额度）、给有官方总结的写一句话结论（花额度）。每个条目一次读取、一个读取环境，
// 读不成只看错误码和读取实现标的影响范围。写结论的材料：字幕缓存里有就用缓存的视频信息，官方总结和视频信息缺的从粗筛存的那份补，
// 不为写结论向平台读字幕；观看进度只存在本机，不进写结论的材料。
import { verdictLabelOf } from "../../../core/ai/verdict.ts";
import type { ClearEpoch, ClearGuard } from "../../../core/clear-guard.ts";
import { fail, ok, type ErrorCode, type Result } from "../../../core/errors.ts";
import type { LearningVerdict } from "../../../core/notes/records.ts";
import type { FrozenGen } from "../../../core/tasks.ts";
import { officialFingerprint } from "../../../core/transcript/fingerprint.ts";
import { isOutlineSection } from "../../../core/transcript/outline.ts";
import { hasOfficialContent, isOfficialDone, needsVideoInfo, type PacedOutcome, type ReadFailure, type VerdictRequest } from "../../../core/triage/batch.ts";
import type { TriageVerdict } from "../../../core/triage/groups.ts";
import { findItem, sameListedVideo, triageRef, withList, withOfficial, withUnavailable, type OfficialMap, type OfficialRecord, type TriageItem, type TriageState } from "../../../core/triage/state.ts";
import { videoKey, videoKeyOrNull, type VideoRef } from "../../../core/video-ref.ts";
import type { BatchFailure, TriageDisplay } from "../../../shared/messages/batch.ts";
import type { OfficialSummaryView, TranscriptReply, VideoInfoView } from "../../../shared/messages/transcript.ts";
import type { OfficialSummary, SiteFailure, VideoInfo } from "../../../sites/types.ts";
import type { TriageStore } from "../../stores/triage.ts";
import type { TaskRunner } from "../../tasks.ts";
import type { VerdictService } from "../overview/verdict.ts";
import type { SiteAccess } from "../transcript/read.ts";
import type { TranscriptService } from "../transcript/index.ts";
import { displayFromCache, differentCreator } from "./watch-later-metadata.ts";

export interface WatchLaterDeps {
  readonly triage: TriageStore;
  readonly sites: SiteAccess;
  readonly transcript: Pick<TranscriptService, "get">;
  readonly tasks: Pick<TaskRunner, "register" | "cancel">;
  readonly verdict: Pick<VerdictService, "fromOfficial">;
  readonly guard: ClearGuard;
  readonly now: () => number;
}

/** 一个条目做完的样子：交给页面，也交给停止规则。 */
export interface ItemOutcome extends PacedOutcome {
  readonly requested: boolean;
  readonly official?: OfficialRecord;
  readonly display?: TriageDisplay;
  readonly verdict?: TriageVerdict;
  readonly unavailable?: true;
  readonly failure?: (ReadFailure & BatchFailure) | null;
  /** 粗筛的列表已经不在了：后面的条目也不用做了。 */
  readonly listGone?: true;
  /** 写结论时同一个视频别处正在写：这一轮结束时再读一次它写好的。 */
  readonly elsewhere?: true;
}

export interface ListRead {
  readonly state: TriageState;
  readonly dropped: number;
}

// 平台说这个视频看不了：付费、找不到。之后两步都跳过它。
const UNAVAILABLE: ReadonlySet<string> = new Set<ErrorCode>(["UNPLAYABLE", "NOT_FOUND"]);

const PLATFORM = "bilibili";

const failure = (code: ErrorCode): ReadFailure & BatchFailure => ({ code });

const listGone = (requested: boolean): ItemOutcome => ({ requested, listGone: true, failure: failure("TRIAGE_LIST_CLEARED") });

/** 一次读取一个读取环境，不跟用户的停止走：在途的这一个读完为止。 */
const freshCtx = (deps: WatchLaterDeps) => deps.sites.ctx(PLATFORM, { signal: new AbortController().signal });

function infoOfItem(ref: VideoRef, item: TriageItem): VideoInfo {
  return {
    ref,
    title: item.title ?? "",
    author: item.ownerName ?? "",
    ...(item.channel ? { channel: item.channel } : {}),
    description: item.description ?? "",
    durationSec: item.duration ?? 0,
    ...(item.mediaVersion ? { mediaVersion: item.mediaVersion } : {}),
  };
}

function infoViewOf(item: TriageItem): VideoInfoView {
  return {
    title: item.title ?? "",
    author: item.ownerName ?? "",
    ...(item.channel ? { channel: item.channel } : {}),
    description: item.description ?? "",
    durationSec: item.duration ?? 0,
  };
}

async function recordOf({ status, summary, outline }: OfficialSummary, fetchedAt: number): Promise<OfficialRecord> {
  const record = { status, summary, outline, fetchedAt };
  return status === "ok" ? { ...record, fingerprint: await officialFingerprint(record) } : record;
}

/** 读列表：只读一次，存下来，重新打开粗筛页不用再问平台。只收第 1 P 的条目，其余的算丢掉。 */
export async function readList(deps: WatchLaterDeps, since: ClearEpoch | undefined): Promise<Result<ListRead>> {
  const site = deps.sites.service(PLATFORM);
  if (!site?.readWatchLater) return fail("SITE_UNSUPPORTED");
  const read = await site.readWatchLater(freshCtx(deps));
  if (!read.ok) return fail(read.code);
  const items = read.value.items.filter((item) => triageRef(item.videoKey) !== null);
  // 全部条目都没认出来，不能拿来清空用户上次读到的列表和总结。
  if (!items.length && (read.value.total !== 0 || read.value.dropped !== 0 || read.value.items.length)) return fail("MALFORMED");
  const fetchedAt = deps.now();
  const state = await deps.triage.update((current) => withList(current, { items, count: read.value.total, fetchedAt }), since);
  if (!state) return fail("LOCAL_DATA_CLEARED");
  return ok({ state, dropped: read.value.dropped + read.value.items.length - items.length });
}

// 列表可能换过。不能把上一版的总结或「不可用」标记写给同一编号的新内容。
function stillListed(state: TriageState, item: TriageItem): boolean {
  const current = findItem(state, item.videoKey);
  return current !== null && current.available !== false && current.paidChecked === item.paidChecked && sameListedVideo(current, item);
}

async function currentItem(deps: WatchLaterDeps, item: TriageItem, since: ClearEpoch | undefined, confirmed?: OfficialMap): Promise<boolean> {
  if (deps.guard.clearedSince(since, "cache")) return false;
  const state = await deps.triage.read();
  if (deps.guard.clearedSince(since, "cache") || !stillListed(state, item)) return false;
  return !confirmed || (confirmed[item.videoKey]?.fingerprint === state.official[item.videoKey]?.fingerprint &&
    confirmed[item.videoKey]?.skipTranscriptCache === state.official[item.videoKey]?.skipTranscriptCache);
}

async function save(deps: WatchLaterDeps, item: TriageItem, record: OfficialRecord, since: ClearEpoch | undefined, requested: boolean, reason?: ReadFailure & BatchFailure): Promise<ItemOutcome> {
  const saved = await deps.triage.update((current) => {
    if (!stillListed(current, item)) return null;
    const next = current.official[item.videoKey]?.skipTranscriptCache ? { ...record, skipTranscriptCache: true as const } : record;
    return withOfficial(current, item.videoKey, next);
  }, since);
  if (!saved) return listGone(requested);
  const official = saved.official[item.videoKey] ?? record;
  return reason ? { requested, official, failure: reason } : { requested, official };
}

async function settleFailure(deps: WatchLaterDeps, item: TriageItem, read: SiteFailure, since: ClearEpoch | undefined): Promise<ItemOutcome> {
  const reason: ReadFailure & BatchFailure = read.code === "MALFORMED" ? { code: read.code, reach: read.reach } : { code: read.code };
  if (UNAVAILABLE.has(read.code)) {
    const saved = await deps.triage.update((current) => (stillListed(current, item) ? withUnavailable(current, item.videoKey) : null), since);
    return saved ? { requested: true, unavailable: true, failure: reason } : listGone(true);
  }
  const fetchedAt = deps.now();
  // 即使之前忽略过缓存，这次列表本身与新资料冲突也要请用户重读列表。
  const code = read.code === "VIDEO_CHANGED" ? "TRIAGE_LIST_CHANGED" : read.code;
  const record: OfficialRecord = code === "NEED_LOGIN" ? { status: "need-login", fetchedAt } : { status: "failed", reason: code, fetchedAt };
  return save(deps, item, record, since, true, reason);
}

// 字幕缓存和列表互相核对。媒体版本未知时保留本机资料，但不能当作此次读取的材料。
async function matchingCache(deps: WatchLaterDeps, ref: VideoRef, item: TriageItem): Promise<TranscriptReply> {
  if (!item.mediaVersion) return fail("NOT_CACHED");
  const reply = await deps.transcript.get(ref, { mode: "cache-only", expectedMediaVersion: item.mediaVersion });
  if (!reply.ok) return reply;
  const { video, info, transcript } = reply.value;
  if (video !== item.videoKey || transcript.ref.video !== item.videoKey) return fail("NOT_CACHED");
  if (differentCreator(info.channel, item.channel)) return fail("NOT_CACHED");
  return reply;
}

function fromCache(deps: WatchLaterDeps, reply: TranscriptReply): OfficialRecord | null {
  const official = reply.ok ? reply.value.official : undefined;
  if (!official || !isOfficialDone(official)) return null;
  const { status, summary, outline, fingerprint } = official;
  return fingerprint === undefined ? { status, summary, outline, fetchedAt: deps.now() } : { status, summary, outline, fingerprint, fetchedAt: deps.now() };
}

/**
 * 第一步的一项：粗筛中已有定论或已核实的同版缓存可以直接用。列表没确认过付费状态、或者缺媒体版本的，
 * 先读一次视频信息；看不了就记下，不读官方总结。一次消息最多问平台两次，两项之间的间隔由批次的节奏保证。
 */
export async function fetchOfficial(deps: WatchLaterDeps, item: TriageItem, since: ClearEpoch | undefined): Promise<ItemOutcome> {
  const key = item.videoKey;
  const ref = triageRef(key);
  if (!ref) return { requested: false, failure: failure("INVALID_REQUEST") };
  if (deps.guard.clearedSince(since, "cache")) return listGone(false);
  const state = await deps.triage.read();
  if (deps.guard.clearedSince(since, "cache")) return listGone(false);
  if (!stillListed(state, item)) return listGone(false);
  const stored = state.official[key];
  if (isOfficialDone(stored)) return { requested: false, official: stored as OfficialRecord };
  const local = stored?.skipTranscriptCache ? fail("NOT_CACHED") : await matchingCache(deps, ref, item);
  const cached = fromCache(deps, local);
  const finish = async (record: OfficialRecord, requested: boolean): Promise<ItemOutcome> => {
    const result = await save(deps, item, record, since, requested);
    const display = result.official && local.ok && state.list ? displayFromCache(item, state.list.fetchedAt, local.value) : null;
    return display ? { ...result, display } : result;
  };
  if (cached && !needsVideoInfo(item)) return finish(cached, false);
  if (!(await currentItem(deps, item, since))) return listGone(false);
  const site = deps.sites.service(PLATFORM);
  if (!site?.readOfficialSummary) return { requested: false, failure: failure("SITE_UNSUPPORTED") };
  const ctx = freshCtx(deps);
  let info = infoOfItem(ref, item);
  let skipTranscriptCache = false;
  if (needsVideoInfo(item)) {
    const read = await site.readVideoInfo(ref, ctx);
    if (!(await currentItem(deps, item, since))) return listGone(true);
    if (!read.ok) return settleFailure(deps, item, read, since);
    info = read.value;
    if (videoKeyOrNull(info.ref) !== key || (item.mediaVersion && item.mediaVersion !== info.mediaVersion) ||
        differentCreator(info.channel, item.channel)) {
      return settleFailure(deps, item, { ok: false, code: "VIDEO_CHANGED" }, since);
    }
    // 列表没给 MID 时，列表与两边分别核对仍可能全通过。还要把同一 CID 上的两份作者直接比一次。
    skipTranscriptCache = local.ok && differentCreator(local.value.info.channel, info.channel);
    if (cached && skipTranscriptCache) {
      const conflict = { status: "failed", reason: "VIDEO_CHANGED", fetchedAt: deps.now(), skipTranscriptCache: true } as const;
      return save(deps, item, conflict, since, true, failure("VIDEO_CHANGED"));
    }
    if (cached) return finish(cached, true);
  }
  const summary = await site.readOfficialSummary(info, ctx);
  if (!summary.ok) return settleFailure(deps, item, summary, since);
  const record = await recordOf(summary.value, deps.now());
  return finish(skipTranscriptCache ? { ...record, skipTranscriptCache: true } : record, true);
}

/** 粗筛存的官方总结，有内容、记着指纹时才拿来写结论。提纲是从存储读回来的，形状不对的段丢掉，丢完没有内容就不用。 */
function storedOfficial(record: OfficialRecord | undefined): OfficialSummaryView | null {
  if (record?.status !== "ok" || typeof record.fingerprint !== "string") return null;
  const outline = Array.isArray(record.outline) ? record.outline.filter(isOutlineSection) : [];
  const official = { status: "ok" as const, summary: record.summary ?? "", outline, fingerprint: record.fingerprint };
  return hasOfficialContent(official) ? official : null;
}

/**
 * 写结论取材料：字幕缓存里有这个版本就用它的视频信息，官方总结优先用列表上展示的那份；
 * 不在缓存里就用粗筛存的列表和官方总结拼出来。都不向平台读，也不往字幕缓存里写。
 */
export function verdictMaterial(deps: WatchLaterDeps, confirmed: OfficialMap): (ref: VideoRef, expected: TriageItem) => Promise<TranscriptReply> {
  return async (ref, expected) => {
    const since = deps.guard.epoch();
    const key = videoKey(ref);
    if (key !== expected.videoKey) return fail("TRIAGE_LIST_CHANGED");
    const stored = storedOfficial(confirmed[key]);
    const cached = confirmed[key]?.skipTranscriptCache ? fail("NOT_CACHED") : await matchingCache(deps, ref, expected);
    if (!(await currentItem(deps, expected, since, confirmed))) return fail("TRIAGE_LIST_CHANGED");
    if (cached.ok) return stored ? ok({ ...cached.value, official: stored }) : cached;
    if (!stored) return fail("NO_OFFICIAL_SUMMARY");
    return { ...fail("NOT_CACHED"), info: infoViewOf(expected), official: stored };
  };
}

export interface VerdictRound {
  /** 这一轮的编号：写结论的任务都挂在它名下，页面都走了就一起退订。 */
  readonly id: string;
  readonly gen: FrozenGen;
  readonly since: ClearEpoch | undefined;
  /** 在跑的写结论任务，用户停止时撤。 */
  readonly taskIds: Set<string>;
  /** 这一轮停下了：用户点了停止，或者订阅的页面都走了。 */
  readonly signal: AbortSignal;
}

/**
 * 第二步的一项：登记一个粗筛写结论的任务，跟着这一轮的页面走，交给用官方总结写结论的服务。
 * 同一个视频别处正在写（另一个页面刚停下、还在等模型的那次）时不另发，记下来。
 */
export async function writeVerdict(deps: WatchLaterDeps, { item, ref }: VerdictRequest, round: VerdictRound, material: ReturnType<typeof verdictMaterial>): Promise<ItemOutcome> {
  if (!ref) return { requested: false, failure: failure("INVALID_REQUEST") };
  const video = item.videoKey;
  const stopped: ItemOutcome = { requested: false, failure: failure("TASK_CANCELED") };
  const canceled = () => round.signal.aborted || deps.guard.clearedSince(round.since, "cache");
  if (canceled()) return stopped;
  const registered = await deps.tasks.register({ kind: "triage-verdict", origin: "batch", video, gen: round.gen, followsPage: true }, { port: round.id });
  if (!("task" in registered) || registered.joined) return { requested: false, elsewhere: true, failure: failure("TASK_ALREADY_RUNNING") };
  const taskId = registered.task.id;
  // 等登记的工夫这一轮停下了：停止时这个任务还没记进来、撤不到，这里把刚建的撤掉，不再写结论。
  if (canceled()) {
    deps.tasks.cancel(taskId);
    return stopped;
  }
  round.taskIds.add(taskId);
  try {
    const result = await deps.verdict.fromOfficial(taskId, video, { since: round.since, read: (videoRef) => material(videoRef, item) });
    if (!result.ok && result.code === "TRIAGE_LIST_CHANGED") return listGone(false);
    if (!result.ok) return { requested: true, failure: { ...failure(result.code), ...(result.said ? { said: result.said } : {}) } };
    const written = result.value.analysis.verdict;
    return written ? { requested: !result.value.fromCache, verdict: verdictView(written) } : { requested: true, failure: failure("EMPTY_VERDICT") };
  } finally {
    round.taskIds.delete(taskId);
  }
}

/** 概览里的结论换成粗筛要显示的那几项。 */
export function verdictView(verdict: LearningVerdict): TriageVerdict {
  const view: Record<string, string> = {};
  for (const field of ["summary", "value", "reason", "source"] as const) {
    const value = verdict[field];
    if (typeof value === "string") view[field] = value;
  }
  const rating = verdictLabelOf(verdict.verdict);
  return rating ? { ...view, verdict: rating } : view;
}
