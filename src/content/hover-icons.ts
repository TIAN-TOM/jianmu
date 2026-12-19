// 播放器右上角的悬停图标：笔记和解释当前画面（构建开关打开时）竖着排，矮播放器上并排。平时藏着，
// 播放器的控制栏露出来时才露（什么时候露见 reveal.ts），只有图标没有字，结果在图标旁边闪一句。
// 挂在不直接包着视频的那一层，只认鼠标真点在图标上的点击，点的时候再核对一次没被页面改成透明、挪走、铺满、藏起来。
// 被劫持的页面能用 !important 的样式表盖过内联样式，也能把焦点挪到图标上、等用户按空格或回车：
// 这些在点击时尽量拦，图标背后的操作会花用户的额度（解释当前画面还会把画面发出去）。样子核对是尽力而为：
// 盖一层不接收点击的诱饵、改播放器祖先的样子、只在鼠标移上去时才显形，这几种拦不干净，兜底的是后台的限频。
// 鼠标移上去和闪提示时用设置里的主题色，不跟扩展页面的明暗走。小窗时让开，见 mini-player.ts。
import type { OutputLang } from "../core/output-lang.ts";
import { INJECTED } from "../shared/names.ts";
import { buttonFlow, BUTTON_GAP, BUTTON_SIZE, ICON_SIZE, keepsLook, OVERLAY_INSET, placedAsInjected, pointedAt, type Box, type Look } from "./click-guard.ts";
import { createReveal } from "./reveal.ts";
import { contentText } from "./text.ts";

// 各套主题的标志色和亮起来时标志色上面的字色，和设置里的主题表一致（单元测试核对）。
// 不导入设置模块：它会把整套设置规则带进每个播放页。
interface Swatch {
  readonly fill: string;
  readonly ink: string;
}
const DEFAULT_SWATCH: Swatch = { fill: "#0969da", ink: "#ffffff" };
export const ACCENT_SWATCHES: Readonly<Record<string, Swatch>> = {
  timecode: { fill: "#d3382c", ink: "#ffffff" },
  marker: DEFAULT_SWATCH,
  band: { fill: "#4c4f69", ink: "#eff1f5" },
  pinkblue: { fill: "#ad1c5b", ink: "#ffffff" },
  redblack: { fill: "#ff0033", ink: "#0f0f0f" },
};
const swatchOf = (theme: unknown): Swatch => (typeof theme === "string" && Object.hasOwn(ACCENT_SWATCHES, theme) ? ACCENT_SWATCHES[theme] : undefined) ?? DEFAULT_SWATCH;

/** 笔记图标中文的悬停提示。 */
export const NOTE_TITLE = contentText("zh").noteTitle;
const FLASH_MS = 1800;

// 防点击劫持核对的那几项在内联样式里钉死，点击时和下面的常量比：页面不带 !important 的通用规则改不动它们，
// 带 !important 改了就对不上。不拿注入时记下的样子当基线：页面能在注入前就把样式表放好。
const PINNED = "opacity:1;filter:none;clip-path:none;mask-image:none;transform:none;translate:none;scale:none;rotate:none;zoom:1;mix-blend-mode:normal;margin:0;";
// 提示向左展开，让图标留在原处。
const BUTTON_BASE = `display:inline-flex;flex-direction:row-reverse;align-items:center;justify-content:center;gap:6px;box-sizing:border-box;min-width:${BUTTON_SIZE}px;height:${BUTTON_SIZE}px;
  padding:0 8px;border:none;border-radius:16px;cursor:pointer;font:500 13px/1.25 system-ui,sans-serif;
  white-space:nowrap;position:static;visibility:inherit;pointer-events:auto;${PINNED}`;
const REST_BACKGROUND = "rgba(0,0,0,.58)";
// 只有按钮接收点击。图标之间和提示旁边的留白让给播放器。
const overlayStyle = (top: number): string => `position:absolute;top:${top}px;right:${OVERLAY_INSET}px;z-index:9999;display:flex;direction:ltr;flex-direction:column;align-items:flex-end;gap:${BUTTON_GAP}px;
  visibility:hidden;pointer-events:none;${PINNED}`;

const SVG_NS = "http://www.w3.org/2000/svg";

/** 一个图标：节点标识、悬停提示、16×16 的线条图形。 */
export interface IconSpec {
  readonly id: string;
  readonly labelClass: string;
  readonly title: string;
  readonly paths: readonly string[];
}

export const NOTE_ICON: IconSpec = {
  id: INJECTED.noteButton,
  labelClass: INJECTED.noteLabel,
  title: NOTE_TITLE,
  paths: ["M8.6 2.4H4.1c-.6 0-1.1.5-1.1 1.1v8.9c0 .6.5 1.1 1.1 1.1h6.2c.6 0 1.1-.5 1.1-1.1V7.9", "M11.2 2.2a1.4 1.4 0 0 1 2 2L9.1 8.3l-2.5.5.5-2.5Z"],
};

/** 按界面语言写悬停提示的笔记图标。 */
export const noteIcon = (lang: OutputLang): IconSpec => ({ ...NOTE_ICON, title: contentText(lang).noteTitle });

export interface HoverIconEntry {
  readonly spec: IconSpec;
  readonly onPress: () => void;
}

export interface HoverIcon {
  /** 在图标旁边闪一句提示，闪着的时候浮层一直露着；ms 为 0 时一直挂着，直到下一次提示。 */
  readonly flash: (text: string, ms?: number) => void;
  readonly setTitle: (title: string) => void;
}

export interface HoverIconsDeps {
  readonly document: Document;
  /** 挂浮层的那一层，没有时这一轮不挂。 */
  readonly anchor: () => Element | null;
  /** 从上往下的顺序。 */
  readonly icons: readonly HoverIconEntry[];
  /** 浮层离挂载点上沿的距离；页面自己在右上角放了按钮时往下让开，不给时和离右边一样。 */
  readonly top?: number | undefined;
}

export interface HoverIcons {
  /** 定时自查时调：被页面重渲染摘掉了就补回去。 */
  readonly ensure: () => void;
  readonly overlay: () => HTMLElement | null;
  readonly setAccent: (theme: unknown) => void;
  /** 页面的控制栏露没露着；null 是页面这会儿没给信号。 */
  readonly setControls: (visible: boolean | null) => void;
  /** 按节点标识取图标，不在这个浮层里时是 null。 */
  readonly icon: (id: string) => HoverIcon | null;
  readonly remove: () => void;
}

interface IconState {
  readonly entry: HoverIconEntry;
  button: HTMLButtonElement | null;
  label: HTMLSpanElement | null;
  /** 自己建的图标图形：点击坐标处是它（或它里面的线条）也算点在按钮上。 */
  icon: SVGSVGElement | null;
  /** 图标里自己建的线条，从上往下。 */
  paths: readonly SVGPathElement[];
  flashTimer: ReturnType<typeof setTimeout> | null;
  title: string;
  over: boolean;
  hinting: boolean;
  onClick: ((event: MouseEvent) => void) | null;
}

export function createHoverIcons({ document, anchor, icons, top = OVERLAY_INSET }: HoverIconsDeps): HoverIcons {
  const view = document.defaultView;
  let accent = DEFAULT_SWATCH;
  let overlay: HTMLElement | null = null;
  let flow: ReturnType<typeof buttonFlow> = null;
  let overOverlay = false;
  let watched: Element | null = null;
  const states: IconState[] = icons.map((entry) => ({
    entry,
    button: null,
    label: null,
    icon: null,
    paths: [],
    flashTimer: null,
    title: entry.spec.title,
    over: false,
    hinting: false,
    onClick: null,
  }));

  const paint = (state: IconState): void => {
    if (!state.button) return;
    const lit = state.over || state.hinting;
    // 提示直接用不透明的主题色，视频画面的明暗不能把文字对比度压低。
    state.button.style.cssText = `${BUTTON_BASE}background:${lit ? accent.fill : REST_BACKGROUND};color:${lit ? accent.ink : "#fff"};box-shadow:${lit ? "0 2px 8px rgba(0,0,0,.24)" : "none"};`;
  };

  function show(shown: boolean): void {
    if (!overlay) return;
    // 没变就不写：页面自己的变化监听看得到每一次属性写入。
    const visibility = shown && flow ? "visible" : "hidden";
    if (overlay.style.visibility !== visibility) overlay.style.visibility = visibility;
  }
  const reveal = createReveal({ onChange: show });

  // 并排时把提示放到两枚按钮的左边，点击位置保持不动。两条提示同时出现时上下错开。
  function fit(): void {
    const host = overlay?.parentElement;
    if (!host || !overlay) return;
    const width = host.clientWidth;
    flow = buttonFlow(width, host.clientHeight, top, states.length);
    if (flow && overlay.style.flexDirection !== flow) overlay.style.flexDirection = flow;
    const row = flow === "row-reverse";
    const available = width - 2 * OVERLAY_INSET - (row ? states.length : 1) * (BUTTON_SIZE + BUTTON_GAP);
    const limit = `max-width:${Math.max(0, available)}px;overflow:hidden;box-sizing:border-box;white-space:normal;text-wrap:balance;overflow-wrap:anywhere;`;
    const hints = states.filter((state) => state.hinting);
    hints.forEach(({ label }, index) => {
      if (!label) return;
      // 单条长提示沿左侧向上展开，避免越过播放器底边。两条并存时各留两行。
      const edge = hints.length === 1 ? `bottom:6px;max-height:${top + 20}px` : `${index ? "top:6px" : "bottom:28px"};max-height:36px`;
      label.style.cssText = row
        ? `${limit}position:absolute;right:calc(100% + ${BUTTON_GAP}px);${edge};width:max-content;
            line-height:16px;padding:2px ${available < 88 ? 4 : 8}px;border-radius:10px;background:inherit;pointer-events:none;`
        : `${limit}display:inline;line-height:15px;max-height:30px;`;
    });
    show(reveal.shown());
  }
  const resize = new ResizeObserver(fit);

  function setOverOverlay(next: boolean): void {
    if (overOverlay === next) return;
    overOverlay = next;
    if (!next) for (const state of states) setOver(state, false);
    reveal.hover(next);
  }

  function setOver(state: IconState, next: boolean): void {
    if (state.over === next) return;
    state.over = next;
    paint(state);
  }

  function setHint(state: IconState, text: string): void {
    state.hinting = text !== "";
    if (state.button) {
      state.button.title = text ? `${text}\n${state.title}` : state.title;
      if (text) state.button.setAttribute("aria-description", text);
      else state.button.removeAttribute("aria-description");
    }
    if (state.label) {
      state.label.textContent = text;
      if (!state.hinting) state.label.style.display = "none";
    }
    paint(state);
    fit();
    reveal.hold(states.some((item) => item.hinting));
  }

  const onPlayerMove = (): void => reveal.pointerMoved();
  const onPlayerLeave = (): void => {
    setOverOverlay(false);
    reveal.pointerLeft();
  };
  const onOverlayEnter = (): void => setOverOverlay(true);
  const onOverlayLeave = (): void => setOverOverlay(false);

  // 页面没给控制栏信号时靠鼠标在播放器上动没动；播放器那一层被页面换掉了就改听新的。
  function watch(player: Element | null): void {
    if (player === watched) return;
    resize.disconnect();
    watched?.removeEventListener("pointermove", onPlayerMove);
    watched?.removeEventListener("pointerleave", onPlayerLeave);
    watched = player;
    if (player) resize.observe(player);
    player?.addEventListener("pointermove", onPlayerMove, { passive: true });
    player?.addEventListener("pointerleave", onPlayerLeave, { passive: true });
  }

  function lookOf(element: Element): Look | null {
    try {
      const style = view?.getComputedStyle(element);
      if (!style) return null;
      return {
        opacity: style.opacity,
        visibility: style.visibility,
        display: style.display,
        position: style.position,
        filter: style.filter,
        clipPath: style.clipPath,
        mask: style.maskImage || style.getPropertyValue("-webkit-mask-image"),
        transform: style.transform,
        translate: style.translate,
        scale: style.scale,
        rotate: style.rotate,
        zoom: style.zoom,
        blend: style.mixBlendMode,
        color: style.color,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        backgroundClip: style.backgroundClip,
        border: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth].join(" "),
        shadow: style.boxShadow,
        stroke: style.stroke,
        strokeOpacity: style.strokeOpacity,
        strokeWidth: style.strokeWidth,
        strokeDash: style.strokeDasharray,
      };
    } catch {
      return null;
    }
  }

  const boxOf = (element: Element): Box => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return { left, top, right, bottom };
  };

  // 锚点的内边距框：浮层的 top、right 从这里量。
  const paddingBoxOf = (element: Element): Box => {
    const box = element.getBoundingClientRect();
    const left = box.left + element.clientLeft;
    const top = box.top + element.clientTop;
    return { left, top, right: left + element.clientWidth, bottom: top + element.clientHeight };
  };

  // 点击时的全部核对：节点还是自己建的那几个、挂在原来的地方，样子是钉死的那个，位置是注入时的位置。
  // 图标的线条和提示文字靠继承取色，页面能直接改它们，所以真正画出来的这几样各自拿计算样式和按钮的底色比。
  // 不放行时回一句原因，只打到控制台，日用时遇到误拦好查。
  function refusal(state: IconState, index: number): string | null {
    const { button, label, icon, paths } = state;
    const host = anchor();
    if (!button || !label || !icon || !overlay || !host) return "节点不在";
    if (button.parentElement !== overlay || overlay.parentElement !== host) return "被挪了地方";
    if (button.childNodes.length !== 2 || button.firstChild !== icon || button.lastChild !== label) return "里面被塞了别的节点";
    if (icon.childNodes.length !== paths.length || paths.some((path, at) => icon.childNodes[at] !== path) || label.children.length > 0) return "里面被塞了别的节点";
    const buttonLook = lookOf(button);
    if (!keepsLook(buttonLook, "button")) return "按钮的样子被改过";
    if (!keepsLook(lookOf(overlay), "overlay")) return "浮层的样子被改过";
    if (!keepsLook(lookOf(icon), "icon")) return "图标的样子被改过";
    const backdrop = buttonLook?.background ?? "";
    if (!paths.every((path) => keepsLook(lookOf(path), "path", backdrop))) return "图标的线条被改过";
    if (state.hinting && !keepsLook(lookOf(label), "label", backdrop)) return "提示文字的样子被改过";
    if (!placedAsInjected({ anchor: paddingBoxOf(host), overlay: boxOf(overlay), button: boxOf(button), icon: boxOf(icon), index, count: states.length, hinting: state.hinting, top })) return "位置或大小被改过";
    return null;
  }

  const hit = (x: number, y: number): Element | null => {
    try {
      return document.elementFromPoint(x, y);
    } catch {
      return null;
    }
  };

  function iconOf(spec: IconSpec): { readonly svg: SVGSVGElement; readonly paths: readonly SVGPathElement[] } {
    // 逐个节点建，不用 innerHTML：页面开了 Trusted Types 时 innerHTML 会被拦。
    const svg = document.createElementNS(SVG_NS, "svg");
    const size = String(ICON_SIZE);
    for (const [name, value] of Object.entries({ viewBox: `0 0 ${size} ${size}`, width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" })) {
      svg.setAttribute(name, value);
    }
    const paths = spec.paths.map((d) => {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
      return path;
    });
    return { svg, paths };
  }

  function ensureOverlay(): HTMLElement | null {
    const player = anchor();
    watch(player);
    if (!player) return null;
    if (overlay?.isConnected && overlay.parentElement === player) return overlay;
    overlay?.remove();
    setOverOverlay(false);
    // 浮动定位要一个定位上下文；只在还是 static 时写，小窗时页面自己改成的 fixed 不动。
    if (view?.getComputedStyle(player).position === "static") (player as HTMLElement).style.position = "relative";
    const node = document.createElement("div");
    node.id = INJECTED.overlay;
    node.style.cssText = overlayStyle(top);
    node.addEventListener("pointerenter", onOverlayEnter);
    node.addEventListener("pointerleave", onOverlayLeave);
    player.appendChild(node);
    overlay = node;
    fit();
    return node;
  }

  function create(state: IconState): HTMLButtonElement {
    const { spec, onPress } = state.entry;
    const node = document.createElement("button");
    node.id = spec.id;
    node.type = "button";
    node.title = state.title;
    node.setAttribute("aria-label", state.title);
    // 只认鼠标点，按键不算：不进 Tab 顺序，免得聚焦了却按不动。笔记另有 n 键，解释画面在侧边栏也有入口。
    node.tabIndex = -1;
    const text = document.createElement("span");
    text.className = spec.labelClass;
    text.style.display = "none";
    const { svg: icon, paths } = iconOf(spec);
    node.append(icon, text);
    const own = (target: Element): boolean => target === node || target === text || target === icon || target.parentNode === icon;
    // 页面脚本能对按钮调 click() 或派发合成点击，也能把焦点挪过来等用户按键；只认鼠标真点在按钮上的那一下。
    state.onClick = (event: MouseEvent): void => {
      if (!event.isTrusted || !state.button) return;
      event.preventDefault();
      event.stopPropagation();
      const reason = pointedAt(event, boxOf(node), own, hit) ? refusal(state, states.indexOf(state)) : "不是鼠标点在图标上";
      if (reason === null) onPress();
      else console.debug(`简幕：这次点击没放行（${reason}）`);
    };
    node.addEventListener("click", state.onClick);
    node.addEventListener("pointerenter", () => setOver(state, true));
    node.addEventListener("pointerleave", () => setOver(state, false));
    state.button = node;
    state.label = text;
    state.icon = icon;
    state.paths = paths;
    paint(state);
    return node;
  }

  function placeAll(host: HTMLElement): void {
    // 被页面摘掉的图标补回原位。
    states.forEach((state, index) => {
      const node = state.button ?? create(state);
      if (host.children[index] === node) return;
      host.insertBefore(node, host.children[index] ?? null);
    });
  }

  function flashOf(state: IconState): HoverIcon["flash"] {
    return (text, ms = FLASH_MS) => {
      if (!state.label) return;
      if (state.flashTimer !== null) clearTimeout(state.flashTimer);
      state.flashTimer = null;
      setHint(state, text);
      if (ms > 0) {
        state.flashTimer = setTimeout(() => {
          state.flashTimer = null;
          setHint(state, "");
        }, ms);
      }
    };
  }

  const handles = new Map<string, HoverIcon>(
    states.map((state) => [
      state.entry.spec.id,
      {
        flash: flashOf(state),
        setTitle(next: string) {
          state.title = next;
          state.button?.setAttribute("aria-label", next);
          if (state.button) state.button.title = next;
        },
      },
    ]),
  );

  return {
    ensure() {
      const host = ensureOverlay();
      if (!host) return;
      // 图标在鼠标底下被藏起来（进了小窗）时收不到移出事件，这里补认一次。
      if (overOverlay && !host.matches(":hover")) setOverOverlay(false);
      placeAll(host);
    },
    overlay: () => (overlay?.isConnected ? overlay : null),
    setAccent(theme) {
      accent = swatchOf(theme);
      for (const state of states) paint(state);
    },
    setControls: (visible) => reveal.controls(visible),
    icon: (id) => handles.get(id) ?? null,
    remove() {
      for (const state of states) {
        if (state.flashTimer !== null) clearTimeout(state.flashTimer);
        if (state.onClick) state.button?.removeEventListener("click", state.onClick);
        state.button?.remove();
        state.button = null;
        state.label = null;
        state.icon = null;
        state.paths = [];
      }
      reveal.stop();
      watch(null);
      overlay?.remove();
      overlay = null;
    },
  };
}
