// 先在这张卡片里读文件。除非时间轴明显对不上或要替换已导入的字幕，选完就按原流程提交。
import { signal } from "@preact/signals";
import { describe, fail, ok, type Result } from "../../core/errors.ts";
import { isSupportedFileName, MAX_FILE_BYTES, MAX_FILE_NAME, parseSubtitleFile } from "../../core/transcript/import-file.ts";
import { subtitleTimelineMismatch, type TimelineMismatch } from "../../core/transcript/mismatch.ts";
import { parseVideoKey, type VideoKey } from "../../core/video-ref.ts";
import type { ImportAddRequest, ImportVersion } from "../../shared/messages/imports.ts";
import type { CueView, TranscriptView } from "../../shared/messages/transcript.ts";
import type { PageApi } from "../shared/api.ts";
import type { UiLang } from "../shared/ui-lang.ts";
import type { CardView } from "./view.ts";

export type VideoDetails = Pick<CardView, "title" | "durationSec">;
type Range = { readonly start: number; readonly end: number };

export interface ImportPreview {
  readonly name: string;
  readonly title: string;
  readonly part: number | null;
  readonly duration: number;
  readonly range: Range;
  readonly previous: { readonly name: string; readonly range: Range } | null;
  readonly mismatch: TimelineMismatch;
}

interface Options {
  readonly video: VideoKey;
  readonly api: Pick<PageApi, "send">;
  readonly language: () => UiLang;
  readonly current: () => TranscriptView | null;
  readonly canStart: () => boolean;
  readonly refresh: () => Promise<void>;
}

function versionOf(view: TranscriptView | null): ImportVersion | null {
  const body = view?.transcript;
  if (body?.ref.kind !== "imported" || !body.fileName) return null;
  return { fileName: body.fileName, fingerprint: body.ref.fingerprint, ...(body.importId ? { importId: body.importId } : {}) };
}

// 字幕可能有重叠，最后一行未必最晚结束。这里和时间轴核对一样，取所有行的最晚结束时间。
function rangeOf(entries: readonly Pick<CueView, "start" | "duration">[]): Range {
  let start = Infinity;
  let end = 0;
  for (const entry of entries) {
    start = Math.min(start, entry.start);
    end = Math.max(end, entry.start + entry.duration);
  }
  return { start: Number.isFinite(start) ? start : 0, end };
}

type Choice = { readonly add: ImportAddRequest; readonly preview: ImportPreview | null };

async function inspect(file: File, video: VideoKey, current: TranscriptView | null, card?: VideoDetails): Promise<Result<Choice>> {
  const fileName = file.name.slice(0, MAX_FILE_NAME);
  if (!isSupportedFileName(fileName) || !isSupportedFileName(file.name)) return fail("UNSUPPORTED_FILE");
  if (file.size > MAX_FILE_BYTES) return fail("UNSUPPORTED_FILE", "FILE_TOO_LARGE");
  if (!file.size) return fail("UNSUPPORTED_FILE", "EMPTY_FILE");
  const text = await file.text();
  const parsed = parseSubtitleFile(text, fileName);
  if (!parsed.ok) return fail("UNSUPPORTED_FILE", parsed.error);
  const expect = versionOf(current);
  const add = { video, fileName, text, expect };
  const part = parseVideoKey(video)?.segment ?? null;
  const segment = current?.info.segments?.find((item) => item.index === part);
  const duration = segment?.durationSec || card?.durationSec || current?.info.durationSec || 0;
  const mismatch = subtitleTimelineMismatch(parsed.entries, duration);
  if (!mismatch && !expect) return ok({ add, preview: null });
  const title = segment?.title || card?.title || current?.info.title || "";
  return ok({
    add,
    preview: {
      name: fileName, title: title === expect?.fileName ? "" : title, part, duration, mismatch, range: rangeOf(parsed.entries),
      previous: expect && current ? { name: expect.fileName, range: rangeOf(current.transcript.cues) } : null,
    },
  });
}

export function createFileImport({ api, video, language, current, canStart, refresh }: Options) {
  const changing = signal(false);
  const fileError = signal("");
  const importPreview = signal<ImportPreview | null>(null);
  let pending: ImportAddRequest | null = null;
  let revision = 0;
  let writing = false;

  function reset() {
    revision++;
    writing = false;
    pending = null;
    importPreview.value = null;
    changing.value = false;
    fileError.value = "";
  }

  // 收起、离开页签、来源变动时丢弃未提交的文件。用户已经确认的写入仍然等待回复。
  function cancelImport(reason?: "source-changed") {
    if (writing || (!changing.peek() && !pending)) return;
    reset();
    if (reason === "source-changed") fileError.value = describe("IMPORT_CHANGED", undefined, language());
  }

  async function save(action: { add: ImportAddRequest } | { remove: ImportVersion }) {
    const ticket = ++revision;
    writing = true;
    changing.value = true;
    pending = null;
    importPreview.value = null;
    try {
      const reply = "add" in action
        ? await api.send("imports.add", action.add)
        : await api.send("imports.remove", { video, expect: action.remove });
      if (ticket === revision && !reply.ok) fileError.value = describe(reply.code, reply.detail, language());
    } catch {
      if (ticket === revision) fileError.value = describe("BACKGROUND_FAILED", undefined, language());
    } finally {
      // 写入时可能收到字幕变动通知，也可能仅仅丢了回复。只重读本机，不重发写入请求。
      if (ticket === revision) {
        writing = false;
        changing.value = false;
        await refresh();
      }
    }
  }

  async function changeFile(file: File | null, card?: VideoDetails) {
    if (!canStart() || changing.peek()) return;
    reset();
    const ticket = revision;
    const view = current();
    if (!file) {
      const expected = versionOf(view);
      if (expected) await save({ remove: expected });
      return;
    }
    changing.value = true;
    try {
      const choice = await inspect(file, video, view, card);
      if (ticket !== revision || !canStart() || view !== current()) return;
      if (!choice.ok) {
        fileError.value = describe(choice.code, choice.detail, language());
        return;
      }
      const { add, preview } = choice.value;
      if (!preview) return save({ add });
      pending = add;
      importPreview.value = preview;
    } catch {
      if (ticket === revision) fileError.value = describe("UNSUPPORTED_FILE", undefined, language());
    } finally {
      if (ticket === revision) changing.value = false;
    }
  }

  function confirmImport(shown: ImportPreview) {
    if (pending && importPreview.peek() === shown && !changing.peek() && canStart()) return save({ add: pending });
  }

  return { changing, fileError, importPreview, changeFile, confirmImport, cancelImport, reset };
}
