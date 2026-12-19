// 卡片和侧栏共用的视频时间按钮。显示文字可以是一个区间，跳转和读屏始终指向起点。
import type { QaRecord } from "../../../core/notes/records.ts";
import { answerDisplayParts, citationLabel } from "../../../core/qa/citations.ts";
import { formatDuration } from "../../../core/transcript/seconds.ts";
import { sharedText } from "../text.ts";
import { Icon } from "./icon.tsx";

type Seek = (atSec: number) => void;

export function Stamp({ at, onSeek, text, describe }: {
  readonly at: number | null | undefined;
  readonly onSeek: Seek;
  readonly text?: string;
  readonly describe?: (time: string) => string;
}) {
  if (at == null) return null;
  const time = formatDuration(at);
  return (
    <button type="button" class="stamp" aria-label={(describe ?? sharedText().jumpTo)(time)} onClick={() => onSeek(at)}>
      {text === undefined ? <Icon name="play" /> : null}
      {text ?? time}
    </button>
  );
}

/** 只有能回到原文的位置才可点击。让紧跟时间点的句号和它一起换行。 */
export function AnswerText({ entry, onSeek }: { readonly entry: QaRecord; readonly onSeek: Seek }) {
  const clickable = new Set(entry.clickable);
  const parts = answerDisplayParts(entry.answer);
  const content = [];
  for (let index = 0; index < parts.length; index++) {
    const { text, seconds } = parts[index]!;
    if (seconds === undefined || !clickable.has(seconds)) {
      content.push(text);
      continue;
    }
    const next = parts[index + 1]?.text ?? "";
    const punctuation = next.match(/^[。，、；：！？.,;:!?]+/)?.[0] ?? "";
    content.push(
      <span class="answer-reference" key={index}>
        <Stamp at={seconds} onSeek={onSeek} text={citationLabel(text)} />
        {punctuation}
      </span>,
    );
    if (punctuation) {
      content.push(next.slice(punctuation.length));
      index++;
    }
  }
  return <>{content}</>;
}
