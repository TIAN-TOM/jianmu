// 只摘取本页可见的字幕。选区收好后才显示操作，保留浏览器自己的复制和右键菜单。
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { timedLines } from "../../core/transcript/lines.ts";
import { formatDuration } from "../../core/transcript/seconds.ts";
import { NOTE_TEXT_MAX } from "../../shared/messages/notes.ts";
import type { TranscriptView } from "../../shared/messages/transcript.ts";
import { selectedLines } from "../shared/selected-lines.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { explainable } from "../sidepanel/reading.ts";
import type { Reader } from "./reader.ts";
import { readerText } from "./reader-text.ts";

interface Picked {
  readonly text: string;
  readonly atSec: number;
}

const ROW = "[data-line-index]";
const LINE = "[data-caption-text]";
const lineOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(LINE);

function readSelection(view: TranscriptView, startAt: ReturnType<typeof timedLines>["startAt"]): Picked | null {
  const selection = document.getSelection();
  const range = selection?.rangeCount === 1 ? selection.getRangeAt(0) : null;
  const list = document.querySelector("#body-transcript .reader-lines");
  if (!selection || !range || range.collapsed || !list?.contains(range.commonAncestorContainer)) return null;
  const touched = [...list.querySelectorAll(LINE)].filter((node) => range.intersectsNode(node));
  const first = lineOf(range.startContainer) ?? touched[0];
  const last = lineOf(range.endContainer) ?? touched.at(-1);
  if (!first || !last) return null;
  const part = selectedLines(selection, range, first, last, () => "", ROW, LINE);
  const index = part.start?.closest<HTMLElement>(ROW)?.dataset.lineIndex;
  const segment = view.transcript.segments[Number(index)];
  const text = part.text.trim();
  if (!segment || !text) return null;
  let atSec = segment.start;
  // 译文、整理版和原文的字数不同。只有能对上原文的选区才使用行内时间。
  if (part.start === first && first.contains(range.startContainer) && first.textContent === segment.text) {
    const prefix = range.cloneRange();
    prefix.setStart(first, 0);
    prefix.setEnd(range.startContainer, range.startOffset);
    const offset = prefix.toString().length;
    const next = segment.text.slice(offset).search(/\S/);
    if (next >= 0) atSec = startAt(segment, offset + next);
  }
  return { text, atSec: Math.floor(atSec) };
}

export function CaptionActions({ reader, onNote, onAsk }: {
  reader: Reader;
  onNote: (at: number, text: string) => void;
  onAsk: (text: string) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const view = reader.transcript.value;
  const mode = reader.languages.mode.value;
  const busy = reader.reading.value || reader.changing.value;

  useLayoutEffect(() => {
    setPicked(null);
    if (!view || busy) return;
    let pending = 0;
    let dragging = false;
    let timing: ReturnType<typeof timedLines> | undefined;
    const update = () => {
      cancelAnimationFrame(pending);
      if (dragging || group.current?.contains(document.activeElement)) return;
      pending = requestAnimationFrame(() => {
        if (group.current?.contains(document.activeElement)) return;
        if (document.getSelection()?.isCollapsed !== false) return setPicked(null);
        timing ??= timedLines(view.transcript.segments, view.transcript.cues);
        setPicked(readSelection(view, timing.startAt));
      });
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || (event.target instanceof Node && group.current?.contains(event.target))) return;
      dragging = true;
      cancelAnimationFrame(pending);
    };
    const up = () => { if (dragging) { dragging = false; update(); } };
    const clear = () => { dragging = false; cancelAnimationFrame(pending); setPicked(null); };
    const key = (event: KeyboardEvent) => {
      if (!group.current || event.defaultPrevented || event.isComposing) return;
      if (event.key === "Tab" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey &&
          (document.activeElement === document.body || document.activeElement?.closest("#body-transcript")) &&
          !document.getSelection()?.isCollapsed) {
        event.preventDefault();
        group.current.querySelector("button")?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (group.current.contains(document.activeElement)) document.getElementById("body-transcript")?.focus({ preventScroll: true });
      clear();
    };
    document.addEventListener("selectionchange", update);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", clear);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", clear);
    return () => {
      cancelAnimationFrame(pending);
      document.removeEventListener("selectionchange", update);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", clear);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", clear);
    };
  }, [view, busy, mode]);

  if (!view || busy || !picked) return null;
  const t = readerText();
  return (
    <div class="reader-selection" role="group" aria-label={t.selection} ref={group}
      onMouseDown={(event) => { if (event.button === 0) event.preventDefault(); }}>
      <span class="reader-selection-time" role="status">{formatDuration(picked.atSec)}</span>
      {explainable(picked.text) ? (
        <button type="button" class="reader-button" title={t.explainHint} onClick={() => onAsk(picked.text)}>
          <Icon name="message" />{t.explain}
        </button>
      ) : null}
      {picked.text.length <= NOTE_TEXT_MAX ? (
        <button type="button" class="reader-button" title={t.draftHint} onClick={() => onNote(picked.atSec, picked.text)}>
          <Icon name="note" />{t.save}
        </button>
      ) : <span role="status">{t.noteLimit(NOTE_TEXT_MAX)}</span>}
      <button type="button" class="reader-button" aria-label={t.dismiss} onClick={() => {
        setPicked(null);
        document.getElementById("body-transcript")?.focus({ preventScroll: true });
      }}><Icon name="close" /></button>
    </div>
  );
}
