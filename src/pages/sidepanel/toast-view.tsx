// 临时反馈只出现在当前能操作的那一层。沿用同一个计时器，消息换位置时不重复播报。
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { IconButton } from "../shared/ui/button.tsx";
import type { NoticeEntry } from "../shared/ui/notice.ts";
import { Notice } from "../shared/ui/notice.tsx";
import type { Panel, Toast } from "./panel.ts";
import { panelText } from "./text.ts";
import { toastDuration } from "./toast.ts";

const announced = new WeakSet<Toast["clock"]>();

function useFeedback(panel: Panel, active: boolean) {
  const toast = active ? panel.toast.value : null;
  const clock = toast?.clock;
  const moved = useMemo(() => Boolean(clock && announced.has(clock)), [clock]);
  useLayoutEffect(() => {
    if (clock) announced.add(clock);
  }, [clock]);
  return { toast, muted: !active || moved };
}

export function PanelNotice({ panel, lines }: { readonly panel: Panel; readonly lines: readonly (NoticeEntry | null)[] }) {
  const active = !panel.qaOpen.value && !panel.notesOpen.value && panel.qa.explain.value.phase === "idle";
  const { toast, muted } = useFeedback(panel, active);
  return (
    <Notice
      notices={lines}
      muted={muted}
      feedback={toast ? <Message key={toast.id} toast={toast} visible={panel.pageVisible.value} /> : null}
    />
  );
}

export function LayerToast({ panel, shown }: { readonly panel: Panel; readonly shown: boolean }) {
  const { toast, muted } = useFeedback(panel, shown);
  return (
    <span class={toast ? "layer-status" : "sr-only"} role="status" aria-live={muted ? "off" : "polite"} aria-atomic="true">
      {toast ? <Message key={toast.id} toast={toast} visible={panel.pageVisible.value} layer /> : null}
    </span>
  );
}

function Message({ toast, visible, layer = false }: { readonly toast: Toast; readonly visible: boolean; readonly layer?: boolean }) {
  const { text, clock, action } = toast;
  const root = useRef<HTMLSpanElement>(null);
  const body = useRef<HTMLSpanElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [inView, setInView] = useState(false);
  const [scrolls, setScrolls] = useState(false);

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    setHover(node.matches(":hover"));
    const observer = new IntersectionObserver(([entry]) => setInView((entry?.intersectionRatio ?? 0) >= 0.5), { threshold: 0.5 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // 名称和按钮会挤窄正文。超过四行或需要滚动时改为手动关闭，之后变宽也不打断阅读。
  useLayoutEffect(() => {
    const node = body.current;
    if (!node) return;
    const measure = () => {
      if (!node.clientHeight) return;
      const overflow = node.scrollHeight > node.clientHeight + 1;
      setScrolls(overflow);
      const lines = node.scrollHeight / parseFloat(getComputedStyle(node).lineHeight);
      if (overflow || Math.round(lines) > 4 || toastDuration(text, Boolean(action)) === null) clock.keep();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, clock, action]);

  const counting = visible && inView && !hover && !focus;
  useLayoutEffect(() => {
    clock.setCounting(counting);
    return () => clock.setCounting(false);
  }, [clock, counting]);

  // 关闭和「清除偏好」都可能直接移除当前按钮。只有焦点还在消息里才需要归还。
  const invoke = (run: () => void) => {
    const node = root.current;
    if (!node?.isConnected || node.closest("[inert]")) return;
    if (node.contains(document.activeElement)) {
      const dialog = node.closest("dialog[open]");
      const target = before.current;
      if (target?.isConnected && target.closest("dialog[open]") === dialog) target.focus({ preventScroll: true });
      if (node.contains(document.activeElement)) {
        const fallback = dialog
          ? dialog.querySelector<HTMLElement>(".overlay-head .icon-button")
          : node.closest(".panel")?.querySelector<HTMLElement>('.mode[aria-checked="true"], .start-brand .icon-button');
        fallback?.focus({ preventScroll: true });
      }
    }
    run();
  };

  return (
    <span
      ref={root}
      class={layer ? "layer-toast" : "notice"}
      data-id={`toast-${toast.id}`}
      data-tone="accent"
      data-pinned={clock.pinned.value ? "true" : undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocusIn={(event) => {
        const previous = event.relatedTarget;
        if (previous instanceof HTMLElement && !event.currentTarget.contains(previous)) before.current = previous;
        setFocus(true);
      }}
      onFocusOut={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFocus(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        invoke(clock.dismiss);
      }}
    >
      <span class="notice-text" ref={body} tabIndex={scrolls ? 0 : undefined}>{text}</span>
      {action ? <button type="button" class="notice-action" onClick={() => invoke(action.run)}>{action.label}</button> : null}
      <IconButton icon="close" label={panelText().notices.dismiss} onClick={() => invoke(clock.dismiss)} />
    </span>
  );
}
