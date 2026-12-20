// 手动激活的页签，方向键只移动焦点。翻找入口时不会碰到字幕读取或其他有副作用的动作。
import { useRef } from "preact/hooks";
import { SECTIONS, type Section } from "./reader.ts";
import { readerText } from "./reader-text.ts";

export function ReaderNav({ active, onChange }: { active: Section; onChange: (section: Section) => void }) {
  const tabs = useRef<HTMLDivElement>(null);
  const t = readerText();
  return (
    <div class="reader-nav" ref={tabs} role="tablist" aria-label={t.label}>
      {SECTIONS.map((section, index) => (
        <button
          key={section} type="button" role="tab" id={`tab-${section}`} aria-controls={`pane-${section}`}
          aria-selected={active === section} tabIndex={active === section ? 0 : -1}
          onClick={() => onChange(section)}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const count = SECTIONS.length;
            const next = event.key === "Home" ? 0 : event.key === "End" ? count - 1
              : event.key === "ArrowRight" ? (index + 1) % count : event.key === "ArrowLeft" ? (index + count - 1) % count : null;
            if (next === null) return;
            event.preventDefault();
            tabs.current?.querySelectorAll("button")[next]?.focus({ preventScroll: true });
          }}
        >
          {t.tabs[section]}
        </button>
      ))}
    </div>
  );
}
