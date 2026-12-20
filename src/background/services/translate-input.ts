// 整理一轮翻译需要的字幕和已存结果。卡片使用经过归属核对的本机快照，不能走侧边栏的完整读取。
import type { ClearEpoch } from "../../core/clear-guard.ts";
import { fail, ok, type ErrorCode, type Result } from "../../core/errors.ts";
import type { Derived, TextTarget, TranscriptRef } from "../../core/notes/records.ts";
import { textFingerprint } from "../../core/transcript/fingerprint.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";
import { parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import { errorLabel } from "../log.ts";
import { translationId } from "../stores/translations.ts";
import type { TranscriptSnapshot } from "./transcript/index.ts";
import type { TranslateServiceDeps } from "./translate.ts";
import { outputLangOf } from "../../core/output-lang.ts";
import type { FrozenGen, TaskOrigin } from "../../core/tasks.ts";
import type { Registration } from "../tasks.ts";
import type { TextPurpose, TranslateOut } from "../../shared/messages/translate.ts";
import { fromPlayback, targetOf } from "./translate-parts.ts";

/** 翻译的模型槽沿用旧名。 */
export const TRANSLATE_FEATURE = "rewrite";
export const TIDY_FEATURE = "tidy";

export interface CardTranslation {
  readonly tabId: number;
  readonly pending: number;
  readonly retained?: ReadonlySet<string>;
  readonly snapshot: () => Promise<Result<TranscriptSnapshot & { readonly target: TextTarget }>>;
  readonly current: () => boolean;
  /** 确认前的本机读取不检查模型配置。计费发送前和交回在途结果前都再核对。 */
  readonly check: (paid: boolean, mode?: "refresh") => Promise<ErrorCode | null>;
  readonly invalidate: (reason: ErrorCode) => void;
  readonly admit: () => boolean;
}

/** 收这一轮翻译消息的一方：经端口连着的页面。 */
export interface TranslateListener {
  readonly id: string;
  readonly post: (event: TranslateOut) => void;
  readonly card?: CardTranslation;
}

export interface TranslateStart {
  readonly origin: Extract<TaskOrigin, "user" | "auto" | "card">;
  /** 从这一秒往后的先译，前面的随后补齐。 */
  readonly fromSec?: number | undefined;
  /** 经端口发起的页面；自动生成发起的没有，也不跟着页面走。 */
  readonly listener?: TranslateListener | undefined;
  /** 不写是翻译；tidy 是整理字幕，只由用户点按钮发起。 */
  readonly purpose?: TextPurpose | undefined;
  /** 只交回本机已经存着的，不请求模型；同一份正在后台跑时接上它的进度。 */
  readonly storedOnly?: boolean | undefined;
  /** 发起的视频所在的标签页：它换了视频或关掉就停。 */
  readonly tabId?: number | undefined;
}

export interface Job {
  readonly transcript: TranscriptRef;
  readonly target: TextTarget;
  readonly title: string;
  readonly sources: ReadonlyMap<string, string>;
  readonly hashes: ReadonlyMap<string, string>;
  readonly since: ClearEpoch | undefined;
  readonly current: () => boolean;
  readonly card?: CardTranslation;
}

interface Inputs {
  readonly job: Job;
  readonly known: Readonly<Record<string, string>>;
  readonly todo: readonly TranscriptSegment[];
}

// 有相同原文的旧版译文时先复用。卡片不顺带回写，读取失败也不能误算成整份都需要重新付费。
async function storedFor({ translations, log }: TranslateServiceDeps, job: Job, wanted: ReadonlySet<string>) {
  try {
    const own = await translations.find(job.transcript, job.target);
    const have = own?.segments ?? {};
    const gaps = new Set([...wanted].filter((hash) => !have[hash]));
    if (!gaps.size) return have;
    const id = translationId(job.transcript, job.target);
    const others = (await translations.byVideo(job.transcript.video)).filter((record) => record.target === job.target && record.id !== id);
    const carried: Record<string, string> = {};
    for (const record of others) for (const [hash, text] of Object.entries(record.segments)) if (gaps.has(hash)) carried[hash] = text;
    const gen = own?.derived.gen ?? others.at(-1)?.derived.gen;
    if (!job.card && gen && Object.keys(carried).length) {
      const derived: Derived = own?.derived ?? { basis: { source: "transcript", transcript: job.transcript }, gen };
      await translations
        .merge({ transcript: job.transcript, target: job.target, segments: carried, derived }, { since: job.since, still: job.current })
        .catch((error: unknown) => log.warn("带过来的译文没存上", errorLabel(error)));
    }
    return { ...carried, ...have };
  } catch (error) {
    log.warn("读本机译文失败", errorLabel(error));
    return job.card ? null : {};
  }
}

export async function translationInput(deps: TranslateServiceDeps, video: VideoKey, options: TranslateStart): Promise<Result<Inputs>> {
  const ref = parseVideoKey(video);
  if (!ref) return fail("INVALID_REQUEST");
  const card = options.listener?.card;
  if ((options.origin === "card") !== !!card) return fail("FORBIDDEN");
  const since = deps.guard.epoch();
  let source: TranscriptSnapshot;
  let target: TextTarget;
  if (card) {
    const local = await card.snapshot();
    if (!local.ok) return local;
    source = local.value;
    target = local.value.target;
  } else {
    let snapshot = await deps.transcript.ensure(ref);
    // 侧边栏准备期间换过字幕文件，重读一次；卡片的确认只适用于指定的版本。
    if (snapshot.ok && deps.transcript.generation(ref) !== snapshot.value.generation) snapshot = await deps.transcript.ensure(ref);
    if (!snapshot.ok) return snapshot;
    source = snapshot.value;
    target = options.purpose === "tidy" ? "tidy" : targetOf(source.view.transcript.ref.lang, await deps.outputLang());
  }
  const { view, generation } = source;
  const transcript = view.transcript.ref;
  if (view.video !== video || transcript.video !== video) return fail("VIDEO_CHANGED");
  const segments = view.transcript.segments.filter((segment) => segment.text.trim() !== "");
  const hashes = new Map<string, string>();
  for (const segment of segments) hashes.set(segment.id, await textFingerprint(segment.text));
  const job: Job = {
    card, transcript, target, hashes, since, title: view.info.title,
    sources: new Map(segments.map((segment) => [segment.id, segment.text])),
    current: () => !deps.guard.clearedSince(since, "all") && deps.transcript.generation(ref) === generation && (!card || card.current()),
  };
  const stored = await storedFor(deps, job, new Set(hashes.values()));
  if (!stored) return fail("BACKGROUND_FAILED");
  const known: Record<string, string> = {};
  for (const segment of segments) {
    const text = stored[hashes.get(segment.id) ?? ""];
    if (text) known[segment.id] = text;
  }
  // 本页已经拿到但没有存下的结果不再收费。只接受当前版本确实存在的编号，不影响其他页面和持久化记录。
  const retained = card?.retained;
  if (retained) for (const id of retained) if (!hashes.has(id)) return fail("VIDEO_CHANGED");
  const todo = fromPlayback(segments.filter((segment) => !known[segment.id] && !retained?.has(segment.id)), options.fromSec);
  return ok({ job, known, todo });
}

// 只有明确发起且有缺段才会走到这里。登记前的异步核对和每次实际付费发送前的核对都不能省略。
export async function registerTranslation(
  deps: TranslateServiceDeps, input: Inputs, options: TranslateStart, stopped: () => boolean,
): Promise<Registration | { error: ErrorCode }> {
  const { job, todo } = input;
  const { transcript, card } = job;
  const { origin, listener, purpose } = options;
  if (card) {
    if (todo.length > card.pending) return { error: "SETTINGS_STALE" };
    const denied = await card.check(true);
    if (denied) return { error: denied };
    if (stopped()) return { error: "TASK_CANCELED" };
  }
  let gen: FrozenGen;
  try {
    gen = await deps.freeze(purpose === "tidy" ? TIDY_FEATURE : TRANSLATE_FEATURE, card ? { localOnly: true } : undefined);
  } catch (error) {
    deps.log.error("读取翻译或整理字幕的模型配置失败", errorLabel(error));
    return { error: "BACKGROUND_FAILED" };
  }
  if (stopped()) return { error: "TASK_CANCELED" };
  if (card) {
    if (!purpose && targetOf(transcript.lang, outputLangOf(gen)) !== job.target) return { error: "SETTINGS_STALE" };
    const denied = await card.check(true);
    if (denied) return { error: denied };
    if (stopped()) return { error: "TASK_CANCELED" };
  }
  return deps.tasks.register(
    { kind: "translate", origin, video: transcript.video, lang: job.target, basis: { source: "transcript", transcript }, gen, followsPage: false },
    listener ? { port: listener.id } : {},
    card ? {
      admit: () => !stopped() && job.current() && card.admit(),
      send: { beforeSend: async () => job.current() && !(await card.check(true)) && job.current() },
    } : {},
  );
}
