// 卡片正文只滚一层。内容确实放不下时才收住滚动，短卡片、收起的一行不影响翻网页。
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { Icon } from "../shared/ui/icon.tsx";
import { cardText } from "./text.ts";

const reachedEnd = (node: HTMLElement): boolean => node.scrollTop > 0 && node.scrollHeight - node.clientHeight - node.scrollTop <= 1;

export function ScrollBody({ children, id = "card-body", label }: {
  readonly children: ComponentChildren; readonly id?: string; readonly label?: string;
}) {
  const body = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const [atEnd, setAtEnd] = useState(false);
  useLayoutEffect(() => {
    const node = body.current;
    const content = flow.current;
    if (!node || !content) return;
    // 结束提示不参与溢出计算。字体、宽度、评分、问答或章节变化时，短内容能重新放开外层滚动。
    const measure = (): void => {
      const style = getComputedStyle(node);
      const space = node.clientHeight - parseFloat(style.paddingBlockStart) - parseFloat(style.paddingBlockEnd);
      const long = node.clientHeight > 0 && content.getBoundingClientRect().height > space + 1;
      setScrollable(long);
      setAtEnd(long && reachedEnd(node));
    };
    // 初次测量也交给观察器。收放过渡中正文分到的高度还在变，不能随提示显隐同步重测。
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const t = cardText();
  return (
    <div
      class="card-body" id={id} ref={body}
      data-scrollable={scrollable ? "" : undefined} data-end={atEnd ? "" : undefined}
      tabIndex={scrollable ? 0 : -1} role="region" aria-label={label ?? t.title}
      onScroll={(event) => {
        const node = event.currentTarget;
        setAtEnd(scrollable && reachedEnd(node));
      }}
    >
      <div class="card-flow" ref={flow}>{children}</div>
      {scrollable ? (
        <div class="card-end-slot">
          <div class="card-end" title={t.scrollPage}>
            <span>{t.reachedEnd}</span>
            <button type="button" onClick={() => {
              const node = body.current;
              if (!node) return;
              node.scrollTop = 0;
              node.focus({ preventScroll: true });
            }}>
              <Icon name="chevron" />{t.backToTop}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
