import type { ReadingTime } from "../../sidepanel/reading-time.ts";
import { readingText } from "../reading-text.ts";
import { Icon } from "./icon.tsx";

export function ReadingPicker({ time, choose }: { readonly time: ReadingTime; readonly choose: (seconds: ReadingTime) => void }) {
  const t = readingText();
  const options = [[30, t.shortRead], [180, t.mediumRead], [600, t.deepRead], [0, t.fullRead]] as const;
  return (
    <div class="reading-time" role="group" aria-label={t.readingTime} title={t.timingHint}>
      <span class="reading-label"><Icon name="task" />{t.readingTime}</span>
      <div class="reading-options">
        {options.map(([seconds, label]) => (
          <button type="button" key={seconds} aria-pressed={seconds === time} onClick={() => choose(seconds)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
