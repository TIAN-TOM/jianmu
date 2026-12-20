// 不打开弹窗。查看和取消都在字幕页签内完成，文件名、视频标题始终作为纯文本显示。
import { useLayoutEffect, useRef } from "preact/hooks";
import { formatDuration } from "../../core/transcript/seconds.ts";
import type { ImportPreview } from "./import-preview.ts";
import { importText } from "./import-text.ts";
import { cardText } from "./text.ts";

interface Props {
  readonly preview: ImportPreview;
  readonly onCancel: () => void;
  readonly onConfirm: (shown: ImportPreview) => void;
}

const times = ({ start, end }: ImportPreview["range"]) => formatDuration(start) + "–" + formatDuration(end);

function Name({ text }: { text: string }) {
  // 集号可能在任何位置。常规名称换行显示，特别长的可以用鼠标或键盘展开核对。
  const chars = Array.from(text);
  if (chars.length <= 40) return <bdi class="reader-import-name">{text}</bdi>;
  return (
    <details class="reader-import-long">
      <summary aria-label={text} title={text}>
        <bdi class="reader-import-name" title={text}>
          <span>{chars.slice(0, 10).join("")}…{chars.slice(-8).join("")}</span>
          <span>{text}</span>
        </bdi>
      </summary>
    </details>
  );
}

export function ImportReview({ preview, onCancel, onConfirm }: Props) {
  const t = importText();
  const cancel = useRef<HTMLButtonElement>(null);
  const { previous, name, title, range, mismatch, part, duration } = preview;
  const confirm = previous ? (mismatch ? t.replaceAnyway : t.replace) : t.add;
  useLayoutEffect(() => {
    const body = cancel.current?.closest<HTMLElement>(".card-body");
    if (body) body.scrollTop = 0;
    cancel.current?.focus({ preventScroll: true });
  }, [preview]);
  return (
    <section class="reader-import-review" role="group" aria-labelledby="import-review-title" onKeyDown={(event) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }}>
      <h3 id="import-review-title">{previous ? t.replaceTitle : t.checkTitle}</h3>
      <div class="reader-import-main" id="import-review-info">
        {mismatch ? <p class="reader-import-warning">{t[mismatch]}</p> : null}
        <dl>
          {part || title ? <><dt>{t.video}</dt><dd class="reader-import-title" title={title}>{part ? <span>P{part} </span> : null}{title}</dd></> : null}
          <dt>{t.duration}</dt><dd>{duration > 0 ? formatDuration(duration) : t.unknown}</dd>
          {previous ? <>
            <dt>{t.previous}</dt><dd><Name text={previous.name} /><small>{times(previous.range)}</small></dd>
            <dt>{t.next}</dt><dd><Name text={name} /><small>{times(range)}</small></dd>
          </> : <>
            <dt>{t.selected}</dt><dd><Name text={name} /></dd>
            <dt>{t.range}</dt><dd>{times(range)}</dd>
          </>}
        </dl>
        {previous ? <p class="reader-hint">{t.original}</p> : null}
      </div>
      <div class="reader-row">
        <button ref={cancel} type="button" class="reader-button" aria-describedby="import-review-info" onClick={onCancel}>{cardText().cancel}</button>
        <button type="button" class="button" data-variant="primary"
          onClick={(event) => { if (event.isTrusted) onConfirm(preview); }}>{confirm}</button>
      </div>
    </section>
  );
}
