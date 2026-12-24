// 共用组件的样张：章节、判断标记、状态块、一行提示、模式切换、抽屉层菜单、首次启用说明，
// 以及两档宽度乘三套主题、两种明暗、三档字号下不出横向滚动条、关键文字对比度达标，有边框的按钮里文字行上下留整像素的空。
import assert from "node:assert/strict";
import { ACTIVATION_TABLE } from "../../src/core/consent.ts";
import { describe, errorCopy } from "../../src/core/errors.ts";
import { cardPanelTextOf } from "../../src/pages/shared/card-panel-text.ts";
import { keyText } from "../../src/pages/shared/key-text.ts";
import { sharedTextOf } from "../../src/pages/shared/text.ts";
import { panelTextOf } from "../../src/pages/sidepanel/text.ts";
import { ACCENT_THEMES, UI_FONT_SCALES } from "../../src/shared/settings-schema.ts";
import { APPEARANCES, PANEL_WIDTHS, scenario } from "./harness.mjs";

const test = scenario(import.meta.url);
const GALLERY = "pages/gallery.html";

// 样张里的章节：时长 600 秒，四章从 0、120、300、540 秒开始，重点是第 2、4 章。

test("组件样张：有重点和没重点两种章节显示", async ({ open }) => {
  const page = await open(GALLERY);
  const read = (id) =>
    page.call(
      `(id) => {
        const root = document.getElementById(id);
        return {
          heading: root.querySelector(".section-title").textContent,
          // 重点对读屏只读一次：章节名前一段只给读屏的「重点」。
          spoken: [...root.querySelectorAll(".chapter .sr-only")].map((node) => node.textContent.trim()),
          keyRows: [...root.querySelectorAll(".chapter[data-key]")].map((row) => row.dataset.index),
          names: [...root.querySelectorAll(".chapter-name")].map((name) => name.textContent),
        };
      }`,
      id,
    );
  const withKeys = await read("rail-key");
  assert.equal(withKeys.heading, "共 4 章，2 章是重点");
  assert.deepEqual(withKeys.spoken, ["重点", "重点"]);
  assert.deepEqual(withKeys.keyRows, ["1", "3"]);
  const plain = await read("rail-plain");
  assert.equal(plain.heading, "共 4 章");
  assert.deepEqual([plain.spoken, plain.keyRows], [[], []]);
  assert.deepEqual(plain.names, withKeys.names, "章节名原样，不因为是重点改写");
});

test("组件样张：章节的时间是单独的按钮，点了跳到这一章；章节名展开要点，读屏读得出展开状态", async ({ open }) => {
  const page = await open(GALLERY);
  const rows = await page.evaluate(
    `[...document.querySelectorAll("#rail-key .chapter")].map((row) => ({ time: row.querySelector(".chapter-time").getAttribute("aria-label"), expanded: row.querySelector(".chapter-toggle").getAttribute("aria-expanded") }))`,
  );
  assert.deepEqual(
    rows.map((row) => row.time),
    ["跳到 0:00", "跳到 2:00", "跳到 5:00", "跳到 9:00"],
  );
  assert.deepEqual(
    rows.map((row) => row.expanded),
    ["false", "true", "false", "false"],
  );
  await page.click("#rail-key .chapter[data-index='2'] .chapter-time");
  await page.waitFor("点时间跳转", `document.getElementById("seek-result").textContent === "300"`);
  await page.click("#rail-key .chapter[data-index='2'] .chapter-toggle");
  await page.waitFor("展开第 3 章", `document.querySelector("#rail-key .chapter[data-index='2'] .chapter-toggle").getAttribute("aria-expanded") === "true"`);
  const detail = await page.evaluate(`(() => { const toggle = document.querySelector("#rail-key .chapter[data-index='2'] .chapter-toggle"); return document.getElementById(toggle.getAttribute("aria-controls"))?.textContent ?? null; })()`);
  assert.match(detail, /这一章的要点/);
});

test("组件样张：每种星数配短词，读屏只读一次星数和短词，信息不足只写短词", async ({ open }) => {
  const page = await open(GALLERY);
  const state = await page.evaluate(`(() => ({
    verdicts: [...document.querySelectorAll("#verdicts .verdict")].map((block) => ({
      label: block.getAttribute("aria-label"),
      band: block.dataset.band ?? null,
      marks: [...block.querySelectorAll("svg.verdict-stars path")].map((path) => path.getAttribute("fill")),
      hidden: block.querySelector(".verdict-stars")?.getAttribute("aria-hidden") ?? null,
      name: block.querySelector(".verdict-name")?.textContent ?? null,
      spoken: block.querySelector(".verdict-label[role='img']")?.getAttribute("aria-label") ?? null,
      text: block.querySelector(".verdict-text").textContent,
      basis: block.querySelector(".verdict-basis")?.textContent ?? null,
    })),
  }))()`);
  const expected = ["建议看完", "多处可回看", "按章回看", "读摘要即可", "原片补充不多", "信息不足", null];
  assert.deepEqual(state.verdicts.map(({ name }) => name), expected);
  assert.deepEqual(state.verdicts.map(({ band }) => band), ["go", "go", "fair", "skip", "skip", "unknown", null]);
  for (const [index, verdict] of state.verdicts.entries()) {
    const stars = 5 - index;
    assert.deepEqual(verdict.marks, stars > 0 ? [1, 2, 3, 4, 5].map((n) => n <= stars ? "currentColor" : "none") : []);
    assert.equal(verdict.hidden, stars > 0 ? "true" : null);
    assert.equal(verdict.spoken, stars > 0 ? `回看价值 ${stars} 星，满分 5 星，${expected[index]}` : null);
  }
  assert.ok(state.verdicts.every((verdict) => verdict.label === "核心结论"));
  assert.deepEqual(
    state.verdicts.map((verdict) => verdict.basis),
    ["依据字幕", null, "依据 B 站官方总结，没有通读字幕", null, "依据标题和简介基于旧字幕", "依据不明（旧版）不完整", null],
  );
  assert.equal(state.verdicts[6]?.text, "样例结论：星级认不出来时只写结论句。");
});

test("组件样张：三套主题显示判断星和重点章节", async ({ open }) => {
  const page = await open(GALLERY);
  for (const accentTheme of Object.keys(ACCENT_THEMES)) {
    for (const themeMode of ["light", "dark"]) {
      await page.setAppearance({ accentTheme, themeMode, uiFontScale: 100 });
      const label = `${accentTheme} ${themeMode}`;
      const state = await page.evaluate(`(() => {
        const shown = (node) => Boolean(node) && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
        const color = (name) => { const probe = document.createElement("i"); probe.style.color = "var(" + name + ")"; document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; };
        const block = (band) => document.querySelector("#verdicts .verdict[data-band='" + band + "']");
        return {
          stars: [...document.querySelectorAll("#verdicts .verdict-stars")].filter(shown).map((svg) => ({
            height: svg.getBoundingClientRect().height,
            width: svg.getBoundingClientRect().width,
            fontSize: parseFloat(getComputedStyle(svg.closest(".verdict-label").querySelector(".verdict-name")).fontSize),
          })),
          total: shown(document.querySelector("#rail-key .chapters-total")) ? document.querySelector("#rail-key .chapters-total").textContent : null,
          rows: [...document.querySelectorAll("#rail-key .chapter")].map((row) => ({
            hit: Math.min(...[...row.querySelectorAll("button")].map((button) => button.getBoundingClientRect().height)),
            key: row.dataset.key === "true",
            band: getComputedStyle(row.querySelector(".chapter-name")).borderInlineStartWidth,
            span: shown(row.querySelector(".chapter-span")) ? getComputedStyle(row.querySelector(".chapter-span")).backgroundColor : null,
            stroke: getComputedStyle(row.querySelector(".chapter-name")).backgroundImage,
            rowBg: getComputedStyle(row.querySelector(".chapter-row")).backgroundColor,
          })),
          band: { go: getComputedStyle(block("go").querySelector(".verdict-label")).backgroundColor, unknown: getComputedStyle(block("unknown").querySelector(".verdict-label")).borderInlineStartStyle, paper: getComputedStyle(block("go")).backgroundColor },
          colors: { text: color("--text"), bar: color("--length-bar"), bandGo: color("--band-go") },
        };
      })()`);
      assert.equal(state.stars.length, 5, label);
      for (const { height, width, fontSize } of state.stars) {
        assert.ok(Math.abs(height - fontSize) < 0.1 && Math.abs(width - 5 * fontSize) < 0.1, `${label}：每颗星和旁边的短词同字号`);
      }
      assert.equal(state.total !== null, accentTheme === "timecode", `${label}：全长只在时间码里写`);
      for (const row of state.rows) assert.ok(row.hit >= 24, `${label} 章节按钮高 ${row.hit}`);
      if (accentTheme === "timecode") assert.equal(state.total, "全长 10:00", label);
      const keys = state.rows.filter((row) => row.key);
      const plain = state.rows.filter((row) => !row.key);
      assert.ok(keys.length > 0 && plain.length > 0, label);
      // 时间码：每章下面一条时长条，重点那条用正文色。
      if (accentTheme === "timecode") {
        assert.ok(state.rows.every((row) => row.span !== null), `${label}：每章都有时长条`);
        assert.ok(keys.every((row) => row.span === state.colors.text), `${label}：重点的时长条用正文色`);
        assert.ok(plain.every((row) => row.span === state.colors.bar), `${label}：普通的时长条用时长条色`);
      } else assert.ok(state.rows.every((row) => row.span === null), `${label}：别的主题不画时长条`);
      // 荧光笔：重点章节名划下半截。
      assert.equal(keys.every((row) => row.stroke.includes("linear-gradient")), accentTheme === "marker", `${label}：荧光笔`);
      assert.ok(plain.every((row) => row.stroke === "none"), `${label}：不是重点的不划`);
      // 色带应留在星级和重点时间旁，不能占满整段摘要。
      assert.equal(keys.every((row) => row.band === "3px"), accentTheme === "band", label);
      assert.ok(plain.every((row) => row.band === "0px"), label);
      if (accentTheme === "band") {
        assert.equal(state.band.go, state.colors.bandGo, label);
        assert.equal(state.band.unknown, "dotted", label);
        assert.equal(state.band.paper, "rgba(0, 0, 0, 0)", label);
      }
      assert.ok(plain.every((row) => row.rowBg === "rgba(0, 0, 0, 0)"), label);
    }
  }
});

test("组件样张：三段式状态块写原因、影响和下一步，一个主按钮、最多两个次按钮", async ({ open }) => {
  const page = await open(GALLERY);
  const block = await page.evaluate(`(() => {
    const root = document.querySelector("#state-demo .state-block");
    const title = root.querySelector("h2");
    return {
      labelled: root.getAttribute("aria-labelledby") === title.id,
      title: title.textContent,
      impact: root.querySelector(".state-impact").textContent,
      next: root.querySelector(".state-next").textContent,
      buttons: [...root.querySelectorAll(".state-actions button")].map((button) => [button.dataset.variant, button.textContent]),
      notes: [...root.querySelectorAll(".control-note")].map((note) => note.textContent),
    };
  })()`);
  assert.equal(block.labelled, true);
  const copy = errorCopy("NO_CAPTIONS");
  assert.equal(block.title, copy.cause);
  assert.equal(block.impact, copy.impact);
  assert.equal(block.next, copy.next);
  assert.deepEqual(block.buttons, [
    ["primary", "导入字幕文件"],
    ["secondary", "只用标题和简介写结论"],
    ["secondary", "重新读取"],
  ]);
  assert.deepEqual(block.notes, ["会调用一次模型"]);
});

test("组件样张：一行提示一次只显示优先的那一条，礼貌播报，播报区一直在页面上", async ({ open }) => {
  const page = await open(GALLERY);
  const read = () =>
    page.evaluate(`(() => {
      const slot = document.querySelector("#notice-demo .notice-slot");
      const notices = [...slot.querySelectorAll(".notice")];
      return { live: slot.getAttribute("aria-live"), count: notices.length, id: notices[0]?.dataset.id, tone: notices[0]?.dataset.tone, text: notices[0]?.textContent, marked: slot.dataset.marked ?? null };
    })()`);
  assert.deepEqual(await read(), { live: "polite", count: 1, id: "consent", tone: "warn", text: "数据说明更新了，重新同意后才能用 AI 功能去看看", marked: null });
  // 给播报区做个记号，换内容以后记号还在，说明是同一个节点。
  await page.evaluate(`document.querySelector("#notice-demo .notice-slot").dataset.marked = "before"`);
  await page.click("#notice-drop-top");
  await page.waitFor("换成下一条", `document.querySelector("#notice-demo .notice")?.dataset.id === "remembered"`);
  const after = await read();
  assert.equal(after.count, 1);
  assert.equal(after.marked, "before", "播报区还是同一个节点，换内容读屏念得出来");
});

test("组件样张：窄栏最大字号下能读完常驻提示、频道偏好和操作按钮", async ({ open }) => {
  const page = await open(GALLERY, { width: Math.min(...PANEL_WIDTHS) });
  await page.setReducedMotion(true);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: Math.max(...UI_FONT_SCALES) });
  for (const lang of ["zh", "zh-Hant", "en"]) {
    const { setup, autoPaused } = sharedTextOf(lang);
    const { openSettings } = cardPanelTextOf(lang);
    const { notices, remembered, forget } = panelTextOf(lang);
    const keys = keyText(lang);
    const rows = [
      ...Object.values(setup.notice).map((note) => ["config", note, openSettings]),
      ["locked", keys.notice, keys.unlock],
      ["connect", notices.connect, notices.reloadPage],
      ["toast-mode", remembered("Example", true), forget],
      ["toast-failed", keys.failed, openSettings],
      ["toast-consent", describe("NO_DATA_CONSENT", undefined, lang)],
      ["toast-lost", describe("BACKGROUND_DROPPED", undefined, lang)],
      ["toast", describe("BACKGROUND_UNREACHABLE", undefined, lang)],
      ["toast-channel", remembered("X".repeat(300), true), forget],
      ...Object.entries(autoPaused.reasons).map(([key, reason]) => ["auto-paused", reason, key === "key" ? openSettings : autoPaused.resume]),
    ];
    // 实际侧栏的提示独占整行。去掉样张额外的左右留白，再逐条量正文和按钮。
    const clipped = await page.call(
      `async (lang, rows) => {
        document.querySelector(".gallery").style.paddingInline = "0";
        await document.fonts.ready;
        const notice = document.querySelector("#notice-demo .notice");
        const text = notice.querySelector(".notice-text");
        const button = notice.querySelector(".notice-action");
        notice.lang = lang;
        const cropped = node => !node.clientHeight || node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
        return rows.filter(([id, value, action]) => {
          notice.dataset.id = id;
          text.textContent = value;
          button.hidden = !action;
          button.textContent = action ?? "";
          if (cropped(notice) || notice.clientHeight >= innerHeight || (action && cropped(button))) return true;
          if (!cropped(text)) return false;
          // 临时提示有时包含长频道名或断连后的费用说明，超出时必须能在原处滚到末尾。
          if (!id.startsWith("toast") || text.scrollWidth > text.clientWidth + 1 || !["auto", "scroll"].includes(getComputedStyle(text).overflowY)) return true;
          text.scrollTop = text.scrollHeight;
          const range = document.createRange();
          range.selectNodeContents(text);
          const clipped = range.getBoundingClientRect().bottom > text.getBoundingClientRect().bottom + 1;
          text.scrollTop = 0;
          return clipped;
        });
      }`,
      lang,
      rows,
    );
    assert.deepEqual(clipped, [], lang);
  }
});

test("组件样张：模式切换是单选组，左右方向键切换，只有选中的那个在 Tab 顺序里", async ({ open }) => {
  const page = await open(GALLERY);
  const read = () =>
    page.evaluate(`(() => {
      const group = document.querySelector("#modes-demo [role='radiogroup']");
      return { label: group.getAttribute("aria-label"), radios: [...group.querySelectorAll("[role='radio']")].map((radio) => [radio.textContent, radio.getAttribute("aria-checked"), radio.tabIndex]), value: document.getElementById("mode-value").textContent };
    })()`);
  assert.deepEqual(await read(), { label: "模式", radios: [["速读", "true", 0], ["精读", "false", -1]], value: "skim" });
  await page.click("#modes-demo [role='radio'][aria-checked='true']");
  await page.press("ArrowRight");
  await page.waitFor("切到精读", `document.getElementById("mode-value").textContent === "study"`);
  assert.deepEqual((await read()).radios, [["速读", "false", -1], ["精读", "true", 0]]);
  assert.equal((await page.focused())?.text, "精读", "焦点跟着选中项走");
  await page.press("ArrowLeft");
  await page.waitFor("切回速读", `document.getElementById("mode-value").textContent === "skim"`);
});

// 无头 Chrome 里经调试协议发 Esc 键关模态对话框，扩展页面的渲染进程会卡住十几秒，测试不稳。
// 这里改用浏览器的关闭请求：Esc 和它走同一条路（先发可取消的 cancel，页面不拦就关），组件的处理一样被测到。
// Chrome 116 还没有 requestClose，只派发 cancel，让组件自己处理关闭和还原焦点。真实按 Esc 留给实机检查。
const requestClose = (selector) => `(() => {
  const dialog = document.querySelector(${JSON.stringify(selector)});
  if (typeof dialog.requestClose === "function") dialog.requestClose();
  else dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
})()`;

test("组件样张：抽屉和层收到关闭请求就关，焦点回到打开它的按钮；点遮罩也能关抽屉", async ({ open }) => {
  const page = await open(GALLERY);
  for (const [opener, selector] of [
    ["#open-sheet", "dialog.sheet"],
    ["#open-layer", "dialog.layer"],
  ]) {
    await page.click(opener);
    await page.waitFor(`${selector} 打开`, `document.querySelector(${JSON.stringify(selector)}).open`);
    const shown = await page.evaluate(`(() => { const dialog = document.querySelector(${JSON.stringify(selector)}); return { inside: dialog.contains(document.activeElement), title: document.getElementById(dialog.getAttribute("aria-labelledby"))?.textContent }; })()`);
    assert.equal(shown.inside, true, `${selector}：焦点进了浮层`);
    assert.ok(shown.title, `${selector}：有标题`);
    await page.evaluate(requestClose(selector), { userGesture: true });
    await page.waitFor(`${selector} 关上`, `!document.querySelector(${JSON.stringify(selector)}).open`);
    assert.equal((await page.focused())?.id, opener.slice(1), `${selector}：焦点回到打开它的按钮`);
    // 不经页面、浏览器直接关掉（连按 Esc 时可能这样）：页面的状态也要跟着改回来，下次还能打开。
    await page.click(opener);
    await page.waitFor(`${selector} 再打开`, `document.querySelector(${JSON.stringify(selector)}).open`);
    await page.evaluate(`document.querySelector(${JSON.stringify(selector)}).close()`);
    await page.waitFor(`${selector} 再关上`, `!document.querySelector(${JSON.stringify(selector)}).open`);
    assert.equal((await page.focused())?.id, opener.slice(1), `${selector}：浏览器直接关的也把焦点还回去`);
    await page.click(opener);
    await page.waitFor(`${selector} 第三次打开`, `document.querySelector(${JSON.stringify(selector)}).open`);
    await page.evaluate(requestClose(selector), { userGesture: true });
    await page.waitFor(`${selector} 第三次关上`, `!document.querySelector(${JSON.stringify(selector)}).open`);
  }
  // 抽屉开着时整个组件被拿掉（比如换了视频）：焦点也回到打开它的按钮，不落到页面上。
  await page.click("#open-sheet");
  await page.waitFor("抽屉打开", `document.querySelector("dialog.sheet")?.open`);
  await page.evaluate("window.galleryControls.unmountSheet()");
  await page.waitFor("抽屉拿掉", `!document.querySelector("dialog.sheet")`);
  assert.equal((await page.focused())?.id, "open-sheet", "拿掉组件也把焦点还回去");
  await page.evaluate("window.galleryControls.mountSheet()");
  await page.click("#open-sheet");
  await page.waitFor("抽屉打开", `document.querySelector("dialog.sheet").open`);
  // 遮罩在抽屉上面那一截：等抽屉升到位再量，升的途中它的上沿还在往上走。
  await page.waitFor("抽屉升到位", `document.querySelector("dialog.sheet").getAnimations().length === 0`);
  await page.evaluate(`(() => { const box = document.querySelector("dialog.sheet").getBoundingClientRect(); window.__backdrop = { x: box.left + 10, y: Math.max(2, box.top - 20) }; return true; })()`);
  const at = await page.evaluate("window.__backdrop");
  await page.clickAt(at.x, at.y);
  await page.waitFor("点遮罩关上", `!document.querySelector("dialog.sheet").open`);
  assert.equal((await page.focused())?.id, "open-sheet");
});

test("组件样张：菜单上下键移动、到头绕回，收起或选了一项都把焦点还给按钮", async ({ open }) => {
  const page = await open(GALLERY);
  const trigger = "#menu-demo .menu-anchor > button";
  const isOpen = `document.querySelector("#menu-demo .menu").matches(":popover-open")`;
  await page.click(trigger);
  // 弹出层打开以后焦点才移进去，事件晚一拍到。
  await page.waitFor("焦点进了菜单", `document.activeElement?.getAttribute("role") === "menuitem"`);
  const menu = await page.evaluate(`(() => { const menu = document.querySelector("#menu-demo .menu"); const box = menu.getBoundingClientRect(); return { role: menu.getAttribute("role"), label: menu.getAttribute("aria-label"), expanded: document.querySelector(${JSON.stringify(trigger)}).getAttribute("aria-haspopup"), items: [...menu.querySelectorAll("[role='menuitem']")].length, inside: box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight }; })()`);
  assert.deepEqual(menu, { role: "menu", label: "任务", expanded: "menu", items: 3, inside: true });
  await page.setWidth(320, 280);
  await page.waitFor("窗口缩小后菜单仍完整显示，最后一项能点到", `(() => {
    const menu = document.querySelector("#menu-demo .menu:popover-open");
    const item = menu?.querySelector("[role=menuitem]:last-child");
    if (!item) return false;
    const box = menu.getBoundingClientRect();
    const last = item.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight && item.contains(document.elementFromPoint(last.left + last.width/2, last.top + last.height/2));
  })()`);
  await page.press("ArrowDown");
  assert.match((await page.focused())?.text ?? "", /^全部停止/);
  await page.press("ArrowUp");
  await page.press("ArrowUp");
  assert.equal((await page.focused())?.text, "暂时不能用", "从第一项往上绕到最后一项");
  await page.click("#menu-demo .menu [aria-disabled='true']");
  assert.equal(await page.evaluate(isOpen), true, "点停用的项不收起，也不执行");
  assert.equal(await page.evaluate(`document.getElementById("picked").textContent`), "");
  await page.evaluate(`document.querySelector("#menu-demo .menu").hidePopover()`);
  await page.waitFor("菜单收起", `!${isOpen}`);
  assert.equal((await page.focused())?.text, "任务", "焦点回到菜单按钮");

  await page.setWidth(320, 800);
  await page.click(trigger);
  await page.waitFor("菜单再打开", `document.activeElement?.getAttribute("role") === "menuitem"`);
  await page.click("#menu-demo .menu [role='menuitem']");
  await page.waitFor("选了一项", `document.getElementById("picked").textContent === "停止这一项"`);
  assert.equal(await page.evaluate(isOpen), false);
  assert.equal((await page.focused())?.text, "任务");
  await page.click(trigger);
  await page.waitFor("菜单焦点", 'document.activeElement.matches("[role=menuitem]")');
  await page.press("End");
  await page.press("Tab");
  await page.waitFor("Tab 离开后菜单不遮住新焦点", `!${isOpen} && !document.activeElement.closest("#menu-demo .menu-anchor")`);
});

test("组件样张：首次启用说明按三节列出完整说明；说明更新时只列新增、完整说明收起来；写入中停用、失败写原因", async ({ open }) => {
  const page = await open(GALLERY);
  const read = (id) =>
    page.call(
      `(id) => {
        const root = document.querySelector("#" + id + " .activation");
        const button = root.querySelector(".activation-foot button");
        return {
          title: root.querySelector("h2").textContent,
          headings: [...root.querySelectorAll(":is(:scope, :scope > details) > .activation-section h3")].map((h) => h.textContent),
          lines: [...root.querySelectorAll(":scope > .activation-section li, :scope:not([data-updated]) > details > .activation-section li")].map((li) => li.textContent),
          full: root.querySelector("details summary")?.textContent ?? null,
          button: [button.textContent, button.disabled],
          alert: root.querySelector("[role='alert']")?.textContent ?? null,
          footnote: root.querySelector(".activation-footnote").textContent,
          personal: root.querySelector(".activation-personal")?.textContent,
          icon: root.querySelector("img.activation-icon").getAttribute("alt"),
        };
      }`,
      id,
    );
  const items = ACTIVATION_TABLE.flatMap((row) => row.items);
  const fresh = await read("activation-fresh");
  assert.equal(fresh.title, "简幕会读取哪些信息？");
  assert.match(fresh.personal, /只在本机.*500.*不会上传或备份/);
  assert.deepEqual(fresh.headings, ["会读取什么", "用来做什么", "本机存什么"]);
  assert.deepEqual(fresh.lines.toSorted(), items.map((item) => item.text).toSorted());
  assert.deepEqual([fresh.full, fresh.button, fresh.alert, fresh.icon], ["查看读取范围、用途和保存期限", ["启用简幕", false], null, ""]);
  assert.equal(fresh.footnote, "启用后，简幕可以从视频网站读取数据。向模型服务发送内容需要另行同意。");

  const updated = await read("activation-updated");
  assert.equal(updated.title, "简幕需要读取新的内容");
  assert.deepEqual([updated.headings, updated.lines], [["会读取什么"], ["示例：说明新增的一项读取"]]);
  assert.deepEqual([updated.full, updated.button], ["查看完整说明", ["继续使用简幕", false]]);

  assert.deepEqual((await read("activation-saving")).button, ["正在启用", true]);
  const failed = await read("activation-failed");
  assert.deepEqual([failed.alert, failed.button], ["样例原因：设置没写进去，再点一次试试。", ["启用简幕", false]]);

  await page.click("#activation-fresh .activation-foot button");
  await page.waitFor("点了启用", `document.getElementById("activation-confirms").textContent === "1"`);
});

// 关键文字：结论句和档位、依据、章节时间和名字、提示行、状态块、标记、按钮、停用原因、启用说明。
const CONTRAST_TARGETS = [
  ".verdict-text",
  "#verdicts .verdict[data-band='go'] .verdict-name",
  "#verdicts .verdict[data-band='fair'] .verdict-name",
  "#verdicts .verdict[data-band='skip'] .verdict-name",
  "#verdicts .verdict[data-band='unknown'] .verdict-name",
  "#verdicts .verdict-basis span",
  "#rail-key .section-title",
  "#rail-key .chapter-time",
  "#rail-key .chapter-name",
  "#rail-key .gallery-detail",
  "#notice-demo .notice-text",
  "#notice-demo .notice-action",
  "#state-demo .state-title",
  "#state-demo .state-impact",
  "#state-demo .state-next",
  "#state-demo .button[data-variant='primary']",
  "#state-demo .control-note",
  "#controls .button[data-variant='danger']",
  "#controls .button[data-variant='text']",
  "#controls .control-reason",
  "#controls .badge[data-tone='warn']",
  "#controls .badge[data-tone='line']",
  "#modes-demo [role='radio'][aria-checked='false']",
  "#activation-fresh .activation-heading",
  "#activation-fresh .activation-footnote",
  "#activation-failed .activation-error",
  "#activation-updated summary",
];

test("组件样张：320 和 360 宽、三套主题、两种明暗、三档字号下都不出横向滚动条，关键文字对比度达 AA", async ({ open }) => {
  const page = await open(GALLERY);
  const problems = [];
  for (const width of PANEL_WIDTHS) {
    await page.setWidth(width);
    for (const appearance of APPEARANCES) {
      await page.setAppearance(appearance);
      const label = `${width} 宽 ${appearance.accentTheme} ${appearance.themeMode} ${appearance.uiFontScale}%`;
      if (await page.overflowsX()) problems.push(`${label}：出现横向滚动条`);
      const ratios = await page.contrastAll(CONTRAST_TARGETS);
      for (const [selector, ratio] of ratios) if (ratio < 4.5) problems.push(`${label}：${selector} 对比度 ${ratio}`);
    }
  }
  assert.deepEqual(problems, []);
});

// 只看几何关系，不看字体：按钮落在页面的小数位置上时，文字行上下留的空是整像素，文字才跟边框一起对齐到像素。
// 取整在正好 2 倍的屏上三档字号都生效，在正好 1 倍的屏上只在 2rem 是整像素时生效，别的情况行高照旧。
// 页面测试的浏览器是 1 倍屏：标准和特大字号核对留白是整像素，较大字号（2rem 带小数）核对行高没变。
test("组件样张：三档字号下有边框的按钮都是 2rem 高；1 倍屏上 2rem 是整像素时文字行上下留的空是整像素，别的情况行高照旧", async ({ open }) => {
  const page = await open(GALLERY);
  const problems = [];
  for (const uiFontScale of UI_FONT_SCALES) {
    await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale });
    const buttons = await page.evaluate(`(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const supported = CSS.supports("line-height", "round(1px, 1px)") && CSS.supports("line-height", "rem(1px, 1px)");
      const whole = Math.abs(2 * rem - Math.round(2 * rem)) < 0.001;
      const rounds = supported && (matchMedia("(resolution: 2dppx)").matches || (matchMedia("(resolution: 1dppx)").matches && whole));
      return [...document.querySelectorAll('#controls .button:not([data-variant="text"])')].map((node) => {
        const style = getComputedStyle(node);
        const height = node.getBoundingClientRect().height;
        const inner = height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
        const lineHeight = parseFloat(style.lineHeight);
        return { text: node.textContent.trim(), height, rem, rounds, lineHeight, tight: parseFloat(style.fontSize) * 1.35, gap: (inner - lineHeight) / 2 };
      });
    })()`);
    assert.ok(buttons.length >= 3, `${uiFontScale}%：样张里有边框的按钮只有 ${buttons.length} 个`);
    for (const button of buttons) {
      const label = `${uiFontScale}% ${JSON.stringify(button)}`;
      // 布局按 1/64 像素取整，留一点余量。
      if (Math.abs(button.height - 2 * button.rem) > 0.02) problems.push(`${label}：高度不是 2rem`);
      if (button.rounds && Math.abs(button.gap - Math.round(button.gap)) > 0.02) problems.push(`${label}：文字行上下留的空不是整像素`);
      if (!button.rounds && Math.abs(button.lineHeight - button.tight) > 0.02) problems.push(`${label}：行高变了`);
    }
  }
  assert.deepEqual(problems, []);
});
