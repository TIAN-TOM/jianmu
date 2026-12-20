// 查看字幕不会自动操作视频页。查本机、手动读取、导入及失效处理见 reader.ts。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { describe } from "../../core/errors.ts";
import { splitMatches } from "../../core/highlight.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import type { TranscriptSegment } from "../../core/transcript/segment.ts";
import { parseVideoKey } from "../../core/video-ref.ts";
import type { TranscriptMode, TranscriptView } from "../../shared/messages/transcript.ts";
import { captionsInPage } from "../../sites/rules.ts";
import { downloadFile } from "../shared/download.ts";
import { sharedText } from "../shared/text.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { uiLang } from "../shared/ui-lang.ts";
import { activeIndex, copyTextOf, srtOf, transcriptRows } from "../sidepanel/reading.ts";
import { safeFileName, trackLabel } from "../sidepanel/files.ts";
import { LanguageBar, LanguagePicker, type LanguageSetup } from "./language-bar.tsx";
import { languageText } from "./language-text.ts";
import type { Lines as ResultLines } from "./languages.ts";
import type { VideoDetails } from "./import-preview.ts";
import { ImportReview } from "./import-review.tsx";
import { importText } from "./import-text.ts";
import { readerText } from "./reader-text.ts";
import type { Reader, ReaderSource } from "./reader.ts";
import { cardText } from "./text.ts";
import { AvailableChapters, useTranscriptEvidence } from "./transcript-evidence.tsx";
import { evidenceText } from "./evidence-text.ts";

// 长视频只挂当前这一页。搜索、导出和播放位置都使用完整列表。
const PAGE_SIZE = 80;

interface Props extends LanguageSetup {
  readonly reader: Reader;
  readonly card: VideoDetails;
  readonly source: ReaderSource;
  readonly active: boolean;
  readonly onSeek: (at: number) => void;
  readonly onAsk: (text: string) => void;
  readonly onNote: (at: number, text: string) => void;
}

function usePlayhead(source: ReaderSource, segments: readonly TranscriptSegment[], active: boolean) {
  const [index, setIndex] = useState(-1);
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      if (document.visibilityState === "visible") {
        const at = await source.position().catch(() => null);
        if (stopped) return;
        setIndex(activeIndex(segments, at));
      }
      if (!stopped) timer = setTimeout(read, 850);
    };
    void read();
    return () => { stopped = true; clearTimeout(timer); };
  }, [source, segments, active]);
  return index;
}

function ImportButton({ reader, card, onPick }: Pick<Props, "reader" | "card"> & { onPick?: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const t = readerText();
  const label = reader.transcript.value?.transcript.fileName ? importText().choose : t.importFile;
  return (
    <>
      <button type="button" class="reader-button reader-import-button" title={t.importHint} disabled={reader.sourceBusy()}
        onClick={(event) => { if (event.isTrusted) file.current?.click(); }}>
        <Icon name="upload" />{label}
      </button>
      <input type="file" ref={file} hidden accept=".srt,.vtt" aria-label={label} onChange={(event) => {
        const picked = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (event.isTrusted && picked) {
          onPick?.();
          void reader.changeFile(picked, card);
        }
      }} />
    </>
  );
}

interface Shown {
  readonly mode: TranscriptMode;
  readonly translated: ResultLines;
  readonly tidied: ResultLines;
}

function FileTools({ reader, card, view, onCopy, shown }: Pick<Props, "reader" | "card"> & { view: TranscriptView; shown: Shown; onCopy: (text: string) => void }) {
  const t = readerText();
  const [confirm, setConfirm] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const { transcript, info, video } = view;
  const { segments, cues } = transcript;
  const filesLabel = transcript.fileName ? languageText().imported : languageText().files;
  const close = () => { if (menu.current) menu.current.open = false; };
  return (
    <details class="reader-file-tools" ref={menu} onToggle={(event) => { if (!event.currentTarget.open) setConfirm(false); }}>
      <summary aria-label={filesLabel} title={filesLabel}><Icon name="files" /></summary>
      <div class="reader-file-actions">
        <button type="button" class="reader-button" onClick={(event) => { if (!event.isTrusted) return; close(); onCopy(copyTextOf(segments, shown.mode, shown.translated, shown.tidied)); }}>
          <Icon name="copy" />{t.copyAll}
        </button>
        <button type="button" class="reader-button" onClick={(event) => {
          if (!event.isTrusted) return;
          downloadFile(`${safeFileName(info.title, video)}.srt`, [srtOf(segments, cues, info.durationSec, shown.mode, shown.translated, shown.tidied)], "text/plain;charset=utf-8");
          close();
        }}><Icon name="download" />{t.srt}</button>
        {!confirm ? <ImportButton reader={reader} card={card} onPick={close} /> : null}
        {transcript.fileName ? (
          confirm ? (
            <div class="reader-confirm">
              <p>{t.confirmRemove}</p>
              <button type="button" class="reader-button" onClick={() => setConfirm(false)}>{cardText().cancel}</button>
              <button type="button" class="reader-button" disabled={reader.sourceBusy()} onClick={(event) => {
                if (event.isTrusted && reader.transcript.peek() === view) void reader.changeFile(null);
              }}>{t.remove}</button>
            </div>
          ) : <button type="button" class="reader-button" disabled={reader.sourceBusy()} onClick={() => setConfirm(true)}>{t.removeImport}</button>
        ) : null}
      </div>
    </details>
  );
}

function marked(text: string, query: string) {
  return query ? splitMatches(text, query).map((part, key) => part.hit ? <mark key={key}>{part.text}</mark> : part.text) : text;
}

function Lines({ reader, card, view, source, active, onSeek, onAsk, onNote, ready, setup, openSettings }: Props & { view: TranscriptView }) {
  const t = readerText();
  const { transcript, tracks, video } = view;
  const { segments } = transcript;
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [tools, setTools] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");
  const manualBox = useRef<HTMLTextAreaElement>(null);
  const copying = useRef(0);
  const [follow, setFollow] = useState(true);
  const list = useRef<HTMLOListElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const current = usePlayhead(source, segments, active);
  const evidence = useTranscriptEvidence(reader, view, active, onSeek);
  const browsing = evidence.panel !== null;
  const requested = reader.sourceAt.value;
  const [located, setLocated] = useState(-1);
  const needle = query.trim();
  const languages = reader.languages;
  const display = languages.mode.value;
  const mode = display === "tidy" ? "original" : display;
  const translated = languages.translate.lines.value;
  const tidied = languages.tidy.lines.value;
  const shown = { mode, translated, tidied: display === "tidy" ? tidied : {} };
  const busy = reader.reading.value || reader.changing.value;
  const found = useMemo(() => transcriptRows(segments, mode, translated, tidied, display === "tidy", needle),
    [segments, mode, display, translated, tidied, needle]);
  const total = Math.ceil(found.length / PAGE_SIZE);
  const part = follow && !needle && current >= 0 ? Math.floor(current / PAGE_SIZE) : Math.min(page, Math.max(0, total - 1));
  const rows = found.slice(part * PAGE_SIZE, (part + 1) * PAGE_SIZE);
  const ref = parseVideoKey(video);
  const switchable = tracks.length > 1 && !transcript.fileName && ref && !captionsInPage(ref.platform);
  const scrollStart = () => {
    const body = list.current?.closest<HTMLElement>(".card-body");
    if (body) body.scrollTop = 0;
  };
  const browse = () => {
    setLocated(-1);
    if (follow) { setPage(part); setFollow(false); }
  };
  const changePage = (number: number) => {
    setTools(null);
    setFollow(false);
    setLocated(-1);
    setPage(number);
    scrollStart();
  };
  useLayoutEffect(() => {
    if (!active || requested === null) return;
    const index = Math.max(0, activeIndex(segments, requested));
    setQuery("");
    setFollow(false);
    setPage(Math.floor(index / PAGE_SIZE));
    setTools(null);
    setLocated(index);
    reader.sourceAt.value = null;
  }, [active, requested, segments]);
  useLayoutEffect(() => {
    if (!active || located < 0 || needle) return;
    const row = list.current?.querySelector<HTMLElement>("[data-located]");
    const body = list.current?.closest<HTMLElement>(".card-body");
    if (row && body) body.scrollTop += row.getBoundingClientRect().top - body.getBoundingClientRect().top - (toolbar.current?.offsetHeight ?? 0) - 8;
  }, [active, located, part, needle]);
  useLayoutEffect(() => {
    if (!active || browsing || !follow || current < 0 || needle) return;
    const row = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const body = list.current?.closest<HTMLElement>(".card-body");
    if (!row || !body) return;
    const bounds = body.getBoundingClientRect();
    const area = row.getBoundingClientRect();
    const top = bounds.top + (toolbar.current?.offsetHeight ?? 0);
    if (area.top < top || area.bottom > bounds.bottom) {
      body.scrollTop += area.top - top - Math.max(0, (bounds.bottom - top - area.height) / 3);
    }
  }, [active, browsing, follow, current, needle, display, translated, tidied]);
  useEffect(() => {
    if (!active || browsing) return;
    const node = list.current?.closest<HTMLElement>(".card-body");
    if (!node) return;
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest("input, textarea, select")) return;
      if (event.key === "PageDown" || event.key === "PageUp" || event.key === "Home" || event.key === "End" || event.key.startsWith("Arrow")) browse();
    };
    const scroll = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest(".reader-transcript-head")) browse();
    };
    node.addEventListener("wheel", scroll, { passive: true });
    node.addEventListener("touchstart", scroll, { passive: true });
    node.addEventListener("keydown", key);
    return () => {
      node.removeEventListener("wheel", scroll);
      node.removeEventListener("touchstart", scroll);
      node.removeEventListener("keydown", key);
    };
  }, [active, browsing, follow, part]);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 3200);
    return () => clearTimeout(timer);
  }, [copied]);
  useLayoutEffect(() => {
    if (!active) {
      ++copying.current;
      setManual("");
    } else if (manual && manualBox.current) {
      manualBox.current.focus({ preventScroll: true });
      manualBox.current.select();
    }
  }, [manual, active]);
  const copy = async (text: string) => {
    const ticket = ++copying.current;
    setManual("");
    setCopied("");
    // 站点可以禁用写入。只在卡片内部选中文字，不交给外层网页，也不读取剪贴板。
    const policy = (document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } }).featurePolicy;
    try {
      if (!navigator.clipboard || policy?.allowsFeature("clipboard-write") === false) throw new Error();
      await navigator.clipboard.writeText(text);
      if (ticket === copying.current) setCopied(t.copied);
    } catch {
      if (ticket === copying.current) setManual(text);
    }
  };
  if (evidence.panel) return evidence.panel;
  return (
    <>
      <div class="reader-transcript-head" ref={toolbar}>
        <div class="reader-source">
          {switchable ? (
            <select class="reader-track" aria-label={t.track} value={transcript.trackId} disabled={reader.sourceBusy()}
              onChange={(event) => {
                const track = tracks.find((item) => item.trackId === event.currentTarget.value);
                if (track && event.isTrusted) void reader.read(track.lang);
              }}>
              {!tracks.some((item) => item.trackId === transcript.trackId) ? <option value={transcript.trackId}>{evidence.name}</option> : null}
              {tracks.map((track) => <option key={track.trackId} value={track.trackId}>{trackLabel(video, track, uiLang.value)}</option>)}
            </select>
          ) : <span class="reader-source-name">{evidence.name}</span>}
          <button class="reader-button follow-line" type="button" aria-label={t.follow} title={t.follow} aria-pressed={follow && !needle} onClick={() => {
              if (current < 0) { setCopied(t.positionUnknown); return; }
              setTools(null); setQuery(""); setLocated(-1); setFollow(true); setPage(Math.floor(current / PAGE_SIZE));
          }}><Icon name="target" /></button>
          <FileTools reader={reader} card={card} view={view} onCopy={copy} shown={shown} />
        </div>
        {evidence.row}
        <div class="reader-filter">
          <div class="reader-search" role="search">
            <Icon name="search" />
            <input type="search" aria-label={t.search} placeholder={languageText().find} value={query} autoComplete="off"
              onInput={(event) => { setQuery(event.currentTarget.value); changePage(0); }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.isComposing && query) {
                  event.preventDefault(); event.stopPropagation(); setQuery(""); changePage(0);
                }
              }} />
          </div>
          <LanguagePicker model={languages} busy={busy} onChoose={() => {
            setManual(""); setCopied(""); setTools(null);
            const menu = toolbar.current?.querySelector("details");
            if (menu) menu.open = false;
          }} />
        </div>
        {needle ? <span class="reader-matches" role="status">{t.results(found.length)}</span> : null}
        <LanguageBar model={languages} active={active} at={segments[current]?.start} busy={busy}
          ready={ready} setup={setup} openSettings={openSettings} />
        {copied ? <p class="reader-feedback" role="status">{copied}</p> : null}
        {manual ? (
          <div class="reader-manual">
            <p role="status">{t.copyFailed}</p>
            <textarea ref={manualBox} readOnly rows={2} value={manual} aria-label={t.copyAll} />
            <button type="button" class="reader-button" onClick={() => setManual("")}>{t.dismiss}</button>
          </div>
        ) : null}
      </div>
      {view.subtitleMismatch ? <p class="card-note" role="alert">{t.timeline}</p> : null}
      {view.refreshMismatched ? <p class="card-note" role="status">{t.originalKept}</p> : null}
      {needle && found.length === 0 ? <p class="card-note">{t.noMatches}</p> : null}
      <ol class="reader-lines" ref={list}>
        {rows.map(({ segment, index, main, sub, extra }) => {
          const text = [main, sub, ...extra].filter(Boolean).join("\n");
          const time = formatDuration(segment.start);
          const open = tools === segment.id;
          return (
            <li key={segment.id} data-line-index={index} data-located={segment === segments[located] ? "" : undefined} aria-current={segment === segments[current] ? "true" : undefined}>
              <button type="button" class="reader-time" aria-label={sharedText().jumpTo(time)} onClick={() => onSeek(segment.start)}>{time}</button>
              <span class="reader-line" onPointerDown={browse}>
                <span data-caption-text="">{marked(main, needle)}</span>
                {sub && <span data-caption-text="" class="reader-line-extra">{marked(sub, needle)}</span>}
                {extra.map((line) => <span data-caption-text="" class="reader-line-extra" key={line}>{marked(line, needle)}</span>)}
              </span>
              <button type="button" class="reader-dot" aria-expanded={open} aria-label={`${t.tools} ${time}`} title={t.tools}
                onClick={() => { browse(); setTools(open ? null : segment.id); }}>
                <Icon name="chevron" />
              </button>
              {open ? (
                <div class="reader-line-actions">
                  <button type="button" class="reader-button" aria-label={t.copyLine(time)} onClick={(event) => { if (event.isTrusted) void copy(text); }}><Icon name="copy" />{t.copy}</button>
                  <button type="button" class="reader-button" aria-label={t.askLine(time)} onClick={() => onAsk(text)}><Icon name="message" />{t.ask}</button>
                  <button type="button" class="reader-button" aria-label={t.saveLine(time)} onClick={() => onNote(segment.start, text)}><Icon name="note" />{t.save}</button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {total > 1 ? (
        <div class="reader-pages">
          <button class="reader-button" type="button" disabled={part === 0} onClick={() => changePage(part - 1)}>{t.previous}</button>
          <span>{t.page(part + 1, total)}</span>
          <button class="reader-button" type="button" disabled={part >= total - 1} onClick={() => changePage(part + 1)}>{t.next}</button>
        </div>
      ) : null}
    </>
  );
}

export function TranscriptPane(props: Props) {
  const { reader } = props;
  const t = readerText();
  const view = reader.transcript.value;
  const error = reader.readError.value;
  const hasAlternative = error?.code === "NO_CAPTIONS" && reader.creator.value.length > 0;
  // 仅核对本机时，分段列表里的焦点和展开状态仍然有效。
  const keepingChapters = !view && !!error && reader.creator.value.length > 0;
  const busy = (reader.reading.value && !keepingChapters) || reader.changing.value;
  const preview = reader.importPreview.value;
  const fileError = reader.fileError.value;
  const canceled = useRef(false);
  useLayoutEffect(() => () => reader.cancelImport(), [reader]);
  useLayoutEffect(() => {
    if (!fileError || !props.active) return;
    const body = document.getElementById("body-transcript");
    if (body) body.scrollTop = 0;
  }, [fileError, props.active]);
  useLayoutEffect(() => {
    if (preview || !canceled.current) return;
    canceled.current = false;
    if (props.active) document.querySelector<HTMLElement>("#pane-transcript .reader-file-tools summary, #pane-transcript .reader-empty .reader-import-button")?.focus({ preventScroll: true });
  }, [preview, props.active]);
  return (
    <>
      {preview ? <ImportReview preview={preview} onConfirm={reader.confirmImport}
        onCancel={() => { canceled.current = true; reader.cancelImport(); }} /> : null}
      <div class="reader-transcript-content" hidden={!!preview}>
        {busy ? <p class="card-note" role="status">{t.reading}</p> : null}
        {hasAlternative ? <p class="card-note reader-source-note" role="status">{evidenceText().missing}</p> :
          error ? <p class="card-status" data-tone="error" role="alert">{describe(error.code, error.detail, uiLang.value)}</p> : null}
        {fileError ? <p class="card-status" data-tone="error" role="alert">{fileError}</p> : null}
        {view ? <Lines key={view.transcript.importId ?? view.transcript.ref.fingerprint} view={view} {...props} active={props.active && !preview} /> : !busy ? (
          <div class="reader-empty">
            {!error ? <p>{t.readHint}</p> : null}
            <AvailableChapters reader={reader} active={props.active && !preview} onSeek={props.onSeek} prominent={hasAlternative} />
            <div class="reader-row">
              <button class="button" data-variant={hasAlternative ? "text" : "primary"} type="button" id="read-subtitles" disabled={reader.reading.value} onClick={(event) => {
                if (event.isTrusted) void reader.read();
              }}>{t.load}</button>
              <ImportButton reader={reader} card={props.card} />
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
