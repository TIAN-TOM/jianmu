// 菜单：用浏览器的弹出层，点外面或按 Esc 自动收起。打开后焦点在第一项，上下方向键移动；
// 选了一项或收起以后，焦点回到打开它的按钮。摆好位置才露出来，从挨着按钮的那个角长出来；收起是瞬间的。
import { Fragment } from "preact";
import { useCallback, useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import { Icon } from "./icon.tsx";
import type { IconName } from "./icons.ts";
import { rovingTarget } from "./keys.ts";
import { menuPlacement } from "./menu.ts";

export interface MenuItem {
  readonly label: string;
  /** 菜单项下面一行小字，比如「会再调一次模型」。 */
  readonly hint?: string;
  readonly danger?: boolean;
  readonly disabled?: boolean;
  readonly onSelect: () => void;
}

export interface MenuProps {
  /** 打开菜单的按钮的无障碍名称。 */
  readonly label: string;
  /** 同一列表有多个菜单时，读出对应的条目。悬停提示仍用短名称。 */
  readonly context?: string;
  readonly icon?: IconName;
  /** 按钮上的可见文字；不给就是只有图标的按钮。 */
  readonly text?: string;
  readonly items: readonly MenuItem[];
  /** 从指定项开始的几项共用同一行说明，逐项聚焦时也能听到。 */
  readonly groupHint?: { readonly from: number; readonly text: string };
}

export function Menu({ label, context, icon = "more", text, items, groupHint }: MenuProps) {
  const id = useId();
  const detail = context?.trim().replace(/\s+/g, " ").replace(/^(.{36}).+$/u, "$1…");
  const name = detail ? `${label} · ${detail}` : label;
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  const entries = (): HTMLButtonElement[] => [...(popup.current?.querySelectorAll<HTMLButtonElement>("[role='menuitem']") ?? [])];
  const place = useCallback((): void => {
    const button = trigger.current;
    const menu = popup.current;
    const view = menu?.ownerDocument.defaultView;
    if (!button || !menu || !view || !menu.matches(":popover-open")) return;
    const box = button.getBoundingClientRect();
    const at = menuPlacement(box, { width: menu.offsetWidth, height: menu.offsetHeight }, { width: view.innerWidth, height: view.innerHeight });
    menu.style.left = `${at.left}px`;
    menu.style.top = `${at.top}px`;
    // 开在按钮上面还是下面：进场时从挨着按钮的那一边长出来。
    menu.dataset["side"] = at.top < box.top ? "top" : "bottom";
  }, []);
  // 异步读到本机结果后，说明可能变化，重新核对弹出位置。
  useLayoutEffect(place, [place, groupHint?.text]);
  useEffect(() => () => window.removeEventListener("resize", place), [place]);
  const hide = (): void => {
    if (popup.current?.matches(":popover-open")) popup.current.hidePopover();
  };

  const onToggle = (event: Event & { readonly newState?: string }): void => {
    const menu = popup.current;
    if (!menu) return;
    if (event.newState === "open") {
      // 量好尺寸、摆好位置以后才显示出来，免得先在默认位置闪一下。
      place();
      window.addEventListener("resize", place);
      menu.dataset["placed"] = "true";
      entries()[0]?.focus();
      return;
    }
    window.removeEventListener("resize", place);
    delete menu.dataset["placed"];
    // 收起时焦点还在菜单里，或者落到了页面上（按 Esc），就还给按钮；点了页面别处就留在那里。
    const active = menu.ownerDocument.activeElement;
    if (!active || active === menu.ownerDocument.body || menu.contains(active)) trigger.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    // 离开菜单时先收起。焦点回到入口后，浏览器原生的 Tab 顺序会接着往前或往后走。
    if (event.key === "Tab") {
      hide();
      trigger.current?.focus();
      return;
    }
    const list = entries();
    const current = list.findIndex((entry) => entry === event.target);
    const next = rovingTarget(event.key, current, list.length, "vertical");
    if (next === null) return;
    event.preventDefault();
    list[next]?.focus();
  };

  return (
    <span class="menu-anchor">
      <button
        ref={trigger}
        type="button"
        class={text ? "button" : "icon-button"}
        data-variant={text ? "text" : undefined}
        aria-label={text ? undefined : name}
        title={text ? undefined : label}
        aria-haspopup="menu"
        popovertarget={`${id}-menu`}
      >
        <Icon name={icon} />
        {text ? <span>{text}</span> : null}
      </button>
      <div ref={popup} id={`${id}-menu`} class="menu" popover="auto" role="menu" aria-label={name} onToggle={onToggle} onKeyDown={onKeyDown}>
        {items.map((item, index) => (
          <Fragment key={index}>
            {groupHint?.from === index ? <div class="menu-hint menu-group-hint" id={`${id}-hint`}>{groupHint.text}</div> : null}
            <button
              aria-describedby={groupHint && index >= groupHint.from ? `${id}-hint` : undefined}
              type="button"
              class="menu-item"
              role="menuitem"
              data-danger={item.danger ? "true" : undefined}
              aria-disabled={item.disabled ? "true" : undefined}
              onClick={() => {
                if (item.disabled) return;
                hide();
                trigger.current?.focus();
                item.onSelect();
              }}
            >
              <span class="menu-label">{item.label}</span>
              {item.hint ? <span class="menu-hint">{item.hint}</span> : null}
            </button>
          </Fragment>
        ))}
      </div>
    </span>
  );
}
