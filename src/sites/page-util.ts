// 两站页面共用的等待和监听。只读页面，不插节点，不发请求。
import { repeat } from "../core/concurrency.ts";
import { videoKey, type VideoRef } from "../core/video-ref.ts";
import type { SitePage } from "./page-types.ts";

export interface PageDeps {
  document: Document;
  location: Pick<Location, "href">;
  sleep?: typeof waitFor;
  every?: typeof repeat;
  observeAttribute?: typeof watchAttribute;
}

const RECHECK_MS = 800;

/** 等 ms 毫秒；中止时拒绝。 */
export function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** 元素的这个属性变了就调，返回停止函数；没有 MutationObserver 时什么也不做。 */
export function watchAttribute(element: Element, name: string, run: () => void): () => void {
  if (typeof MutationObserver !== "function") return () => undefined;
  const observer = new MutationObserver(run);
  observer.observe(element, { attributes: true, attributeFilter: [name] });
  return () => observer.disconnect();
}

/** 视频引用的键；没有视频时是 null。 */
export const keyOf = (ref: VideoRef | null): string | null => (ref ? videoKey(ref) : null);

/** 地址变化只按视频身份通知。隐藏时暂停轮询，站内跳转事件仍即时生效。 */
export function videoWatcher({ document, every = repeat }: PageDeps, currentRef: SitePage["currentRef"], navigated?: string): SitePage["onVideoChange"] {
  return (cb) => {
    let last = keyOf(currentRef());
    const check = (): void => {
      const ref = currentRef();
      const key = keyOf(ref);
      if (key === last) return;
      last = key;
      cb(ref);
    };
    const whenVisible = (): void => {
      if (!document.hidden) check();
    };
    const stop = every(RECHECK_MS, whenVisible);
    if (navigated) document.addEventListener(navigated, check);
    document.addEventListener("visibilitychange", whenVisible);
    return () => {
      stop();
      if (navigated) document.removeEventListener(navigated, check);
      document.removeEventListener("visibilitychange", whenVisible);
    };
  };
}

interface Controls {
  selector: string;
  attribute: string;
  visible(player: Element): boolean | null;
  reportInitialUnknown?: boolean;
}

/** 定时重认播放器，换了节点就改听新节点。属性变化和轮询都只通知变化的信号。 */
export function controlsWatcher(
  { document, every = repeat, observeAttribute = watchAttribute }: PageDeps,
  controls: Controls,
): NonNullable<SitePage["watchControls"]> {
  return (cb) => {
    let player: Element | null = null;
    let unobserve: (() => void) | undefined;
    let last: boolean | null | undefined = controls.reportInitialUnknown ? undefined : null;
    const read = (): void => {
      const visible = player ? controls.visible(player) : null;
      if (visible === last) return;
      last = visible;
      cb(visible);
    };
    const attach = (): void => {
      const found = document.querySelector(controls.selector);
      if (found !== player) {
        unobserve?.();
        player = found;
        unobserve = found ? observeAttribute(found, controls.attribute, read) : undefined;
      }
      read();
    };
    attach();
    const stop = every(RECHECK_MS, attach);
    return () => {
      stop();
      unobserve?.();
    };
  };
}
