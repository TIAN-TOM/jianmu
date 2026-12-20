// 这张卡片只认识所在页的视频。切换视频时换整个实例，旧请求、草稿和选中段落都不带过去。
import { computed, signal } from "@preact/signals";
import { describe, type Failure } from "../../core/errors.ts";
import type { QaRecord } from "../../core/notes/records.ts";
import { EXTENSIONS, MAX_FILE_BYTES } from "../../core/transcript/import-file.ts";
import type { VideoKey } from "../../core/video-ref.ts";
import type { CardTranscriptRequest, TranscriptFailure, TranscriptView } from "../../shared/messages/transcript.ts";
import type { PageApi } from "../shared/api.ts";
import { downloadFile } from "../shared/download.ts";
import { learningExport } from "../sidepanel/files.ts";
import { createCardLanguages } from "./languages.ts";
import { createCardNotes, readAllCardNotes } from "./notes-pane-model.ts";
import { creatorSections, lineOrigin } from "./reader-evidence.ts";
import type { CardView } from "./view.ts";
import type { UiLang } from "../shared/ui-lang.ts";

export const SECTIONS = ["overview", "transcript", "questions", "notes"] as const;
export type Section = (typeof SECTIONS)[number];
export type ReaderSource = {
  readonly api: PageApi;
  readonly video: VideoKey;
  readonly position: () => Promise<number | null>;
  readonly onTranscript: (view: TranscriptView) => void;
};

export type Draft = { atSec: number | null; text: string; id: number };

export function createReader({ api, video, position, onTranscript }: ReaderSource, language: () => UiLang) {
  const section = signal<Section>("overview");
  const languages = createCardLanguages(api, video);
  const notesModel = createCardNotes({ api, video, position });
  let stopNotes: (() => void) | undefined;
  const transcript = signal<TranscriptView | null>(null);
  const reading = signal(false);
  const readError = signal<TranscriptFailure | null>(null);
  const history = signal<readonly QaRecord[]>([]);
  const historyError = signal<Failure | null>(null);
  const historyReady = signal(false);
  const changing = signal(false);
  const origin = computed(() => lineOrigin(video, transcript.value));
  const creator = computed(() => changing.value || (reading.value && !readError.value)
    ? [] : creatorSections(video, transcript.value ?? readError.value, readError.value));
  const fileError = signal("");
  const note = signal<Draft | undefined>(undefined);
  const question = signal("");
  const suggested = signal("");
  const sourceAt = signal<number | null>(null);
  const exporting = signal(false);
  const exportFailed = signal(false);
  let exportId = 0;
  let readId = 0;
  let historyId = 0;
  let fileId = 0;
  let nextDraft = 0;
  let alive = true;
  let visited = false;

  function clearTranscript() {
    languages.bind(null);
    transcript.value = null;
  }

  async function load(req: CardTranscriptRequest) {
    const request = ++readId;
    // 无字幕时再次回到此页签仍先查本机。没有新内容就保留这次完整读取已核对过的分段。
    const previous = req.mode === "local" && creator.peek().length ? readError.peek() : null;
    reading.value = true;
    readError.value = previous;
    const reply = await api.send("card.transcript", req);
    if (!alive || request !== readId) return;
    reading.value = false;
    if (!reply.ok) {
      if (req.mode === "local") clearTranscript();
      const failure: TranscriptFailure = reply;
      if (failure.chapterVideo !== undefined && failure.chapterVideo !== video) {
        readError.value = { ok: false, code: "VIDEO_CHANGED" };
        return;
      }
      readError.value = failure.code === "NOT_CACHED" ? previous : failure;
      return;
    }
    if (reply.value.video !== video || reply.value.transcript.ref.video !== video) {
      clearTranscript();
      readError.value = { ok: false, code: "VIDEO_CHANGED" };
      return;
    }
    readError.value = null;
    languages.bind(reply.value.transcript.ref.fingerprint);
    transcript.value = reply.value;
    onTranscript(reply.value);
  }
  const local = () => load({ video, mode: "local" });

  async function readHistory() {
    const request = ++historyId;
    const reply = await api.send("qa.history", { video });
    if (!alive || request !== historyId) return;
    historyReady.value = true;
    historyError.value = reply.ok ? null : reply;
    history.value = reply.ok ? reply.value.entries.filter((item) => item.video === video).sort((a, b) => b.createdAt - a.createdAt) : [];
  }

  // 模型任务尚未结束时保留当前字幕源，用户能随时查看进度或停止。
  const sourceBusy = () => changing.value || reading.value || !!languages.running();

  async function changeFile(file: File | null) {
    if (!alive || sourceBusy()) return;
    const request = ++fileId;
    changing.value = true;
    fileError.value = "";
    try {
      if (file) {
        if (!EXTENSIONS.some((suffix) => file.name.toLowerCase().endsWith(suffix)) || !file.size || file.size > MAX_FILE_BYTES) {
          const detail = file.size > MAX_FILE_BYTES ? "FILE_TOO_LARGE" : file.size === 0 ? "EMPTY_FILE" : undefined;
          fileError.value = describe("UNSUPPORTED_FILE", detail, language());
          return;
        }
      }
      const text = file ? await file.text() : "";
      if (!alive || request !== fileId) return;
      const reply = file ? await api.send("imports.add", { video, fileName: file.name, text }) : await api.send("imports.remove", { video });
      if (!alive || request !== fileId) return;
      if (!reply.ok) {
        fileError.value = describe(reply.code, reply.detail, language());
        return;
      }
      clearTranscript();
      await local();
    } catch {
      if (alive && request === fileId) fileError.value = describe("UNSUPPORTED_FILE", undefined, language());
    } finally {
      if (alive && request === fileId) changing.value = false;
    }
  }

  function show(next: Section) {
    if (next !== "transcript") languages.disarm();
    section.value = next;
    // 换页签不向平台读取，也不发起模型任务。
    if (next === "transcript" && !reading.peek() && !transcript.peek()) {
      visited = true;
      void local();
    }
    if (next === "questions") void readHistory();
    if (next === "notes") stopNotes ??= notesModel.start();
  }

  function listen() {
    alive = true;
    const off = [
      api.on("transcript.changed", (message) => {
        if (message.video !== video) return;
        ++readId;
        clearTranscript();
        reading.value = false;
        readError.value = null;
        if (visited && !changing.peek()) void local();
      }),
      api.on("task.changed", ({ task }) => {
        if (task.video !== video || task.state !== "completed") return;
        if (task.kind === "qa" && section.peek() === "questions") void readHistory();
        if (visited && !reading.peek() && !changing.peek() && !transcript.peek() && task.kind === "overview") void local();
      }),
      api.on("data.cleared", ({ scope }) => {
        ++readId;
        ++fileId;
        ++historyId;
        ++exportId;
        exporting.value = false;
        exportFailed.value = false;
        clearTranscript();
        readError.value = null;
        reading.value = false;
        fileError.value = "";
        changing.value = false;
        note.value = undefined;
        sourceAt.value = null;
        history.value = [];
        historyReady.value = false;
        historyError.value = null;
        if (scope === "all") {
          question.value = "";
          suggested.value = "";
          section.value = "overview";
        } else if (section.peek() === "transcript") void local();
        else if (section.peek() === "questions") void readHistory();
      }),
    ];
    return () => {
      alive = false;
      clearTranscript();
      stopNotes?.();
      stopNotes = undefined;
      ++exportId;
      exporting.value = false;
      reading.value = false;
      changing.value = false;
      ++historyId;
      ++fileId;
      ++readId;
      for (const stop of off) stop();
    };
  }
  return {
    section, notesModel, languages, transcript, reading, readError, history, historyReady, historyError, changing, fileError, note, question, suggested,
    show, listen, sourceBusy, readHistory, changeFile, sourceAt, exporting, exportFailed, origin, creator,
    async exportStudy(view: CardView) {
      if (!alive || exporting.peek() || view.task) return;
      const request = ++exportId;
      const current = () => alive && request === exportId;
      exporting.value = true;
      exportFailed.value = false;
      try {
        const notes = await readAllCardNotes(api, video, current);
        if (!current()) return;
        if (!notes) { exportFailed.value = true; return; }
        const file = learningExport({
          videoKey: video, title: view.title, author: view.author ?? "", exportedAt: Date.now(),
          analysis: view.analysis, analysisFailures: view.failedRanges ?? [],
          creatorChapters: transcript.peek()?.chapters ?? [],
          officialSummary: view.official?.status === "ok" ? view.official : null, notes,
        }, language());
        if (file) downloadFile(file.fileName, [file.markdown], "text/markdown;charset=utf-8");
        else exportFailed.value = true;
      } catch {
        if (current()) exportFailed.value = true;
      } finally {
        if (current()) exporting.value = false;
      }
    },
    prepareExcerpts() {
      if (visited || !alive || changing.peek() || reading.peek() || transcript.peek()) return;
      visited = true;
      void local();
    },
    showSource(atSec: number) {
      sourceAt.value = atSec;
      show("transcript");
    },
    read(lang?: string) {
      if (!alive || sourceBusy()) return;
      visited = true;
      fileError.value = "";
      return load({ video, mode: "read", ...(lang ? { lang } : {}) });
    },
    takeNote(atSec: number | null, text: string) {
      note.value = { atSec, text, id: ++nextDraft };
      show("notes");
    },
  };
}
export type Reader = ReturnType<typeof createReader>;
