// 分段用卡片原来的滚动区。打开时暂时换下字幕列表，查询和页码仍留在原组件里。
import { useId, useLayoutEffect, useRef, useState } from "preact/hooks";
import { formatDuration } from "../../core/transcript/seconds.ts";
import type { ChapterView, TranscriptView } from "../../shared/messages/transcript.ts";
import { sharedText } from "../shared/text.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { uiLang } from "../shared/ui-lang.ts";
import { trackLabel } from "../sidepanel/files.ts";
import { evidenceText } from "./evidence-text.ts";
import type { Reader } from "./reader.ts";

interface Props {
  readonly reader: Reader;
  readonly active: boolean;
  readonly onSeek: (seconds: number) => void;
}

function ChapterLinks({ chapters, onSeek }: { readonly chapters: readonly ChapterView[]; readonly onSeek: Props["onSeek"] }) {
  const t = sharedText();
  return (
    <ol class="reader-creator-list" aria-label={evidenceText().creator}>
      {chapters.map(({ start, title }) => {
        const time = formatDuration(start);
        return (
          <li key={start}>
            <button type="button" class="reader-creator-jump" aria-label={t.jumpTo(time) + " " + title.trim()}
              onClick={(event) => { if (event.isTrusted) onSeek(start); }}>
              <span class="stamp">{time}</span>
              <span dir="auto">{title.trim()}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Count({ length }: { readonly length: number }) {
  return <span class="reader-creator-label">{evidenceText().creator} <span>{length}</span></span>;
}

export function useTranscriptEvidence(reader: Reader, view: TranscriptView, active: boolean, onSeek: Props["onSeek"]) {
  const chapters = reader.creator.value;
  const origin = reader.origin.value;
  const t = evidenceText();
  const { transcript } = view;
  // 旧的未确认轨名里带「文字稿」，播放器读到的字幕也可能沿用这个名字，不能拿来判断渠道。
  const name = transcript.fileName || (transcript.ref.kind === "unconfirmed" ? t.unconfirmed :
    origin === "official" ? t.ai : trackLabel(view.video, transcript, uiLang.value));
  const caption = origin ? t[origin] : "";
  const [selected, setSelected] = useState<readonly ChapterView[] | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const restore = useRef<number | null>(null);
  const opened = !!selected && selected === chapters && active && reader.sourceAt.value === null;
  const back = () => setSelected(null);
  useLayoutEffect(() => {
    if (!active || selected && !opened) {
      restore.current = null;
      if (selected) back();
      return;
    }
    const button = toggle.current;
    const body = button?.closest<HTMLElement>(".card-body");
    if (!button || !body || restore.current === null) return;
    body.scrollTop = opened ? 0 : restore.current;
    button.focus({ preventScroll: true });
    if (!opened) restore.current = null;
  }, [active, selected, opened]);

  const row = chapters.length || caption && caption !== name ? (
    <div class="reader-evidence">
      {caption && caption !== name ? (
        <span class="reader-origin"><span class="sr-only">{t.source} </span>{caption}</span>
      ) : null}
      {chapters.length ? (
        <button type="button" class="reader-button reader-creator-open" disabled={reader.sourceBusy()} ref={toggle} onClick={(event) => {
          if (!event.isTrusted || !active) return;
          restore.current = event.currentTarget.closest<HTMLElement>(".card-body")?.scrollTop ?? 0;
          setSelected(chapters);
        }}>
          <Count length={chapters.length} /><Icon name="chevron" size={14} />
        </button>
      ) : null}
    </div>
  ) : null;

  const panel = opened ? (
    <div class="reader-creator" onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      back();
    }}>
      <div class="reader-transcript-head reader-creator-head">
        <button type="button" class="reader-button" ref={toggle} onClick={back}><Icon name="back" size={14} />{t.back}</button>
        <Count length={chapters.length} />
      </div>
      <ChapterLinks chapters={chapters} onSeek={onSeek} />
    </div>
  ) : null;
  return { name, row, panel };
}

/** 失败时仍保留读取、导入和失败说明，在下面就地展开手头已有的分段。 */
export function AvailableChapters({ reader, active, onSeek, prominent }: Props & { readonly prominent: boolean }) {
  const chapters = reader.creator.value;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const t = evidenceText();
  if (!active || !chapters.length) return null;
  return (
    <section class="reader-available" onKeyDown={(event) => {
      if (!open || event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.current?.focus({ preventScroll: true });
    }}>
      <button type="button" class="button reader-creator-open" data-variant={prominent && !open ? "primary" : "text"} ref={button} aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>
        {open ? t.hide : <Count length={chapters.length} />}<Icon name="chevron" size={14} />
      </button>
      <div id={id} hidden={!open}>{open ? <ChapterLinks chapters={chapters} onSeek={onSeek} /> : null}</div>
    </section>
  );
}
