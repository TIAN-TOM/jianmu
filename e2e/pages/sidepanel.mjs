import { ACCENT_THEMES, UI_FONT_SCALES } from "../../src/shared/settings-schema.ts";
// 侧边栏：确认启用前只有启用说明；没有视频时说明怎么用；视频页上读不到字幕、读到字幕，速读和精读、问答抽屉、笔记层的主要状态；
// 打开时按时长定模式，主动切换记住频道，设置页清掉以后回到按时长；换了字幕以后，依据旧字幕的结论和问答标出来；
// 同一个视频换到另一个标签页时重读本机的概览和问答。
// 页面测试里没有设置模型服务的密钥：概览和问答停在要先设置 AI 服务。
// 几个测试按顺序共用同一个浏览器：第一个确认启用，第二个还没登录，第三个起已登录。
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { ACTIVATION_TABLE, noticeLines, noticeStatus } from "../../src/core/consent.ts";
import { errorCopy } from "../../src/core/errors.ts";
import { translationId } from "../../src/core/notes/records.ts";
import { textFingerprint } from "../../src/core/transcript/fingerprint.ts";
import { channelKey, videoKey } from "../../src/core/video-ref.ts";
import { KEY_EPOCH, API_KEY_SESSION_KEY, AUTO_LEDGER_KEY, OPEN_PANELS_KEY, RATINGS_STORAGE_KEY, SETTINGS_STORAGE_KEY, TRANSCRIPT_MODES_KEY, WATCH_SESSIONS_KEY } from "../../src/shared/names.ts";
import { ANTHROPIC, BRIEF_SAMPLE, PLAYING_SAMPLE, VIDEOS } from "../fixtures.mjs";
import { playingWatchPage, PROBE, watchPage } from "../mock-server.mjs";
import { storedSettings } from "../settings.mjs";
import { charsIn, SIMPLIFIED_ONLY } from "../../tests/helpers/hant-chars.ts";
import { stillFalse } from "../../tests/helpers/wait-until.ts";
import { PANEL_HANT } from "../../src/pages/sidepanel/text-hant.ts";
import { SHARED_HANT } from "../../src/pages/shared/text-hant.ts";
import { sharedTextOf } from "../../src/pages/shared/text.ts";
import { CARD_PANEL_HANT } from "../../src/pages/shared/card-panel-text-hant.ts";
import { PANEL_WIDTHS, scenario, until } from "./harness.mjs";

const test = scenario(import.meta.url);
const LAUNCHER = "pages/gallery.html";
const [FIRST_ID = ""] = Object.keys(VIDEOS);
const FIRST_TITLE = VIDEOS[FIRST_ID]?.title ?? "";
const FIRST_AUTHOR = VIDEOS[FIRST_ID]?.owner ?? "";
const VIDEO = videoKey({ platform: "bilibili", videoId: FIRST_ID });
const FULL_ACTIVATION = noticeStatus(ACTIVATION_TABLE, {});
const FULL_ACTIVATION_ITEMS = FULL_ACTIVATION.state === "needed" ? FULL_ACTIVATION.items : [];

const appText = `(document.getElementById("app")?.innerText ?? "")`;
/** 文字里的简体专用字，繁体界面上应当一个都没有。 */
const simplifiedIn = (text) => charsIn(String(text ?? ""), SIMPLIFIED_ONLY);
const textOf = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].map((node) => node.textContent).join("\\n")`;

/** 在 page 所在的窗口里开一个标签页，回它的编号。 */
const openTab = (page, url, active = true) =>
  page.evaluate(`chrome.windows.getCurrent().then((win) => chrome.tabs.create({ windowId: win.id, url: ${JSON.stringify(url)}, active: ${active} })).then((tab) => tab.id)`);
const closeTab = (from, tabId) => from.evaluate(`chrome.tabs.remove(${tabId}).then(() => true, () => true)`);

/** 侧边栏开在启动页的窗口里，再在侧边栏所在的窗口里打开视频页；做完关掉视频页。每次新开的标签页是一次新的观看。 */
async function withVideo({ open, openSidePanel }, fn, videoId = FIRST_ID, url = watchPage(videoId)) {
  const from = await open(LAUNCHER);
  const panel = await openSidePanel(from);
  const tabId = await openTab(panel, url);
  try {
    await waitIn(panel, "模式切换出来", `Boolean(document.querySelector(".modes"))`);
    await fn(panel, from, tabId);
  } finally {
    await closeTab(from, tabId);
  }
}

const modes = `[...document.querySelectorAll(".mode")].map((node) => [node.textContent, node.getAttribute("aria-checked")])`;
/** 问答抽屉：字幕列表里还有一个划词解释的抽屉，按标题认。 */
const qaSheet = `[...document.querySelectorAll(".sheet")].find((node) => node.querySelector(".overlay-title")?.textContent === "问答")`;
const SKIM = [
  ["速读", "true"],
  ["精读", "false"],
];
const STUDY = [
  ["速读", "false"],
  ["精读", "true"],
];

/** 按条件等；等不到时把侧边栏上的文字带进报错，看得出停在哪。 */
async function waitIn(panel, label, expression, timeoutMs) {
  try {
    return await panel.waitFor(label, expression, timeoutMs);
  } catch (error) {
    const shown = await panel.evaluate(appText).catch(() => "");
    throw new Error(`${error.message}\n侧边栏上显示：${shown.slice(0, 400)}`);
  }
}

// 无头 Chrome 里经调试协议发的鼠标事件落不进侧边栏，侧边栏里的点击都在页面里调 click()。
const tap = async (page, selector) => {
  const done = await page.evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return false; node.click(); return true; })()`);
  if (!done) throw new Error(`找不到 ${selector}`);
};

const clickText = (page, selector, text) =>
  page.evaluate(`(() => { const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) => item.textContent.includes(${JSON.stringify(text)})); if (!node) return false; node.click(); return true; })()`);

/**
 * 无头 Chrome 里写剪贴板可能被拒：把侧边栏的写剪贴板换成记下来，看复制了什么。几个测试共用同一个侧边栏，每次从空的记起。
 * 复制以后顶上一行说「已复制」，笔记层开着时在层里说。
 */
const recordClipboard = `(window.copiedTexts = [], navigator.clipboard.writeText = async (text) => { window.copiedTexts.push(text); }, true)`;
const copiedTexts = `window.copiedTexts ?? []`;
const copiedSaid = `[...document.querySelectorAll(".notice-text, .layer-toast")].some((node) => node.textContent === "已复制")`;

test("侧边栏：确认启用前只有启用说明，点启用以后说明怎么打开视频", async ({ open, openSidePanel }) => {
  const from = await open(LAUNCHER);
  const panel = await openSidePanel(from);
  await waitIn(panel, "启用说明", `${appText}.includes("简幕会读取哪些信息？")`);
  assert.equal(await panel.evaluate(`document.querySelectorAll(".mode").length`), 0, "确认前没有模式切换");
  // English 下启用说明的条目也是英文，整块说明里没有汉字；切回中文再往下走。
  const before = await setLanguage(panel, "en");
  try {
    await waitIn(panel, "界面换成英文", `document.documentElement.lang === "en"`);
    const lines = await panel.evaluate(`[...document.querySelectorAll(".activation .activation-lines li")].map((node) => node.textContent)`);
    assert.deepEqual([...lines].sort(), noticeLines(FULL_ACTIVATION_ITEMS, "en").map((line) => line.text).sort());
    assert.doesNotMatch(await panel.evaluate(`document.querySelector(".activation").innerText`), /[\u3400-\u9fff]/);
  } finally {
    await restoreSettings(panel, before);
  }
  await waitIn(panel, "界面换回中文", `document.documentElement.lang === "zh-CN"`);
  // 繁体下启用说明的条目是繁体那份，整块说明里没有简体专用字。
  const beforeHant = await setLanguage(panel, "zh-Hant");
  try {
    await waitIn(panel, "界面换成繁体", `document.documentElement.lang === "zh-Hant"`);
    const lines = await panel.evaluate(`[...document.querySelectorAll(".activation .activation-lines li")].map((node) => node.textContent)`);
    assert.deepEqual([...lines].sort(), noticeLines(FULL_ACTIVATION_ITEMS, "zh-Hant").map((line) => line.text).sort());
    const block = await panel.evaluate(`document.querySelector(".activation").innerText`);
    assert.deepEqual(simplifiedIn(block), [], block);
  } finally {
    await restoreSettings(panel, beforeHant);
  }
  await waitIn(panel, "界面换回简体", `document.documentElement.lang === "zh-CN"`);
  const size = await panel.evaluate("[innerWidth, innerHeight]");
  await panel.setWidth(340, 450);
  await tap(panel, ".activation-full summary");
  await waitIn(panel, "展开后的说明超过窗口高度", 'document.querySelector(".activation-full").open && document.documentElement.scrollHeight > innerHeight');
  await panel.evaluate(`(() => {
    const button = document.querySelector(".activation .button");
    button.scrollIntoView({ block: "center", behavior: "instant" });
    button.focus({ preventScroll: true });
  })()`);
  await waitIn(panel, "从说明末尾的启用按钮开始", 'scrollY > 0 && document.activeElement.matches(".activation .button")');
  await panel.pressEnter();
  await waitIn(panel, "没有视频时的说明", `${appText}.includes("打开 B 站或 YouTube 视频")`);
  await waitIn(panel, "从长说明末尾启用后，欢迎页从标题开始", 'scrollY === 0 && document.querySelector(".start-brand")?.getBoundingClientRect().top >= 0');
  await panel.setWidth(...size);
  // 测试构建里 YouTube 开关打开；没给过授权，认不出视频的页面都带启用按钮。
  await waitIn(panel, "YouTube 的启用按钮", `[...document.querySelectorAll(".state-block .button")].map((node) => node.textContent.trim()).join() === "在 YouTube 上启用"`);
  await waitIn(panel, "能找到独立的模型设置入口", '!!document.querySelector(".start-mode .button")');
  assert.match(await panel.evaluate(textOf(".start-mode")), /不用 API 密钥.*搜索字幕.*存笔记/);
  assert.ok(await panel.evaluate('document.documentElement.scrollHeight <= innerHeight || document.querySelector(".start").getBoundingClientRect().height > innerHeight - 60'));
});

test("侧边栏：没登录时也读到视频信息，长视频进速读；字幕那块说明原因，给重试和导入字幕文件，标题用读到的", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    const login = errorCopy("NEED_LOGIN");
    await waitIn(panel, "要登录的说明", `document.querySelector(".state-block .state-title")?.textContent === ${JSON.stringify(login.cause)}`);
    const state = await panel.evaluate(`({
      modes: ${modes},
      impact: document.querySelector(".state-block .state-impact")?.textContent,
      next: document.querySelector(".state-block .state-next")?.textContent,
      actions: [...document.querySelectorAll(".state-block .button")].map((button) => button.textContent),
      title: document.querySelector(".video-title")?.textContent ?? "",
      author: document.querySelector(".video-author")?.textContent ?? "",
    })`);
    assert.deepEqual(state.modes, SKIM);
    assert.deepEqual(state.actions, ["重试", "导入字幕文件"]);
    assert.equal(state.impact, login.impact);
    assert.equal(state.next, sharedTextOf("zh").setup.login);
    assert.equal(await panel.evaluate('document.querySelector(".notice[data-id=login], .guide-status") === null'), true, "登录方法只在重试旁边说一次");
    // 标签页标题里也带着视频标题：标题逐字相同、作者摆出来，才说明是读到的视频信息，不是退回标签页标题。
    assert.equal(state.title, FIRST_TITLE, "没登录也用读到的视频标题");
    assert.equal(state.author, FIRST_AUTHOR, "没登录也摆出读到的作者");

    // English 下同一块的原因、影响、下一步和按钮是英文。
    const english = errorCopy("NEED_LOGIN", undefined, "en");
    const before = await setLanguage(panel, "en");
    try {
      await waitIn(panel, "要登录的说明换成英文", `document.querySelector(".state-block .state-title")?.textContent === ${JSON.stringify(english.cause)}`);
      const shown = await panel.evaluate(`({
        impact: document.querySelector(".state-block .state-impact")?.textContent,
        next: document.querySelector(".state-block .state-next")?.textContent,
        actions: [...document.querySelectorAll(".state-block .button")].map((button) => button.textContent),
      })`);
      assert.deepEqual(shown, { impact: english.impact, next: sharedTextOf("en").setup.login, actions: ["Try again", "Import subtitle file"] });
    } finally {
      await restoreSettings(panel, before);
    }

    // 繁体下同一块的原因、影响、下一步和按钮是繁体。
    const hant = errorCopy("NEED_LOGIN", undefined, "zh-Hant");
    const beforeHant = await setLanguage(panel, "zh-Hant");
    try {
      await waitIn(panel, "要登录的说明换成繁体", `document.querySelector(".state-block .state-title")?.textContent === ${JSON.stringify(hant.cause)}`);
      const shown = await panel.evaluate(`({
        impact: document.querySelector(".state-block .state-impact")?.textContent,
        next: document.querySelector(".state-block .state-next")?.textContent,
        actions: [...document.querySelectorAll(".state-block .button")].map((button) => button.textContent),
      })`);
      assert.deepEqual(shown, { impact: hant.impact, next: SHARED_HANT.setup.login, actions: [PANEL_HANT.retry, PANEL_HANT.transcript.importFile] });
      assert.deepEqual(simplifiedIn([hant.cause, hant.impact, hant.next].join("")), []);
    } finally {
      await restoreSettings(panel, beforeHant);
    }
  });
});

const pressAtFocus = (page, key) => page.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }))`);

// 给已有文件控件一份读不出字幕的 SRT，触发实际导入失败，不打开系统文件选择器。
const importInvalid = (panel) => panel.evaluate(`(() => {
  const input = document.querySelector('input[type=file][accept*=".srt"]');
  const transfer = new DataTransfer();
  transfer.items.add(new File(["no timestamps"], "sample.srt", { type: "text/plain" }));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
})()`);

test("侧边栏：长提示能用键盘读完。问答或笔记打开时只在上层显示，关提示后焦点留在原来的控件", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    const size = await panel.evaluate("[innerWidth, innerHeight]");
    await waitIn(panel, "有导入控件", '!!document.querySelector(\'input[type=file][accept*=".srt"]\')');
    const before = await setLanguage(panel, "en");
    try {
      await waitIn(panel, "英文界面", 'document.documentElement.lang === "en"');
      await panel.setReducedMotion(true);
      await panel.setWidth(Math.min(...PANEL_WIDTHS), Math.max(...PANEL_WIDTHS));
      await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: Math.max(...UI_FONT_SCALES) });
      const expected = errorCopy("UNSUPPORTED_FILE", "NO_CUES", "en").cause;
      for (const [open, dialog, input] of [
        [".mode-row .icon-button", ".layer[open]", ".layer[open] .segment"],
        [".dock .icon-button", ".sheet[open]", ".sheet[open] .qa-form input"],
      ]) {
        await panel.evaluate('document.querySelector(".ask-entry input").focus({ preventScroll: true }), true');
        await importInvalid(panel);
        await waitIn(panel, "长消息不计时并能滚动", `(() => {
          const text = document.querySelector(".panel-top .notice[data-pinned] .notice-text");
          return text?.textContent.startsWith(${JSON.stringify(expected)}) && text.tabIndex === 0 && text.scrollHeight > text.clientHeight;
        })()`);
        assert.ok(await panel.evaluate('document.activeElement.matches(".ask-entry input")'), "消息没有抢焦点");
        assert.equal(await panel.evaluate('document.querySelector(".notice-slot").getAttribute("aria-live")'), "polite");
        await panel.evaluate('document.querySelector(".notice-text").focus(), true');
        await panel.press("End");
        await waitIn(panel, "正文能滚到底", '(() => { const n = document.querySelector(".notice-text"); return n.scrollTop + n.clientHeight >= n.scrollHeight - 1; })()');
        await tap(panel, open);
        await waitIn(panel, "上层接过提示", `document.querySelector("${dialog} .layer-toast[data-pinned] .notice-text")?.tabIndex === 0 && !!document.querySelector("${input}")`);
        assert.equal(await panel.evaluate('document.querySelectorAll(\'[data-id^="toast-"]\').length'), 1);
        assert.equal(await panel.evaluate(`document.querySelector("${dialog} .layer-status").getAttribute("aria-live")`), "off", "同一条提示不重播");
        const geometry = await panel.evaluate(`(() => {
          const box = document.querySelector("${dialog} .layer-toast");
          const text = box.querySelector(".notice-text");
          return { focus: text.tabIndex, height: box.clientHeight, viewport: innerHeight, overflow: text.scrollWidth - text.clientWidth };
        })()`);
        assert.equal(geometry.focus, 0, JSON.stringify(geometry));
        assert.ok(geometry.height < geometry.viewport / 2 && geometry.overflow <= 1, JSON.stringify(geometry));
        await panel.evaluate(`document.querySelector("${input}").focus(), document.querySelector("${dialog} .layer-toast .icon-button").focus(), true`);
        assert.equal((await panel.focused())?.label, "Dismiss notification");
        assert.equal(await pressAtFocus(panel, "Escape"), false);
        await waitIn(panel, "仅收起消息，焦点回到同一层", `!document.querySelector(".layer-toast") && document.activeElement.matches("${input}")`);
        await tap(panel, dialog + " .overlay-head .icon-button");
        await waitIn(panel, "弹层已关", `!document.querySelector("${dialog}")`);
      }
    } finally {
      await panel.setReducedMotion(false);
      await panel.setWidth(...size);
      await restoreSettings(panel, before);
    }
  });
});

const typeSearch = (page, text) => page.call(`(value) => {
  const input = document.querySelector(".search-row input");
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}`, text);

test("侧边栏：登录以后长视频进速读，还没有概览时下面接着字幕；搜索只留命中的段落并高亮", async (ctx) => {
  // 等模拟登录页加载完，避免刚创建标签页就关掉，登录状态还没写入。
  await ctx.openPage(PROBE.login);
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕列出来", `${textOf(".cue-text")}.includes("样例台词二")`);
    assert.deepEqual(await panel.evaluate(modes), SKIM);
    assert.equal(await panel.evaluate(`Boolean(document.querySelector(".skim .skim-transcript .cues"))`), true, "字幕摆在速读里");
    // 速读里的字幕不跟着播放滚动：知道播放位置以后出「回到当前句」，侧边栏没被拉下去。
    await waitIn(panel, "知道播放位置", `Boolean(document.querySelector(".follow-pill[data-shown]"))`);
    assert.equal(await panel.evaluate("scrollY"), 0, "侧边栏没被字幕拉着滚");
    // 往下滚，模式切换吸在顶上。
    await panel.evaluate(`(document.querySelector(".panel").style.minHeight = "3000px", scrollTo(0, 2000), true)`);
    await waitIn(panel, "滚下去了", "scrollY > 0");
    assert.ok(Math.abs(await panel.evaluate(`document.querySelector(".mode-row").getBoundingClientRect().top`)) < 1, "模式切换吸在顶上");
    await panel.evaluate(`(document.querySelector(".panel").style.minHeight = "", scrollTo(0, 0), true)`);
    assert.match(await panel.evaluate(textOf(".toolbar-count")), /^共 \d+ 段$/);
    // 自造的语音识别字幕没有标点：一段里的两行原始字幕分开显示，拼起来的文字和原文一样，划词解释取的上下文不变。
    const firstCue = await panel.evaluate(`(() => { const cue = document.querySelector(".cue-text"); return { lines: [...cue.querySelectorAll(".cue-line")].map((line) => line.textContent), text: cue.textContent }; })()`);
    assert.deepEqual(firstCue, { lines: ["样例台词一", "样例台词二"], text: "样例台词一样例台词二" });
    const search = ".search-row input";
    await panel.evaluate(`document.querySelector(".ask-entry input").focus(), true`);
    assert.equal(await pressAtFocus(panel, "/"), true, "问答输入框里能输入斜杠");
    assert.equal(await panel.evaluate(`document.activeElement.matches(".ask-entry input") && !document.querySelector("${search}")`), true);
    await panel.evaluate(`document.querySelector(".cue-time").focus(), true`);
    assert.equal(await pressAtFocus(panel, "/"), false);
    await waitIn(panel, "斜杠聚焦字幕搜索", `document.activeElement.matches("${search}")`);
    await typeSearch(panel, "台词二");
    await waitIn(panel, "只留命中的段落", `document.querySelectorAll(".cue").length === 1 && document.querySelector(".cue mark")?.textContent === "台词二"`);
    assert.equal(await panel.evaluate(`document.querySelector(".cue mark")?.closest(".cue-line")?.textContent`), "样例台词二", "高亮落在第二行里");
    assert.equal(await panel.evaluate(textOf(".search-count")), "找到 1 段");
    assert.ok(await panel.evaluate(`document.querySelector(".follow-pill").getBoundingClientRect().top >=
      document.querySelector(".cue").getBoundingClientRect().bottom - 1`), "回到当前句不会遮住唯一一段字幕");
    await panel.evaluate(recordClipboard);
    await panel.evaluate(`(() => {
      const mark = document.querySelector(".cue mark");
      getSelection().selectAllChildren(mark);
      mark.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    })()`);
    await waitIn(panel, "可以复制第二行中的选文", '!!document.querySelector(".explain-pick button")');
    assert.ok(await clickText(panel, ".explain-pick button", "复制引用"));
    await waitIn(panel, "引用已写入", "window.copiedTexts.length === 1");
    assert.match((await panel.evaluate(copiedTexts))[0], /^> 台词二\n\n\[.*9:57\]\(.*[?&]t=597\)$/, "取原行起点，不能回到整段的开头");
    await panel.evaluate(`document.querySelector("${search}").focus(), true`);
    assert.equal(await pressAtFocus(panel, "/"), true, "搜索框自己能输入斜杠");
    assert.equal(await pressAtFocus(panel, "Escape"), false);
    await waitIn(panel, "搜索收起并恢复全部段落", `!document.querySelector("${search}") && !document.querySelector(".cue mark")`);
    await waitIn(panel, "搜索按钮可用", `Boolean(document.querySelector("button[aria-label='搜索字幕']"))`);
    assert.equal((await panel.focused())?.label, "搜索字幕");
    await tap(panel, "button[aria-label='搜索字幕']");
    await waitIn(panel, "再次打开时搜索词已清空", `document.activeElement.matches("${search}") && document.activeElement.value === ""`);
    await typeSearch(panel, "这里没有这一句");
    await waitIn(panel, "筛选后当前句不在列表里", '!document.querySelector(".cue") && !!document.querySelector(".follow-pill[data-shown]")');
    await tap(panel, ".follow-pill");
    await waitIn(panel, "退出搜索，焦点和跟随回到当前句", `!document.querySelector("${search}, .follow-pill[data-shown]") && document.activeElement.matches(".cue[data-active] .cue-time")`);
  });
});

test("侧边栏：鼠标悬停或焦点还在短提示上时不收走，离开后才接着倒计时", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕列表", '!!document.querySelector(".cue")');
    // 复用的无头侧边栏可能仍报 hidden。只在此用例模拟可见性变化，结束后还给浏览器。
    const visibility = (value) => panel.call(`(state) => {
      if (state) Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
      else delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
      return true;
    }`, value);
    const beyondFourSeconds = () => panel.evaluate("new Promise(done => setTimeout(() => done(true), 4200))");
    const current = 'document.querySelector(\'.notice[data-id^="toast-"]\')';
    try {
      await visibility("visible");
      await panel.evaluate(recordClipboard);
      await tap(panel, ".toolbar [aria-label='更多字幕操作']");
      assert.ok(await clickText(panel, ".menu-item", "复制全部字幕"));
      await waitIn(panel, "出现可关闭的短提示", `${current}?.querySelector(".notice-text").textContent === "已复制全部字幕"`);
      await panel.evaluate(`${current}.dispatchEvent(new MouseEvent("mouseenter"))`);
      await beyondFourSeconds();
      assert.ok(await panel.evaluate(`!!${current}`), "悬停期间不关闭");
      await panel.evaluate(`${current}.querySelector(".icon-button").focus(), ${current}.dispatchEvent(new MouseEvent("mouseleave"))`);
      await beyondFourSeconds();
      assert.ok(await panel.evaluate(`${current}?.contains(document.activeElement)`), "鼠标移开后键盘仍能操作");
      await visibility("hidden");
      await panel.evaluate('document.querySelector(".ask-entry input").focus(), true');
      await beyondFourSeconds();
      assert.ok(await panel.evaluate(`!!${current}`), "隐藏期间不关闭");
      await visibility("visible");
      await waitIn(panel, "短提示自动收起", `!${current}`);
      assert.ok(await panel.evaluate('document.activeElement.matches(".ask-entry input")'), "收起时不抢焦点");
    } finally {
      await visibility(null);
    }
  });
});

test("侧边栏：未配置模型也能主动评分，键盘改分、重新打开、撤销和设置页清空", async (ctx) => {
  const stored = `fixtureStore.area.get("${RATINGS_STORAGE_KEY}").then((data) => data["${RATINGS_STORAGE_KEY}"] ?? [])`;
  async function show(panel) {
    await waitIn(panel, "我的评分入口", 'Boolean(document.querySelector(".rating-trigger"))');
    await tap(panel, ".rating-trigger");
    await waitIn(panel, "五颗星", 'document.querySelectorAll(".rating-choice input").length === 5');
    assert.match(await panel.evaluate(textOf(".rating-sheet")), /只在本机/);
  }
  const pick = async (panel, value) => {
    await panel.evaluate(`document.querySelector('.rating-choice input[value="${value}"]').focus(), true`);
    await panel.press(" ");
    await waitIn(panel, "已更新星级", `document.querySelector(".rating-trigger").textContent.includes("${value}")`);
  };
  const from = await ctx.open(LAUNCHER);
  try {
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "能聚焦评分入口", '!!document.querySelector(".rating-trigger")');
      await panel.evaluate('document.querySelector(".rating-trigger").focus(), true');
      await panel.pressEnter();
      await waitIn(panel, "评分已打开", '!!document.querySelector(".rating-sheet")');
      assert.equal(await pressAtFocus(panel, "Escape"), false);
      await waitIn(panel, "不必先进入星级就能关闭", '!document.querySelector(".rating-sheet") && document.activeElement.matches(".rating-trigger")');
      await show(panel);
      assert.deepEqual(await panel.worker(stored), [], "打开未写入");
      await tap(panel, ".rating-choice input");
      assert.deepEqual(await panel.worker(stored), [], "脚本点击不记偏好");
      await pick(panel, 4);
      await panel.press("ArrowRight");
      await waitIn(panel, "方向键改成五星", 'document.querySelector(".rating-trigger").textContent.includes("5")');
      const saved = await panel.worker(stored);
      assert.equal(saved.length, 1);
      assert.equal(saved[0].stars, 5);
      assert.ok(!JSON.stringify(saved).includes(FIRST_ID));
    });
    await withVideo(ctx, async (panel) => {
      await show(panel);
      assert.equal(await panel.evaluate('document.querySelector(".rating-choice :checked")?.value'), "5");
      await panel.evaluate('document.querySelector(".rating-controls button").focus(), true');
      await panel.pressEnter();
      await waitIn(panel, "已撤销评分", '!document.querySelector(".rating-controls button")');
      assert.deepEqual(await panel.worker(stored), []);
      await pick(panel, 2);
    });
    const options = await ctx.open("pages/options.html");
    await options.waitFor("评分数量", `${textOf("#personal-ratings .hint")}.includes("已评 1 个视频")`);
    assert.equal(await options.evaluate('document.querySelector("#personal-ratings details")?.open'), false, "只看设置不先展开偏好");
    assert.equal(await options.evaluate('document.querySelector(".rating-impact")'), null);
    await options.click("#personal-ratings summary");
    await options.waitFor("未识别类型时只提示频道", `${textOf("#personal-ratings details")}.includes("未识别出视频类型")`);
    const course = { ...((await options.worker(stored))[0]), kind: "course", stars: 5 };
    const others = [
      { ...course, video: "a".repeat(64) },
      { ...course, video: "b".repeat(64), kind: "review", stars: 1 },
      { ...course, video: "c".repeat(64), kind: "music", stars: 3, channel: null },
    ];
    await options.worker(`fixtureStore.area.set({ [${JSON.stringify(RATINGS_STORAGE_KEY)}]: ${JSON.stringify([course, ...others])} }).then(() => true)`);
    await options.click("#personal-ratings summary");
    await options.waitFor("收起不保留分项", '!document.querySelector("#personal-ratings details").open && !document.querySelector(".rating-impact")');
    await options.click("#personal-ratings summary");
    await options.waitFor("按类型读取本机偏好", 'document.querySelectorAll(".rating-impact li").length === 3');
    const impacts = '[...document.querySelectorAll(".rating-impact li")].map(node => [...node.querySelectorAll("span")].map(part=>part.textContent))';
    assert.deepEqual(await options.evaluate(impacts), [["课程", "2 个", "+0.2"], ["音乐", "1 个", "0.0"], ["评测", "1 个", "−0.1"]]);
    assert.match(await options.evaluate(textOf("#personal-ratings details")), /1 个频道/);
    assert.equal((await options.worker(stored)).length, 4, "读汇总没有写入");
    const previous = await setLanguage(options, "en");
    try {
      await options.waitFor("偏好英文", `${textOf("#personal-ratings details")}.includes("courses")`);
      assert.equal((await options.evaluate(impacts))[1][1], "1 video");
      await setLanguage(options, "zh-Hant");
      await options.waitFor("偏好繁体", `${textOf("#personal-ratings details")}.includes("課程")`);
    } finally {
      await restoreSettings(options, previous);
    }
    await options.waitFor("偏好简体", `${textOf("#personal-ratings details")}.includes("课程")`);
    await options.waitFor("偏好图完整展开后再点下方按钮", `(() => {
      const details = document.querySelector("#personal-ratings details");
      return details.open && details.getBoundingClientRect().bottom + 1 >= details.querySelector(".rating-impact").getBoundingClientRect().bottom;
    })()`);
    await options.click("#personal-ratings button");
    await options.waitFor("评分清空要确认", 'Boolean(document.querySelector("#personal-ratings .confirm"))');
    assert.equal((await options.worker(stored)).length, 4);
    // 只中断本次汇总刷新。后台仍按正常流程清空本机样例评分。
    await options.evaluate(`(() => {
      const original = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = (message, ...args) => ["ratings.count", "ratings.summary"].includes(message?.type)
        ? Promise.resolve({ ok: false, code: "UNREACHABLE" })
        : original.call(chrome.runtime, message, ...args);
      window.restoreRatingRead = () => { chrome.runtime.sendMessage = original; };
      return true;
    })()`);
    try {
      await options.click("#personal-ratings .confirm .actions button");
      await options.waitFor("清空成功但读取最新数量失败", `${textOf("#personal-ratings [role=alert]")}.includes("无法核对最新数量")`);
      assert.deepEqual(await options.worker(stored), []);
      assert.doesNotMatch(await options.evaluate(textOf("#personal-ratings")), /已评 4 个视频|清空个人评分/);
      assert.equal(await options.evaluate('document.querySelector("#personal-ratings details")'), null);
    } finally {
      await options.evaluate("window.restoreRatingRead(), delete window.restoreRatingRead");
    }
    await options.click("#personal-ratings [role=alert] button");
    await options.waitFor("评分清空", `${textOf("#personal-ratings .hint")}.includes("已评 0 个视频")`);
    assert.deepEqual(await options.worker(stored), []);
    assert.equal(await options.evaluate('document.querySelector("#personal-ratings details")'), null, "清空后不留旧偏好");
  } finally {
    await from.worker(`fixtureStore.area.remove("${RATINGS_STORAGE_KEY}").then(() => true)`);
  }
});

test("侧边栏：搜索字幕时，译文、整理后的字幕和原始字幕都能作为命中行显示", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕列出来", `Boolean(document.querySelector(".cue"))`);
    const read = await panel.evaluate(`chrome.runtime.sendMessage({ type: "transcript.get", req: { video: ${JSON.stringify(VIDEO)}, mode: "cache-only" } })`);
    assert.equal(read.ok, true);
    const { ref, segments } = read.value.transcript;
    const hash = await textFingerprint(segments[0].text);
    const record = (target, text) => ({
      id: translationId(ref, target), video: VIDEO, transcript: ref, target, segments: { [hash]: text },
      derived: { basis: { source: "transcript", transcript: ref }, gen: { feature: target === "tidy" ? "tidy" : "rewrite", promptVersion: "p", model: "sample", effort: "off" } }, updatedAt: 1,
    });
    const records = [record("en", "A painted moon"), record("tidy", "样例旁白。")];
    await editDatabase(panel, { translations: records });
    try {
      await panel.reload();
      await waitIn(panel, "缓存的整理结果显示", `${textOf(".cue-text")}.includes("样例旁白。")`);
      await pressAtFocus(panel, "/");
      await waitIn(panel, "搜索框打开", `document.activeElement.matches(".search-row input")`);
      await typeSearch(panel, "台词二");
      await waitIn(panel, "原始字幕的命中行高亮", `document.querySelector(".cue-sub mark")?.textContent === "台词二"`);
      await typeSearch(panel, "moon");
      await waitIn(panel, "译文的命中行高亮", `document.querySelector(".cue-sub mark")?.textContent === "moon"`);
      assert.equal(await panel.evaluate(textOf(".cue-text")), "样例旁白。");
      for (const themeMode of ["light", "dark"]) {
        await panel.setAppearance({ accentTheme: "band", themeMode, uiFontScale: 100 });
        const ratio = await panel.contrastOf(".cue-sub mark");
        assert.ok(ratio >= 4.5, `色带主题 ${themeMode} 下译文命中字的对比度只有 ${ratio}:1`);
      }
      await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 100 });
      await waitIn(panel, "可以切回原始字幕", `${textOf(".tidy-row button")}.includes("看原始字幕")`);
      assert.ok(await clickText(panel, ".tidy-row button", "看原始字幕"));
      await typeSearch(panel, "旁白");
      await waitIn(panel, "收起的整理结果也高亮", `document.querySelector(".cue-sub mark")?.textContent === "旁白"`);
      assert.equal(await panel.evaluate(textOf(".cue-text")), segments[0].text);
    } finally {
      await editDatabase(panel, {}, { translations: records.map(({ id }) => id) });
    }
  });
});

test("侧边栏：重开后恢复这个视频的双语显示，缺译文的段保留原文，不发起翻译", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    const button = ".toolbar .menu-anchor:has([aria-label='字幕视图']) > button";
    const list = "[aria-label='字幕视图']:popover-open";
    await waitIn(panel, "字幕和视图按钮出现", `Boolean(document.querySelector(".cue-text") && document.querySelector(${JSON.stringify(button)}))`);
    const send = (type, req) => panel.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type, req })})`);
    const first = "画室里的学生拿起画笔在白纸上描出月光落在河面时最明亮的那道银色轮廓。";
    const second = "窗外的月亮升高了。";
    const srt = `1\n00:00:01,000 --> 00:00:07,000\n${first}\n\n2\n00:00:28,000 --> 00:00:32,000\n${second}\n`;
    let recordId;
    const settings = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
    const session = await panel.evaluate(`chrome.storage.session.get(${JSON.stringify([TRANSCRIPT_MODES_KEY, API_KEY_SESSION_KEY])})`);
    const stored = await storedSettings(ANTHROPIC);
    try {
      assert.equal((await send("imports.add", { video: VIDEO, fileName: "月光.srt", text: srt })).ok, true);
      const read = await send("transcript.get", { video: VIDEO, mode: "full" });
      assert.equal(read.ok, true);
      const { ref, segments } = read.value.transcript;
      assert.deepEqual(segments.map(({ text }) => text), [first, second]);
      const hash = await textFingerprint(first);
      recordId = translationId(ref, "en");
      const translated = "Moonlight on the water.";
      await editDatabase(panel, { translations: [{
        id: recordId, video: VIDEO, transcript: ref, target: "en", segments: { [hash]: translated },
        derived: { basis: { source: "transcript", transcript: ref }, gen: { feature: "rewrite", promptVersion: "p", model: "sample", effort: "off" } }, updatedAt: 1,
      }] });
      await panel.reload();
      // 工具栏可能比字幕晚一拍渲染出来，点之前连按钮一起等。
      await waitIn(panel, "样例的两段字幕和视图按钮出现", `${textOf(".cue-text")} === ${JSON.stringify(first + "\n" + second)} && Boolean(document.querySelector(${JSON.stringify(button)}))`);
      await tap(panel, button);
      await waitIn(panel, "双语选项出现", `${textOf(list + " .menu-label")}.includes("双语")`);
      const menuHints = `(() => {
        const menu = document.querySelector(${JSON.stringify(list)});
        const ids = [...menu.querySelectorAll(".menu-item")].map(item => item.getAttribute("aria-describedby"));
        const hints = menu.querySelectorAll(".menu-group-hint");
        return hints.length === 1 && hints[0].innerText.includes("额度") && !ids[0] && ids[1] === hints[0].id && ids[2] === ids[1];
      })()`;
      assert.equal(await panel.evaluate(menuHints), true, "原文模式也为译文和双语共用一条费用提示");
      assert.ok(await clickText(panel, list + " .menu-item", "双语"));
      const remembered = `chrome.runtime.sendMessage({ type: "transcript.displayMode", req: { video: ${JSON.stringify(VIDEO)} } }).then((reply) => reply.value?.mode)`;
      await waitIn(panel, "已记住双语", `${remembered}.then((mode) => mode === "bilingual")`);
      // 要到设置页去改的错：那一句下面跟着「打开设置」；没设置好时不摆「继续翻译」。
      await waitIn(panel, "第一次主动翻译因服务未设置而结束", `${textOf(".cue-tools .settings-exit .button")} === "打开设置"`);
      assert.equal(await panel.evaluate(`${textOf(".cue-tools .progress-row .button")}.includes("继续翻译")`), false);
      await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}), chrome.storage.session.set(${JSON.stringify(stored.session)})]).then(() => true)`);
      const since = ctx.requests.length;
      await panel.reload();
      await waitIn(panel, "双语恢复，只有第一段显示译文，第二段保留原文", `${textOf(button)} === "双语" && ${textOf(".cue:first-child .cue-sub")} === ${JSON.stringify(translated)} && ${textOf(".cue:nth-child(2) .cue-text")} === ${JSON.stringify(second)} && !document.querySelector(".cue:nth-child(2) .cue-sub")`);
      const hints = await panel.evaluate('[...document.querySelectorAll(".cue-tools .menu-anchor:last-child .menu-hint")].map(node => node.textContent)');
      assert.equal(hints.filter(text => text.includes("1 段未翻译，保留原文")).length, 2, "复制和 SRT 都标明未译段落");
      await tap(panel, button);
      await waitIn(panel, "再次点双语会用额度", menuHints);
      assert.ok(await stillFalse(() => ctx.requests.slice(since).some((item) => "kind" in item), 20), `恢复双语以后的模型请求：${ctx.requests.slice(since).flatMap((item) => item.kind ?? [])}`);
    } finally {
      if (recordId) await editDatabase(panel, {}, { translations: [recordId] });
      await send("imports.remove", { video: VIDEO });
      await panel.evaluate(`chrome.storage.session.remove(${JSON.stringify([TRANSCRIPT_MODES_KEY, API_KEY_SESSION_KEY])}).then(() => chrome.storage.session.set(${JSON.stringify(session)}))`);
      await panel.evaluate(`chrome.storage.local.set(${JSON.stringify(settings)})`);
    }
  });
});

test("侧边栏：前后查找按段计数，复制多段选文只附起点链接，不用密钥也不请求模型", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    const send = (type, req) => panel.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type, req })})`);
    const middle = "保持两次查询的数据量和过滤条件一致，记录每次扫描行数和执行耗时。";
    const text = `1\n00:00:07,000 --> 00:00:20,000\n在长视频里找到慢查询的讲解，第一个问题是如何设计索引，接着再看怎样调整索引。\n\n2\n00:00:34,000 --> 00:00:48,000\n${middle}\n\n3\n00:12:02,000 --> 00:12:06,000\n验证索引。\n`;
    const before = ctx.requests.length;
    assert.equal((await send("imports.add", { video: VIDEO, fileName: "测试.srt", text })).ok, true);
    try {
      await panel.reload();
      await waitIn(panel, "读到三段字幕", 'document.querySelectorAll(".cue-text").length === 3');
      await panel.evaluate(recordClipboard);
      await tap(panel, "button[aria-label='搜索字幕']");
      await waitIn(panel, "搜索框有焦点", 'document.activeElement.matches(".search-row input")');
      await typeSearch(panel, "索引");
      await waitIn(panel, "三个命中分布在两段", 'document.querySelectorAll(".cue mark").length === 3 && !!document.querySelector(".match-steps")');
      assert.equal(await panel.evaluate(textOf(".search-count")), "找到 2 段");
      const current = 'document.querySelector(".cue[data-match]")?.dataset.index';
      await panel.evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key:"Enter", isComposing:true, bubbles:true }))');
      assert.equal(await panel.evaluate(current), undefined);
      await panel.pressEnter();
      await waitIn(panel, "回车定位首个命中", `${current} === "0"`);
      await panel.evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key:"Enter", shiftKey:true, bubbles:true }))');
      await waitIn(panel, "反向回绕保留原下标", `${current} === "2"`);
      assert.equal(await panel.evaluate(textOf(".search-count")), "第 2 / 2 段");
      await tap(panel, ".match-steps button:last-child");
      await waitIn(panel, "下一个回到开头", `${current} === "0"`);
      await tap(panel, ".match-steps button:first-child");
      await waitIn(panel, "上一个回到末尾", `${current} === "2"`);
      await pressAtFocus(panel, "Escape");
      await waitIn(panel, "退出搜索恢复字幕", 'document.querySelectorAll(".cue-text").length === 3 && !document.querySelector(".cue[data-match]")');
      const selectPassage = () => panel.evaluate(`(() => {
        const cues = document.querySelectorAll(".cue-text"), range = document.createRange();
        range.setStart(cues[0].firstChild, cues[0].textContent.length - 3);
        range.setEnd(cues[2].firstChild, 4);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        cues[2].dispatchEvent(new MouseEvent("mouseup", {bubbles:true}));
      })()`);
      await selectPassage();
      await waitIn(panel, "可以复制引用", `${textOf(".explain-pick")}.includes("复制引用")`);
      await panel.evaluate('window.previousWrite = navigator.clipboard.writeText; navigator.clipboard.writeText = async () => { throw Error("blocked") }; true');
      assert.ok(await clickText(panel, ".explain-pick button", "复制引用"));
      await waitIn(panel, "写剪贴板失败时保留选区", 'document.querySelector(".notice-text")?.textContent.includes("没能复制") && !!document.querySelector(".explain-pick")');
      await panel.evaluate('navigator.clipboard.writeText = window.previousWrite; delete window.previousWrite; true');
      assert.ok(await clickText(panel, ".explain-pick button", "复制引用"));
      await waitIn(panel, "成功后收起浮条", 'window.copiedTexts.length === 1 && !document.querySelector(".explain-pick")');
      const [clip] = await panel.evaluate(copiedTexts);
      assert.ok(clip.startsWith(`> 索引。\n> ${middle}\n> 验证索引\n\n[`), clip);
      assert.ok(clip.includes("导入字幕 · 0:07](") && clip.endsWith("t=7)"), clip);
      assert.ok(!clip.includes("测试.srt"));
      await selectPassage();
      await waitIn(panel, "选文还可单独请模型解释", '!!document.querySelector(".explain-pick button")');
      assert.ok(await clickText(panel, ".explain-pick button", "AI 解释"));
      await waitIn(panel, "未设置服务时能从解释抽屉前往设置", `${textOf('dialog[open] .settings-exit button')} === "打开设置"`);
      assert.equal(ctx.requests.slice(before).filter(item => "kind" in item).length, 0);
    } finally {
      await send("imports.remove", { video: VIDEO });
    }
  });
});

test("侧边栏：字幕选区能直接存笔记，保留选中文字和所在段起点", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    const send = (type, req) => panel.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type, req })})`);
    const sample = "纸上画着半轮明月。";
    const selection = "半轮明月";
    const srt = `1\n00:00:37,000 --> 00:00:42,000\n${sample}\n`;
    const selectWords = () => panel.call(`(sample, words) => {
      const cue = [...document.querySelectorAll(".cue-text")].find((item) => item.textContent === sample);
      const start = sample.indexOf(words);
      const range = document.createRange();
      range.setStart(cue.firstChild, start);
      range.setEnd(cue.firstChild, start + words.length);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      cue.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }`, sample, selection);
    const action = (label) => `[...document.querySelectorAll(".explain-pick button")].find((button) => button.textContent === ${JSON.stringify(label)} && !button.disabled)`;
    const notes = `chrome.runtime.sendMessage({ type: "notes.list", req: { video: ${JSON.stringify(VIDEO)} } }).then((reply) => reply.value.notes)`;
    const before = await panel.evaluate(notes);
    const settings = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
    const stored = await storedSettings(ANTHROPIC);
    assert.equal((await send("imports.add", { video: VIDEO, fileName: "选区.srt", text: srt })).ok, true);
    try {
      await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}), chrome.storage.session.set(${JSON.stringify(stored.session)})]).then(() => true)`);
      await panel.reload();
      await waitIn(panel, "选区样例显示", `${textOf(".cue-text")} === ${JSON.stringify(sample)}`);
      await selectWords();
      await waitIn(panel, "选区有解释和摘录到笔记", `Boolean(${action("AI 解释")} && ${action("摘录到笔记")})`);
      const since = ctx.requests.length;
      // 在浮条上松开鼠标时，选区可能已经收起；松开的事件还会冒泡到字幕列表。
      await panel.evaluate(`(() => {
        const button = ${action("摘录到笔记")};
        button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        getSelection().removeAllRanges();
        button.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      })()`);
      await waitIn(panel, "松开鼠标后仍可摘录", `Boolean(${action("摘录到笔记")})`);
      assert.ok(await clickText(panel, ".explain-pick button", "摘录到笔记"));
      const saved = await panel.waitFor("选中文字已存入笔记", `${notes}.then((rows) => rows.find((row) => row.text === ${JSON.stringify(selection)}))`);
      assert.equal(saved.atSec, 37);
      assert.equal(saved.quote, undefined);
      // 存过笔记的那句带上标记；荧光笔主题把它用荧光笔划出来，别的主题不划。
      await waitIn(panel, "存过笔记的那句标出来", `[...document.querySelectorAll(".cue[data-saved='true'] .cue-text")].some((node) => node.textContent === ${JSON.stringify(sample)})`);
      const stroke = `getComputedStyle(document.querySelector(".cue[data-saved='true'] .cue-text")).textDecorationLine`;
      await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 100 });
      assert.equal(await panel.evaluate(stroke), "underline", "荧光笔主题划出来");
      await panel.setAppearance({ accentTheme: "timecode", themeMode: "light", uiFontScale: 100 });
      assert.equal(await panel.evaluate(stroke), "none", "别的主题不划");
      await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 100 });
      assert.ok(await stillFalse(() => ctx.requests.slice(since).some((item) => "kind" in item), 20), "存笔记不请求模型");
    } finally {
      const added = (await panel.evaluate(notes)).filter((row) => !before.some((old) => old.id === row.id));
      for (const row of added) await send("notes.delete", { id: row.id });
      await send("imports.remove", { video: VIDEO });
      await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify(settings)}), chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)})]).then(() => true)`);
    }
  });
});

test("侧边栏：速读还没有概览时先摆官方总结；没设置 AI 服务时「生成概览」的位置是能点的「设置 AI 服务」，本窗口全部生成和整理字幕先不摆", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    await waitIn(panel, "官方总结", `${textOf(".guide-summary")}.includes("这是自造的样例总结。")`);
    assert.equal(await panel.evaluate(`document.querySelector(".guide .section-title")?.textContent`), "B 站官方总结");
    await waitIn(panel, "设置 AI 服务的主按钮", `[...document.querySelectorAll(".ai-overview .button")].some((node) => node.textContent === "设置 AI 服务" && !node.disabled && node.dataset.variant === "primary")`);
    const shown = await panel.evaluate(`({
      generate: [...document.querySelectorAll(".button")].some((node) => node.textContent === "生成概览"),
      batch: Boolean(document.querySelector(".batch-start, .batch-bar")),
      tidy: Boolean(document.querySelector(".tidy-row .button")),
      reasons: document.querySelectorAll(".ai-overview .control-reason").length,
      exportStudy: [...document.querySelectorAll(".ai-overview .button")].some((node) => node.textContent === "导出学习稿"),
    })`);
    assert.deepEqual(shown, { generate: false, batch: false, tidy: false, reasons: 0, exportStudy: true }, "有官方总结可导，导出学习稿摆着");
    assert.equal(await panel.evaluate(`document.querySelector(".mode-view")?.getAttribute("aria-label")`), "速读");
    assert.ok((await panel.evaluate(textOf(".outline-title"))).includes("样例小节"), "官方总结的提纲也在");
  });
});

const OPTIONS_PATH = "/pages/options.html";
const optionsView = `chrome.extension.getViews({ type: "tab" }).find((view) => view.location.pathname === ${JSON.stringify(OPTIONS_PATH)})`;
/** 设置页「AI 服务」一节的顶边在视口里的位置、页面滚了多少、地址里还带不带节名；设置页没开或没渲染出这一节时是 null。滚到那一节后顶边可能差不到一像素，按零算。 */
const aiSectionAt = `(() => { const view = ${optionsView}; const top = view?.document.getElementById("ai-service")?.getBoundingClientRect().top; return top === undefined ? null : { top, scrolled: view.scrollY, hash: view.location.hash }; })()`;
const closeOptions = `chrome.runtime.getContexts({ contextTypes: ["TAB"] }).then((list) => Promise.all(list.filter((item) => new URL(item.documentUrl).pathname === ${JSON.stringify(OPTIONS_PATH)}).map((item) => chrome.tabs.remove(item.tabId)))).then(() => true)`;
const CONFIG_ACTION = `.notice[data-id="config"] .notice-action`;
const NO_SERVICE_NOTICE = `${textOf(`.notice[data-id="config"] .notice-text`)} === ${JSON.stringify(sharedTextOf("zh").setup.notice.none)}`;

test("侧边栏：没设置 AI 服务时点顶上那行的「打开设置」，设置页停在「AI 服务」一节；设置页开着、滚到底时再点一次也滚回那一节，不另开", async (ctx) => {
  await withVideo(ctx, async (panel, _from, tabId) => {
    await panel.evaluate(closeOptions);
    await waitIn(panel, "没设置的提示", `Boolean(document.querySelector(${JSON.stringify(CONFIG_ACTION)}))`);
    try {
      await tap(panel, CONFIG_ACTION);
      await waitIn(panel, "设置页停在 AI 服务", `(() => { const at = ${aiSectionAt}; return at !== null && at.top > -1 && at.top <= 200 && at.scrolled > 0 && at.hash === ""; })()`);

      // 设置页滚到底，回到视频页：侧边栏跟着当前标签页，回到视频才又有那一行。
      const away = await panel.evaluate(`(() => { const view = ${optionsView}; view.scrollTo(0, view.document.documentElement.scrollHeight); return view.document.getElementById("ai-service").getBoundingClientRect().top; })()`);
      assert.ok(away < 0, `滚到底以后 AI 服务一节在视口上面：${away}`);
      await panel.evaluate(`chrome.tabs.update(${tabId}, { active: true }).then(() => true)`);
      await waitIn(panel, "回到视频页又有那一行", `Boolean(document.querySelector(${JSON.stringify(CONFIG_ACTION)}))`);
      await tap(panel, CONFIG_ACTION);
      await waitIn(panel, "再点一次滚回 AI 服务", `(() => { const at = ${aiSectionAt}; return at !== null && at.top > -1 && at.top <= 200 && at.hash === ""; })()`);
      assert.equal(await panel.evaluate(`chrome.extension.getViews({ type: "tab" }).filter((view) => view.location.pathname === ${JSON.stringify(OPTIONS_PATH)}).length`), 1, "切回开着的设置页，不另开");

      // 「生成概览」位置上的「设置 AI 服务」也去同一节。
      await panel.evaluate(`(() => { const view = ${optionsView}; view.scrollTo(0, view.document.documentElement.scrollHeight); return true; })()`);
      await panel.evaluate(`chrome.tabs.update(${tabId}, { active: true }).then(() => true)`);
      await waitIn(panel, "回到视频页", `[...document.querySelectorAll(".ai-overview .button")].some((node) => node.textContent === "设置 AI 服务")`);
      assert.ok(await clickText(panel, ".ai-overview .button", "设置 AI 服务"));
      await waitIn(panel, "主按钮也滚回 AI 服务", `(() => { const at = ${aiSectionAt}; return at !== null && at.top > -1 && at.top <= 200 && at.hash === ""; })()`);
    } finally {
      await panel.evaluate(closeOptions);
    }
  });
});

test("侧边栏：配好过、密钥随浏览器重启清空时，顶上那行直说要重新填写密钥、提一句记住密钥，主按钮写「重新填写密钥」", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    const before = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
    const stored = await storedSettings(ANTHROPIC);
    // 存着服务商、模型和同意，会话里没有密钥：就是浏览器重启以后的样子。
    await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}), chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)})]).then(() => true)`);
    try {
      const notice = textOf(`.notice[data-id="config"] .notice-text`);
      await waitIn(panel, "那一行改说重新填写密钥", `${notice}.includes("API 密钥已清空")`);
      assert.match(await panel.evaluate(notice), /请重新填写.*使用通行密钥加密保存/);
      await waitIn(panel, "主按钮改说重新填写密钥", `[...document.querySelectorAll(".ai-overview .button")].some((node) => node.textContent === "重新填写密钥")`);
    } finally {
      await panel.evaluate(`chrome.storage.local.set(${JSON.stringify(before)}).then(() => true)`);
      // 等后台和侧边栏都按还原后的设置重新问过，后面的测试一打开就是没设置的说法。
      await waitIn(panel, "还原后回到没设置的说法", NO_SERVICE_NOTICE);
    }
  });
});

const ASK_INPUT = ".dock .ask-entry input";
const qaAsked = (requests, since) => requests.some((entry) => entry.kind === "qa" && entry.at >= since);
const closeQaSheet = async (panel) => {
  await panel.evaluate(`(${qaSheet}).querySelector(".overlay-head [aria-label='关闭']").click(), true`);
  await waitIn(panel, "抽屉关上", `${qaSheet}?.open === false`);
};
/** 点进底下的提问框，输入这段字（空串就不输），按回车。 */
async function askFromDock(panel, text) {
  await panel.evaluate(`(document.querySelector(${JSON.stringify(ASK_INPUT)}).focus(), true)`);
  if (text) await panel.insertText(text);
  await panel.pressEnter();
}

test("侧边栏：底下的提问框没设置 AI 服务时按回车不发请求，字带进打开的问答抽屉，提问按钮的位置是「打开设置」、下面写明原因；关上抽屉焦点回到提问框", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    assert.equal(await panel.evaluate(`${qaSheet}?.open`), false);
    assert.deepEqual(await panel.evaluate(`(() => { const input = document.querySelector(${JSON.stringify(ASK_INPUT)}); return { label: input?.getAttribute("aria-label"), placeholder: input?.placeholder }; })()`), {
      label: "针对这个视频提问",
      placeholder: "输入问题",
    });
    const since = Date.now();
    await askFromDock(panel, "页面测试想问的问题");
    await waitIn(panel, "问答抽屉打开", `${qaSheet}?.open === true`);
    assert.equal(await panel.evaluate(`${appText}.includes("还没有问答")`), false);
    assert.equal(await panel.evaluate(`document.querySelector(".qa-form input").value`), "页面测试想问的问题", "刚打的字带进抽屉");
    assert.deepEqual(
      await panel.evaluate(`(() => { const button = document.querySelector(".qa-form .button"); return { text: button?.textContent, disabled: button?.disabled }; })()`),
      { text: "打开设置", disabled: false },
    );
    assert.ok((await panel.evaluate(textOf(".qa-form .control-note"))).includes("请先设置 AI 服务"), "原因写在「打开设置」下面");
    assert.equal(await panel.evaluate(`document.activeElement === document.querySelector(".qa-form input")`), true, `打开抽屉以后焦点在抽屉里的提问框：${JSON.stringify(await panel.focused())}`);
    assert.ok(await stillFalse(async () => qaAsked(ctx.requests, since) || (await panel.evaluate(`document.querySelectorAll(".qa-entry").length > 0`)), 20), "不能问时不发问答请求");
    assert.deepEqual(await panel.evaluate(modes), SKIM, "开抽屉不切模式");
    await closeQaSheet(panel);
    assert.equal(await panel.evaluate(`document.activeElement === document.querySelector(${JSON.stringify(ASK_INPUT)})`), true, "关上以后焦点回到底下的提问框");
    assert.equal(await panel.evaluate(`document.querySelector(${JSON.stringify(ASK_INPUT)}).value`), "页面测试想问的问题", "没发出去的字留着");
    assert.equal(await panel.evaluate('document.querySelector(".ask-send:not([data-ready])")?.getAttribute("aria-label")'), "打开问答并保留草稿");
  });
});

async function failOpeningSettings(panel, selector) {
  // 只让这次真实按钮发出的打开设置请求失败，立即还原消息通道。
  const attempts = await panel.call(`(selector) => {
    const original = chrome.runtime.sendMessage;
    let count = 0;
    chrome.runtime.sendMessage = (message, ...args) => {
      if (message?.type !== "options.open") return original.call(chrome.runtime, message, ...args);
      count++;
      return Promise.resolve({ ok: false, code: "BACKGROUND_FAILED" });
    };
    try {
      document.querySelector(selector).click();
      return count;
    } finally {
      chrome.runtime.sendMessage = original;
    }
  }`, selector);
  assert.equal(attempts, 1);
}

test("侧边栏：速读收到新概览时保留正在看的解释，设置失败仍能在抽屉和关上后显示", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "速读显示字幕", '!!document.querySelector(".skim-transcript .cue-text")');
    await panel.evaluate(`(() => {
      const cue = document.querySelector(".cue-text");
      getSelection().selectAllChildren(cue);
      cue.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    })()`);
    await waitIn(panel, "能解释选文", '!!document.querySelector(".explain-pick button")');
    assert.ok(await clickText(panel, ".explain-pick button", "AI 解释"));
    const settings = ".sheet[open] .settings-exit button";
    await waitIn(panel, "解释抽屉打开", '!!document.querySelector(".sheet[open] .settings-exit button")');
    const overview = {
      schemaVersion: 1,
      videoKey: VIDEO,
      snapshot: { title: FIRST_TITLE, author: FIRST_AUTHOR },
      analysis: { chapters: [{ title: "别处生成的章节", timestamp: "0:00", timestampSeconds: 0, summary: "章节摘要" }], keyQuotes: [] },
      updatedAt: 1,
    };
    try {
      await editDatabase(panel, { overviews: [overview] });
      await panel.worker(`chrome.runtime.sendMessage({ type: "overview.updated", video: ${JSON.stringify(VIDEO)}, verdictPending: false }).then(() => true)`);
      await waitIn(panel, "新概览替换字幕", `!document.querySelector(".skim-transcript") && ${textOf(".chapter-list")}.includes("别处生成的章节")`);
      assert.ok(await panel.evaluate('!!document.querySelector(".sheet[open] .explain-body")'), "仍可继续阅读解释");
      await failOpeningSettings(panel, settings);
      await waitIn(panel, "解释抽屉内显示设置错误", 'document.querySelector(".sheet[open] .layer-toast")?.textContent.includes("无法打开设置")');
      await tap(panel, ".sheet[open] .layer-toast .icon-button");
      await tap(panel, ".sheet[open] .overlay-head .icon-button");
      await waitIn(panel, "解释抽屉关闭", '!document.querySelector(".sheet[open]")');
      await failOpeningSettings(panel, ".panel-head .icon-button");
      await waitIn(panel, "关闭解释后恢复顶部反馈", 'document.querySelector(".panel-top .notice-text")?.textContent.includes("无法打开设置")');
    } finally {
      await editDatabase(panel, {}, { overviews: [VIDEO] });
    }
  });
});

test("侧边栏：笔记打开时切到非视频页，设置失败提示仍可见，切回视频不重开笔记", async (ctx) => {
  await withVideo(ctx, async (panel, from, tabId) => {
    await tap(panel, ".mode-row [aria-label='笔记']");
    await waitIn(panel, "笔记层打开", '!!document.querySelector(".layer[open]")');
    // 暂扣旧对话框的 close，等回到视频并打开新的笔记层再送达。
    await panel.evaluate(`(() => {
      const old = document.querySelector(".layer[open]");
      const hold = event => event.stopImmediatePropagation();
      old.addEventListener("close", hold, true);
      document.addEventListener("release-note-close", () => {
        old.removeEventListener("close", hold, true);
        old.dispatchEvent(new Event("close"));
      }, { once: true });
    })()`);
    await from.evaluate("chrome.tabs.getCurrent().then(tab => chrome.tabs.update(tab.id, { active: true })).then(() => true)");
    await waitIn(panel, "欢迎页已卸载所有弹层", '!!document.querySelector(".start-brand .icon-button") && !document.querySelector("dialog")');
    await failOpeningSettings(panel, ".start-brand .icon-button");
    assert.equal(await panel.evaluate('document.querySelector(".notice-slot").getAttribute("aria-live")'), "polite", "欢迎页没有弹层遮挡");
    await waitIn(panel, "欢迎页显示设置失败提示", `(() => {
      const slot = document.querySelector('.notice-slot[aria-live="polite"]');
      return slot?.clientHeight > 0 && slot.querySelector(".notice-text")?.textContent.includes("无法打开设置");
    })()`);
    await tap(panel, ".notice [aria-label='关闭提示']");
    await waitIn(panel, "可关闭提示", '!document.querySelector(".notice")');
    await from.evaluate(`chrome.tabs.update(${tabId}, { active: true }).then(() => true)`);
    await waitIn(panel, "回到视频", '!!document.querySelector(".mode-row")');
    assert.equal(await panel.evaluate('!!document.querySelector("dialog[open]")'), false, "不重开已卸载的笔记层");
    await tap(panel, ".mode-row [aria-label='笔记']");
    await waitIn(panel, "仍可主动打开笔记", '!!document.querySelector(".layer[open]")');
    await panel.evaluate('document.dispatchEvent(new Event("release-note-close"))');
    assert.ok(await panel.evaluate('!!document.querySelector(".layer[open]")'), "旧对话框迟到的 close 不能关闭新打开的笔记层");
    await tap(panel, ".layer [aria-label='返回']");
    await waitIn(panel, "笔记已关闭", '!document.querySelector(".layer[open]")');
  });
});

test("侧边栏：从问答去设置，回到原视频恢复草稿而不自动发送", async (ctx) => {
  await withVideo(ctx, async (panel,from,tabId)=>{
    await waitIn(panel,"字幕读到","document.querySelectorAll('.cue').length > 0");
    const since=Date.now();
    await askFromDock(panel,"要保留的问题");
    await waitIn(panel,"问答打开",`${qaSheet}?.open===true`);
    await tap(panel,".qa-form .button");
    await waitIn(panel,"侧边栏已切离视频","!document.querySelector('.modes')");
    const settings=await from.evaluate("chrome.tabs.query({active:true,currentWindow:true}).then(t=>t[0].id)");
    try {
      await from.evaluate(`chrome.tabs.update(${tabId},{active:true}).then(()=>true)`);
      await waitIn(panel,"恢复草稿",`${qaSheet}?.open===true && document.querySelector(".qa-form input")?.value==="要保留的问题"`);
      assert.equal(qaAsked(ctx.requests,since),false);
    } finally { if (settings!==tabId) await closeTab(from,settings); }
  });
});

test("侧边栏：设置好 AI 服务以后，底下的提问框空着回车和点「问答记录」只打开抽屉；打字后回车或点发送只发一次，清空提问框，答案在抽屉里", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    const before = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
    const stored = await storedSettings(ANTHROPIC);
    await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}), chrome.storage.session.set(${JSON.stringify(stored.session)})]).then(() => true)`);
    try {
      await waitIn(panel, "设置好了，生成概览能点", `[...document.querySelectorAll(".button")].some((node) => node.textContent === "生成概览" && !node.disabled)`);
      assert.ok(await panel.evaluate(`[...document.querySelectorAll(".overview-actions .button")].every(button =>
        !getComputedStyle(button).textDecorationLine.includes("underline") && button.getBoundingClientRect().height >= 24)`));
      await panel.setWidth(360,535);
      await waitIn(panel,"窄窗口批量按钮和提问框未被浮动按钮遮挡",`(()=>{
        const batch=[...document.querySelectorAll(".overview-actions button")].find(b=>b.textContent==="本窗口全部生成");
        const input=document.querySelector(".ask-entry input");
        if(!batch||!input)return false;
        return [batch,input].every(node=>{
          const r=node.getBoundingClientRect();
          return [0.25,0.5,0.8].every(y=>node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height*y)));
        });
      })()`);
      await panel.setWidth(360,800);
      const since = Date.now();
      await panel.evaluate('document.querySelector(".ask-entry input").focus(), true');
      assert.doesNotMatch(await panel.evaluate(textOf(".dock")), /API 额度/);
      await askFromDock(panel, "");
      await waitIn(panel, "空着回车打开问答抽屉", `${qaSheet}?.open === true`);
      assert.equal(await panel.evaluate('document.querySelector(".qa-form input").hasAttribute("aria-describedby")'), false);
      assert.doesNotMatch(await panel.evaluate(`${qaSheet}.innerText`), /API 额度|追问/);
      await closeQaSheet(panel);
      await tap(panel, ".dock [aria-label='问答记录']");
      await waitIn(panel, "点「问答记录」打开问答抽屉", `${qaSheet}?.open === true`);
      await waitIn(panel, "问答框有焦点", 'document.activeElement.matches(".qa-form input")');
      await panel.composeText("正在选词");
      await panel.pressEnter();
      assert.equal(await panel.evaluate('document.activeElement.value'), "正在选词", "抽屉内确认候选词不提交");
      await panel.composeText("");
      await closeQaSheet(panel);
      assert.ok(await stillFalse(async () => qaAsked(ctx.requests, since) || (await panel.evaluate(`document.querySelectorAll(".qa-entry").length > 0`)), 20), "只打开抽屉，不发问答请求");

      await panel.evaluate(`document.querySelector(${JSON.stringify(ASK_INPUT)}).focus(), true`);
      await panel.composeText("正在选词");
      await panel.pressEnter();
      assert.equal(await panel.evaluate(`${qaSheet}?.open`), false, "底栏选词不打开抽屉");
      assert.equal(await panel.evaluate('document.activeElement.value'), "正在选词");
      await panel.insertText("页面测试从底下问的");
      assert.equal(qaAsked(ctx.requests, since), false, "上屏不发问答请求");
      await panel.pressEnter();
      await until("模拟服务收到问答请求", () => qaAsked(ctx.requests, since)).catch(async (error) => {
        throw new Error(`${error.message}\n抽屉里显示：${await panel.evaluate(`(${qaSheet})?.innerText ?? ""`)}`);
      });
      await waitIn(panel, "答案在抽屉里", `${textOf(".qa-entry .qa-answer")}.includes("模拟服务的回答")`, 20_000);
      assert.equal(await panel.evaluate(textOf(".qa-hint")), "回答不参考之前的问答。追问请补充背景。");
      assert.ok((await panel.evaluate(textOf(".qa-entry .qa-question"))).includes("页面测试从底下问的"));
      assert.equal(await panel.evaluate(`document.querySelector(${JSON.stringify(ASK_INPUT)}).value`), "", "发出去以后清空");
      await closeQaSheet(panel);
      assert.equal(await panel.evaluate(`document.activeElement === document.querySelector(${JSON.stringify(ASK_INPUT)})`), true, "关上以后焦点回到底下的提问框");
      assert.equal(await panel.evaluate('Boolean(document.querySelector(".ask-entry button"))'), false, "空着时只显示历史入口");
      await panel.insertText("页面测试点发送");
      await waitIn(panel, "输入后出现发送按钮", 'Boolean(document.querySelector(".ask-entry button"))');
      const send = await panel.evaluate(`(() => {
        const input = document.querySelector(".ask-entry input");
        const button = document.querySelector(".ask-entry button");
        const box = input.getBoundingClientRect();
        const rect = button.getBoundingClientRect();
        return { label: button.getAttribute("aria-label"), inside: rect.right <= box.right && rect.left >= box.right - parseFloat(getComputedStyle(input).paddingRight), size: Math.min(rect.width, rect.height) };
      })()`);
      assert.equal(send.label, "发送");
      assert.ok(send.inside && send.size >= 24);
      const answered = ctx.requests.filter((request) => request.kind === "qa").length;
      await tap(panel, ".ask-entry button");
      await waitIn(panel, "按钮发出的第二个问题有了回答", 'document.querySelectorAll(".qa-entry[data-id] .qa-answer").length === 2');
      assert.equal(ctx.requests.filter((request) => request.kind === "qa").length, answered + 1);
      assert.equal(await panel.evaluate('document.querySelector(".ask-entry input").value'), "");
      await closeQaSheet(panel);
      assert.ok(await panel.evaluate('document.activeElement.matches(".ask-entry input")'), "点击发送也能把焦点还给输入框");
    } finally {
      const ids = await panel.evaluate(`[...document.querySelectorAll(".qa-entry[data-id]")].map((node) => node.dataset.id)`);
      if (ids.length) await editDatabase(panel, {}, { qa: ids });
      await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify(before)}), chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)})]).then(() => true)`);
      await waitIn(panel, "还原后回到没设置的说法", NO_SERVICE_NOTICE);
    }
  });
});

test("侧边栏：头部的笔记按钮打开笔记层，列出本视频的笔记，能复制正文和链接，能改能删，删完回到空状态", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    await tap(panel, ".mode-row [aria-label='笔记']");
    await waitIn(panel, "笔记层打开", `document.querySelector(".layer")?.open === true`);
    await waitIn(panel, "笔记的空状态", `${appText}.includes("这个视频还没有笔记")`);
    assert.equal(await panel.evaluate('!document.querySelector(".notes .toolbar-actions, .notes .search-input, .notes .hint")'), true);
    const saved = await panel.evaluate(`chrome.runtime.sendMessage({ type: "notes.save", req: { video: ${JSON.stringify(VIDEO)}, atSec: 1, text: "页面测试记的一条" } })`);
    assert.equal(saved?.ok, true, JSON.stringify(saved));
    await waitIn(panel, "列出这条", `${textOf(".note-text")} === "页面测试记的一条"`);
    assert.equal(await panel.evaluate(textOf(".layer .toolbar-count")), "1 条");
    assert.match(await panel.evaluate(textOf(".notes .hint")), /未加密/);
    assert.ok(await panel.evaluate('document.querySelector(".notes .search-input")?.getAttribute("aria-description")?.includes("作者")'));

    await panel.evaluate(recordClipboard);
    await tap(panel, ".note .menu-anchor button");
    assert.ok(await clickText(panel, ".menu-item", "复制正文"));
    await waitIn(panel, "复制了正文", `${copiedTexts}.length === 1`);
    assert.equal((await panel.evaluate(copiedTexts))[0], "页面测试记的一条");
    await waitIn(panel, "层里说已复制", copiedSaid);
    await tap(panel, ".note .menu-anchor button");
    assert.ok(await clickText(panel, ".menu-item", "复制链接"));
    await waitIn(panel, "复制了链接", `${copiedTexts}.length === 2`);
    const link = (await panel.evaluate(copiedTexts))[1];
    assert.ok(link.startsWith("http") && link.includes(FIRST_ID), `复制的是这条笔记的视频链接：${link}`);

    await tap(panel, ".note .menu-anchor button");
    assert.ok(await clickText(panel, ".menu-item", "编辑"));
    await waitIn(panel, "编辑框", `Boolean(document.querySelector(".note-input"))`);
    await panel.evaluate(`(() => { const input = document.querySelector(".note-input"); input.value = "改过的笔记"; input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    assert.ok(await clickText(panel, ".note-edit .button", "保存"));
    await waitIn(panel, "改好了", `${textOf(".note-text")} === "改过的笔记"`);

    await tap(panel, ".note .menu-anchor button");
    assert.ok(await clickText(panel, ".menu-item", "删除"));
    await waitIn(panel, "删完回到空状态", `${appText}.includes("还没有笔记")`);
    assert.equal(await panel.evaluate(textOf(".layer .layer-toast")), "已删除这条笔记", "层盖住了顶上那一行，结果在层里说");
    await tap(panel, ".layer [aria-label='返回']");
    await waitIn(panel, "笔记层关上", `document.querySelector(".layer")?.open === false`);
  });
});

/**
 * 删掉列表里的一条以前装上记录：那一条什么时候标上离场、是不是点不到、哪一帧真正拿掉，下面那一条每一帧在哪。
 * 按帧数记，不按毫秒，看得出离场是不是走了好几帧、拿掉的那一下下面的有没有跳。
 */
const watchExit = (listSelector, rowSelector) => `(() => {
  const list = document.querySelector(${JSON.stringify(listSelector)});
  const target = list.querySelector(${JSON.stringify(rowSelector)});
  const below = target.nextElementSibling;
  const log = { index: [...list.children].indexOf(target), height: target.getBoundingClientRect().height, marked: null, inert: null, gone: null, tops: [], deltas: [] };
  let frame = 0;
  let last = performance.now();
  const tick = (now) => {
    log.deltas.push(now - last);
    last = now;
    frame += 1;
    if (below) log.tops.push(below.getBoundingClientRect().top);
    if (log.gone === null || frame < log.gone + 3) requestAnimationFrame(tick);
    else log.done = true;
  };
  if (below) log.tops.push(below.getBoundingClientRect().top);
  requestAnimationFrame(tick);
  new MutationObserver((records) => {
    for (const record of records) {
      if (log.marked === null && record.type === "attributes" && record.target === target) {
        log.marked = frame;
        log.inert = target.inert;
        log.kept = [...list.children].indexOf(target) === log.index;
      }
    }
    if (log.gone === null && !target.isConnected) log.gone = frame;
  }).observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-leaving"] });
  window.exitLog = log;
  return true;
})()`;

test("侧边栏：笔记层里删掉一条，那一条留在原位淡掉、收起，点不到，下面的跟着平滑上移，走完才拿掉；系统设了减少动态效果时当场拿掉", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    const send = (type, req) => panel.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type, req })})`);
    const listed = `chrome.runtime.sendMessage({ type: "notes.list", req: { video: ${JSON.stringify(VIDEO)} } }).then((reply) => reply.value.notes)`;
    const before = await panel.evaluate(listed);
    const COUNT = 40;
    try {
      for (let index = 0; index < COUNT; index += 1) {
        const saved = await send("notes.save", { video: VIDEO, atSec: index + 1, text: `页面测试的长列表第 ${index + 1} 条` });
        assert.equal(saved?.ok, true, JSON.stringify(saved));
      }
      await tap(panel, ".mode-row [aria-label='笔记']");
      await waitIn(panel, "笔记层打开", `document.querySelector(".layer")?.open === true`);
      await waitIn(panel, "列出全部", `document.querySelectorAll(".layer .note-list > .note").length === ${COUNT}`);
      // 层的进场走完再删，量到的是删除这一下。
      await panel.evaluate(`Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => {}))).then(() => true)`);

      const deleteSecond = async () => {
        const id = await panel.evaluate(`document.querySelectorAll(".layer .note-list > .note")[1].dataset.id`);
        await panel.evaluate(watchExit(".layer .note-list", `.note[data-id="${id}"]`));
        await panel.evaluate(`document.querySelectorAll(".layer .note-list > .note")[1].querySelector(".menu-anchor button").click(), true`);
        // 每一条都带着自己的菜单，点开着的那一个里的「删除」。
        assert.ok(await clickText(panel, ".menu:popover-open .menu-item", "删除"));
        await panel.waitFor("拿掉以后又过了几帧", `window.exitLog.done === true`).catch(async (error) => {
          const log = await panel.evaluate(`JSON.stringify({ ...window.exitLog, tops: window.exitLog.tops.length, deltas: window.exitLog.deltas.length, leaving: [...document.querySelectorAll(".note[data-leaving]")].map((node) => node.dataset.id), hidden: document.hidden })`);
          throw new Error(`${error.message}\n${log}`);
        });
        await waitIn(panel, "说删掉了", `document.querySelector(".layer .layer-toast")?.textContent === "已删除这条笔记"`);
        return panel.evaluate(`window.exitLog`);
      };

      const listTop = () => panel.evaluate('document.querySelector(".layer .note-list").getBoundingClientRect().top');
      const beforeDelete = await listTop();
      const moving = await deleteSecond();
      assert.ok(Math.abs((await listTop()) - beforeDelete) < 1, "删除提示不推移整份笔记列表");
      assert.notEqual(moving.marked, null, "删之前先标上离场");
      assert.equal(moving.inert, true, "离场途中点不到");
      assert.equal(moving.kept, true, "离场途中还在原来的位置");
      assert.ok(moving.gone - moving.marked >= 3, `离场走了好几帧才拿掉：第 ${moving.marked} 帧标上，第 ${moving.gone} 帧拿掉`);
      const tops = moving.tops;
      const moved = tops[0] - tops[tops.length - 1];
      const gap = await panel.evaluate(`parseFloat(getComputedStyle(document.querySelector(".layer .note-list")).rowGap)`);
      assert.ok(Math.abs(moved - (moving.height + gap)) < 1, `下面那一条顶上来一条加一道缝那么高：${moved} 对 ${moving.height} + ${gap}`);
      assert.ok(tops.every((top, index) => index === 0 || top <= tops[index - 1] + 0.5), `一路往上走，不往回弹：${tops.join(", ")}`);
      const step = tops.slice(1).map((top, index) => tops[index] - top);
      assert.ok(Math.max(...step) < moved, `分几帧走完，不是一下子跳上去：${step.join(", ")}`);
      assert.ok(Math.abs(tops[moving.gone + 1] - tops[moving.gone]) < 1, `真正拿掉的那一帧下面的不再跳：${tops.join(", ")}`);
      await waitIn(panel, "少了一条", `document.querySelectorAll(".layer .note-list > .note").length === ${COUNT - 1}`);

      await panel.setReducedMotion(true);
      const instant = await deleteSecond();
      assert.ok(instant.marked === null || instant.gone === instant.marked, `减少动态效果时当场拿掉，不留一帧：第 ${instant.marked} 帧标上，第 ${instant.gone} 帧拿掉`);
      await waitIn(panel, "又少了一条", `document.querySelectorAll(".layer .note-list > .note").length === ${COUNT - 2}`);
    } finally {
      await panel.setReducedMotion(false);
      const added = (await panel.evaluate(listed)).filter((row) => !before.some((old) => old.id === row.id));
      for (const row of added) await send("notes.delete", { id: row.id });
      await panel.evaluate(`(document.querySelector(".layer [aria-label='返回']")?.click(), true)`);
    }
  });
});

/** 用后台的写入路径放入合成资料，测试完成后只删这些记录。 */
const editDatabase = (page, puts, deletes = {}) =>
  page.worker(`(async () => {
    const puts = ${JSON.stringify(puts)};
    const deletes = ${JSON.stringify(deletes)};
    for (const kind of new Set([...Object.keys(puts),...Object.keys(deletes)])) {
      await fixtureStore.driver(kind).write({put:puts[kind],remove:deletes[kind]});
    }
    return true;
  })()`);

test("侧边栏：选编辑后能直接输入，取消和保存都把焦点还给同一条笔记的操作按钮", async (ctx) => {
  const from = await ctx.open("pages/options.html");
  const title = "示例课程第一讲｜如何比较索引列序及实际扫描行数";
  const notes = [1, 2].map((i) => ({
    id: `note_focus_${i}`, kind: "note", origin: "user", video: VIDEO, atSec: i, createdAt: i, updatedAt: i,
    snapshot: { title, author: "自造软件课程频道" }, text: `正文${i}`,
  }));
  await editDatabase(from, { notes });
  try {
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "笔记入口", `!!document.querySelector(".mode-row [aria-label='笔记']")`);
      await tap(panel, ".mode-row [aria-label='笔记']");
      await waitIn(panel, "可以切到全部笔记", `!!document.querySelector(".notes .segment:last-child")`);
      await tap(panel, ".notes .segment:last-child");
      const size = await panel.evaluate("[innerWidth, innerHeight]");
      try {
        await panel.setWidth(320, 600);
        await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 125 });
        const first = 'document.querySelector(".notes .note")?.dataset.id';
        await waitIn(panel, "全部笔记按更新时间排列", `${first} === "note_focus_2"`);
        const row = '.note[data-id="note_focus_1"]';
        const trigger = `${row} .menu-anchor > button`;
        await waitIn(panel, "列出第二条", `!!document.querySelector('${trigger}')`);
        assert.equal(await panel.evaluate(`document.querySelector('${trigger}').getAttribute("aria-label")`), `笔记操作 · 0:01 · ${title}`);
        assert.ok(await panel.evaluate(`[...document.querySelectorAll(".notes .note")].every(el => {
          const r = el.querySelector(".menu-anchor button").getBoundingClientRect();
          return el.scrollWidth <= el.clientWidth + 1 && r.left >= 0 && r.right <= innerWidth;
        })`), "长片名不会把操作按钮挤出窄栏");
        for (const action of ["取消", "保存"]) {
          await tap(panel, trigger);
          assert.ok(await clickText(panel, `${row} .menu-item`, "编辑"));
          await waitIn(panel, "焦点进编辑框", `document.activeElement.matches('${row} textarea')`);
          await panel.insertText("改");
          const draft = await panel.evaluate("document.activeElement.value");
          assert.match(draft, /改/);
          await panel.press("Tab");
          if (action === "取消") await panel.press("Tab");
          assert.equal(await panel.evaluate("document.activeElement.textContent.trim()"), action);
          await panel.pressEnter();
          await waitIn(panel, "正文符合操作", `${textOf(`${row} .note-text`)} === ${JSON.stringify(action === "取消" ? notes[0].text : draft)}`);
          if (action === "保存") await waitIn(panel, "保存后这条移到最前", `${first} === "note_focus_1"`);
          await waitIn(panel, "焦点回到同一条笔记的操作按钮", `document.activeElement.matches('${trigger}')`);
        }
      } finally {
        await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 100 });
        await panel.setWidth(...size);
      }
    });
  } finally {
    await editDatabase(from, {}, { notes: notes.map((note) => note.id) });
  }
});

test("侧边栏：学习稿带上本视频所有分页的笔记，不受抽屉里搜索和范围的影响", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const notes = Array.from({ length: 52 }, (_, index) => ({
    id: `note_export_${index}`, kind: "note", origin: "user", atSec: index, createdAt: 1, updatedAt: index + 1,
    video: index < 51 ? VIDEO : videoKey({ platform: "bilibili", videoId: BRIEF_SAMPLE.id }),
    snapshot: { title: "样例课堂", author: "" }, text: `听课记录第${index}条`,
  }));
  await editDatabase(from, { notes });
  try {
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "可以导出学习稿", `${textOf(".overview-actions")}.includes("导出学习稿")`);
      const scope = await panel.evaluate(`(() => {
        const button = [...document.querySelectorAll(".overview-actions button")].find(node => node.textContent === "导出学习稿");
        return document.getElementById(button.getAttribute("aria-describedby"))?.innerText;
      })()`);
      assert.equal(scope, "包含本视频的全部笔记，文件未加密。");
      await panel.evaluate(`(() => {
        window.exports = [];
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = blob => { window.exports.push(blob); return create(blob); };
      })()`);
      const check = async (count) => {
        assert.ok(await clickText(panel, ".overview-actions button", "导出学习稿"));
        await waitIn(panel, "生成文件", `window.exports.length === ${count}`);
        const markdown = await panel.evaluate("window.exports.at(-1).text()");
        assert.deepEqual(markdown.match(/听课记录第\d+条/g), notes.slice(0, 51).map(note => note.text));
      };
      await check(1);
      await tap(panel, ".mode-row [aria-label='笔记']");
      await waitIn(panel, "本视频首批笔记", '!!document.querySelector(".notes .note-text")');
      assert.ok(await clickText(panel, ".notes .segment", "全部"));
      await panel.evaluate(`(() => {
        const input = document.querySelector(".notes .search-input");
        input.value = "第51条";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      await waitIn(panel, "抽屉里只剩其他视频的笔记", `${textOf(".note-text")} === "听课记录第51条"`);
      await tap(panel, ".layer .overlay-head button");
      await check(2);
      await tap(panel, ".mode-row [aria-label='笔记']");
      await waitIn(panel, "导出没有改动搜索结果", `${textOf(".note-text")} === "听课记录第51条" && document.querySelector(".notes .search-input")?.value === "第51条"`);
      // 后面的场景还会复用这个侧边栏，恢复到当前视频、无筛选的状态。
      await tap(panel, ".notes .segment:first-child");
      await panel.evaluate(`(() => {
        const input = document.querySelector(".notes .search-input");
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      await waitIn(panel, "当前视频恢复到首批笔记", 'document.querySelector(".note-text")?.textContent === "听课记录第0条"');
      await tap(panel, ".layer .overlay-head button");
    });
  } finally {
    await editDatabase(from, {}, { notes: notes.map(note => note.id) });
  }
});

test("侧边栏：搜索笔记时标出正文和引文里的关键词，全部笔记还显示并标出视频标题和作者", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const note = {
    id: "note_page_search", kind: "note", origin: "user", video: VIDEO, atSec: 14280, createdAt: 1, updatedAt: 1,
    snapshot: { title: "航线 Atlas", author: "Atlas 读书会" }, text: "翻到 ATLAS 的目录", quote: "小册子叫 atlas",
  };
  await editDatabase(from, { notes: [note] });
  try {
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "笔记按钮出现", `Boolean(document.querySelector(".mode-row [aria-label='笔记']"))`);
      await tap(panel, ".mode-row [aria-label='笔记']");
      await waitIn(panel, "本视频的笔记", `${textOf(".note-text")} === ${JSON.stringify(note.text)}`);
      assert.equal(await panel.evaluate('document.querySelector(".note .note-video, .note .note-author") === null'), true);
      for (const time of ["3:58:00", "238:00"]) {
        await panel.evaluate(`(() => { const input = document.querySelector(".notes .search-input"); input.value = ${JSON.stringify(time)}; input.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await waitIn(panel, "旧时间和新时间都能找到末章笔记", `${textOf(".note .stamp")} === "3:58:00" && document.querySelector(".notes .search-input").value === ${JSON.stringify(time)}`);
      }
      await panel.evaluate(`(() => { const input = document.querySelector(".notes .search-input"); input.value = "atlas"; input.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await waitIn(panel, "本视频的笔记正文和引文标出关键词", `${textOf(".note mark")} === "ATLAS\\natlas"`);

      await waitIn(panel, "全部范围出现", `[...document.querySelectorAll(".notes .segment")].some((node) => node.textContent === "全部")`);
      assert.ok(await clickText(panel, ".notes .segment", "全部"));
      await waitIn(panel, "全部笔记显示作者", `${textOf(".note-author")} === ${JSON.stringify(note.snapshot.author)}`);
      assert.equal(await panel.evaluate(textOf(".note-video")), note.snapshot.title);
      assert.equal(await panel.evaluate(textOf(".note-video mark")), "Atlas");
      assert.equal(await panel.evaluate(textOf(".note-author mark")), "Atlas");
      await panel.evaluate(`(() => { const input = document.querySelector(".notes .search-input"); input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await waitIn(panel, "清空搜索后还显示笔记，高亮消失", `Boolean(document.querySelector(".note-text")) && !document.querySelector(".note mark")`);
    });
  } finally {
    await editDatabase(from, {}, { notes: [note.id] });
  }
});

const STALE_SRT = "1\n00:00:01,000 --> 00:00:04,000\n换过的样例字幕一\n\n2\n00:00:05,000 --> 00:00:08,000\n换过的样例字幕二\n";
const STALE_QA_ID = "qa_page-test-stale";
const SWITCH_QA_ID = "qa_page-test-switch";


test("侧边栏：换了字幕以后，依据原来那份字幕的结论和问答标「基于旧字幕」，内容照旧；换之前不标", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const send = (type, req) => panel.evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type, req })})`);
  // 同一个视频在新标签页里打开，再关掉旧的：侧边栏直接跟过去，重读本机。
  const reopen = async (tabId) => {
    const next = await openTab(panel, watchPage(FIRST_ID));
    if (tabId !== null) await closeTab(from, tabId);
    await waitIn(panel, "字幕读到", `Boolean(document.querySelector(".modes")) && ${appText}.includes(${JSON.stringify(FIRST_TITLE)})`);
    return next;
  };
  const askedSheet = async () => {
    await tap(panel, ".dock [aria-label='问答记录']");
    await waitIn(panel, "问答里列出那一条", `${textOf(".qa-entry .qa-question")}.includes("页面测试的问题")`);
  };
  const closeSheet = async () => {
    await panel.evaluate(`(${qaSheet}).querySelector(".overlay-head [aria-label='关闭']").click(), true`);
    await waitIn(panel, "抽屉关上", `${qaSheet}?.open === false`);
  };
  let tabId = await reopen(null);
  try {
    const read = await send("transcript.get", { video: VIDEO, mode: "cache-only" });
    assert.equal(read?.ok, true, JSON.stringify(read).slice(0, 200));
    const ref = read.value.transcript.ref;
    const derived = { basis: { source: "transcript", transcript: ref }, gen: { feature: "analysis", promptVersion: "p", model: "sample-model", effort: "off" } };
    const part = { derived, taskCreatedAt: 1 };
    const overview = {
      schemaVersion: 1,
      videoKey: VIDEO,
      snapshot: { title: FIRST_TITLE, author: "" },
      analysis: { chapters: [{ title: "缓存无法消除请求延迟。页面测试的章节", timestamp: "0:00", timestampSeconds: 0, summary: "完成率为 83%" }], keyQuotes: [], verdict: { verdict: "可以看", summary: "页面测试的结论", value: "完成率为 83%。缓存可以消除请求延迟。" } },
      parts: { chapters: part, verdict: part },
      updatedAt: 1,
    };
    const qa = { id: STALE_QA_ID, video: VIDEO, question: "页面测试的问题", answer: "页面测试的回答", citations: [], clickable: [], derived, createdAt: 1 };
    await editDatabase(panel, { overviews: [overview], qa: [qa] });

    // 同一份字幕：结论和问答都不标。
    tabId = await reopen(tabId);
    await waitIn(panel, "结论摆出来", `${textOf(".verdict-text")} === "页面测试的结论"`);
    // 现在用的字幕没读到时哪处都不标：等顶上摆出在用的那条字幕，「不标」才是比过以后的结果。
    await waitIn(panel, "在用的字幕读到", `${textOf(".video-meta")}.includes("中文（中国）")`);
    assert.doesNotMatch(await panel.evaluate(appText), /基于旧字幕/);
    await waitIn(panel, "章节与结论肯否相反时提供回看时间", `${textOf(".coverage-note .stamp")} === "0:00"`);
    await waitIn(panel, "同源字幕没有对应百分比", `${appText}.includes("字幕里没找到「83%」")`);
    await askedSheet();
    assert.doesNotMatch(await panel.evaluate(textOf(".qa-entry")), /基于旧字幕/);
    await closeSheet();

    // 导入字幕文件，换成另一份：结论块和那条问答标出来，结论、章节和回答都还在。
    const imported = await send("imports.add", { video: VIDEO, fileName: "换过的样例.srt", text: STALE_SRT });
    assert.equal(imported?.ok, true, JSON.stringify(imported));
    tabId = await reopen(tabId);
    await waitIn(panel, "结论块标基于旧字幕", `${textOf(".verdict .verdict-basis")}.includes("基于旧字幕")`);
    assert.equal(await panel.evaluate(textOf(".verdict-text")), "页面测试的结论", "结论不删不改");
    assert.doesNotMatch(await panel.evaluate(appText), /字幕里没找到|章节说法不同/, "不拿新字幕核对旧结论");
    assert.ok((await panel.evaluate(textOf(".chapter-list"))).includes("页面测试的章节"), "章节照旧");
    const now = await send("transcript.get", { video: VIDEO, mode: "cache-only" });
    assert.equal(now?.value?.transcript?.ref?.kind, "imported", "侧边栏用的是导入的那份");
    assert.equal(await panel.evaluate(`(${appText}.match(/基于旧字幕/g) ?? []).length`), 1, "章节和结论同一份依据，只在结论块里标一次");
    await askedSheet();
    await waitIn(panel, "问答标基于旧字幕", `${textOf(".qa-entry")}.includes("基于旧字幕")`);
    assert.ok((await panel.evaluate(textOf(".qa-answer"))).includes("页面测试的回答"), "回答照旧");
    await closeSheet();
  } finally {
    // 收拾干净：后面的测试打开同一个视频时要的是没有概览、用平台字幕的样子。
    await send("imports.remove", { video: VIDEO });
    await editDatabase(panel, {}, { overviews: [VIDEO], qa: [STALE_QA_ID] });
    await closeTab(from, tabId);
    const left = await send("overview.get", { video: VIDEO });
    assert.equal(left?.value?.overview, undefined, "放进去的概览删掉了");
  }
});

test("侧边栏：同一个视频换到另一个标签页，重读本机的概览和问答：别处写进来、没发通知的这时看得到", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const tabs = [await openTab(panel, watchPage(FIRST_ID))];
  try {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    const derived = { basis: { source: "legacy-unknown" } };
    const overview = {
      schemaVersion: 1,
      videoKey: VIDEO,
      snapshot: { title: FIRST_TITLE, author: "" },
      analysis: { chapters: [{ title: "别处写的章节", timestamp: "0:00", timestampSeconds: 0, summary: "" }], keyQuotes: [], verdict: { verdict: "可以看", summary: "别处写的结论" } },
      updatedAt: 1,
    };
    const qa = { id: SWITCH_QA_ID, video: VIDEO, question: "别处问的问题", answer: "别处的回答", citations: [], clickable: [], derived, createdAt: 1 };
    // 直接写进本机数据库，不发通知：就像别的窗口问过、侧边栏没收到的样子。
    await editDatabase(panel, { overviews: [overview], qa: [qa] });
    assert.equal(await panel.evaluate(`Boolean(document.querySelector(".verdict-text"))`), false, "刚写进去，侧边栏还没读过");

    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    await waitIn(panel, "换过去以后结论摆出来", `${textOf(".verdict-text")} === "别处写的结论"`);
    assert.ok((await panel.evaluate(textOf(".chapter-list"))).includes("别处写的章节"));
    await tap(panel, ".dock [aria-label='问答记录']");
    await waitIn(panel, "问答里有别处问的那一条", `${textOf(".qa-entry .qa-question")}.includes("别处问的问题")`);
    await panel.evaluate(`(${qaSheet}).querySelector(".overlay-head [aria-label='关闭']").click(), true`);
    await waitIn(panel, "抽屉关上", `${qaSheet}?.open === false`);
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO], qa: [SWITCH_QA_ID] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

const COPY_QA_ID = "qa_page-test-copy";

test("侧边栏：问答的「⋯」菜单里「复制回答」复制回答，时间点按 [分:秒] 写回去，抽屉里说一声已复制；「删除」写着删除后无法恢复，删完说一声", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  let tabId = null;
  try {
    const answer = "页面测试的回答 [0:02]，依据在 [0:01-0:03]。";
    const qa = { id: COPY_QA_ID, video: VIDEO, question: "页面测试的复制问题", answer, citations: [], clickable: [2], derived: { basis: { source: "legacy-unknown" } }, createdAt: 1 };
    await editDatabase(panel, { qa: [qa] });
    tabId = await openTab(panel, watchPage(FIRST_ID));
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    await panel.evaluate(recordClipboard);

    await tap(panel, ".dock [aria-label='问答记录']");
    await waitIn(panel, "问答里列出那一条", `${textOf(".qa-entry .qa-question")}.includes("页面测试的复制问题")`);
    assert.equal(await panel.evaluate('document.querySelector(".qa-entry .menu-anchor button").getAttribute("aria-label")'), "问答操作 · 页面测试的复制问题");
    const stamps = await panel.evaluate(`[...document.querySelectorAll(".qa-entry .qa-answer button")].map(button =>
      [button.textContent, button.getAttribute("aria-label"), button.parentElement.textContent])`);
    assert.deepEqual(stamps, [["0:02", "跳到 0:02", "0:02，"]], "仅已核对的时间可点，后面的逗号一起换行");
    assert.equal(await panel.evaluate(textOf(".qa-entry .qa-answer")), "页面测试的回答 0:02，依据在 0:01-0:03。");
    // 模拟一份很长的记录，操作列表末尾的问答。反馈不能被留在滚动区开头。
    await panel.evaluate(`(() => {
      const area = (${qaSheet}).querySelector(".overlay-content");
      area.querySelector(".qa-list").style.paddingBlockStart = "150vh";
      area.scrollTop = area.scrollHeight;
      return true;
    })()`);
    await tap(panel, ".qa-entry .menu-anchor button");
    assert.ok(await clickText(panel, ".menu-item", "复制回答"));
    await waitIn(panel, "复制了回答", `${copiedTexts}.length === 1`);
    assert.equal((await panel.evaluate(copiedTexts))[0], answer, "时间点带回方括号，和存着的回答一字不差");
    await waitIn(panel, "说已复制", copiedSaid);
    assert.equal(await panel.evaluate(`(${qaSheet}).querySelector(".layer-toast")?.textContent`), "已复制", "抽屉盖住了顶上那一行，在抽屉里说");
    const visible = await panel.evaluate(`(() => {
      const dialog = ${qaSheet};
      const area = dialog.querySelector(".overlay-content");
      const message = dialog.querySelector(".layer-toast").getBoundingClientRect();
      return area.scrollTop > 0 && message.top >= dialog.querySelector("header").getBoundingClientRect().bottom && message.bottom <= area.getBoundingClientRect().top + 1;
    })()`);
    assert.ok(visible, "反馈在标题和滚动区之间，用户仍在阅读原来的位置");

    await tap(panel, ".qa-entry .menu-anchor button");
    await waitIn(panel, "删除带着提醒", `[...document.querySelectorAll(".menu-item")].some((item) => item.textContent.includes("删除") && item.textContent.includes("删除后无法恢复"))`);
    assert.ok(await clickText(panel, ".menu-item", "删除"));
    await waitIn(panel, "那一条没了", `!document.querySelector(".qa-entry[data-id='${COPY_QA_ID}']")`);
    await waitIn(panel, "说删掉了", `(${qaSheet}).querySelector(".layer-toast")?.textContent === "已删除这条问答"`);
    await panel.evaluate(`(${qaSheet}).querySelector(".overlay-head [aria-label='关闭']").click(), true`);
    await waitIn(panel, "抽屉关上", `${qaSheet}?.open === false`);
  } finally {
    await editDatabase(panel, {}, { qa: [COPY_QA_ID] });
    if (tabId !== null) await closeTab(from, tabId);
  }
});

test("侧边栏：结论带着标题译名时顶上的标题显示译名、悬停是原标题；没有译名的旧结论照旧显示原标题", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const heading = `[document.querySelector(".video-title")?.textContent ?? "", document.querySelector(".video-title")?.getAttribute("title") ?? ""]`;
  // 新标签页里结论从本机先到，视频信息读到之前原标题还是标签页标题，所以等标题和悬停都换好再核对。
  const headingIs = (shown, hover) => `((pair) => pair[0] === ${JSON.stringify(shown)} && pair[1] === ${JSON.stringify(hover)})(${heading})`;
  const tabs = [];
  /** 把这份结论写进本机，再在新标签页里打开同一个视频，侧边栏跟过去重读。 */
  const showWith = async (verdict, label) => {
    const overview = {
      schemaVersion: 1,
      videoKey: VIDEO,
      snapshot: { title: FIRST_TITLE, author: "" },
      analysis: { chapters: [{ title: "页面测试的章节", timestamp: "0:00", timestampSeconds: 0, summary: "" }], keyQuotes: [], verdict },
      updatedAt: 1,
    };
    await editDatabase(panel, { overviews: [overview] });
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    await waitIn(panel, label, `${textOf(".verdict-text")} === ${JSON.stringify(verdict.summary)}`);
  };
  try {
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    await waitIn(panel, "字幕读到，还没有概览", `${textOf(".video-title")} === ${JSON.stringify(FIRST_TITLE)}`);
    assert.deepEqual(await panel.evaluate(heading), [FIRST_TITLE, FIRST_TITLE], "还没有概览时是原标题");

    await showWith({ verdict: "可以看", summary: "带译名的结论", translatedTitle: "A Long Sample Video" }, "带译名的结论摆出来");
    await waitIn(panel, "标题换成译名，悬停是原标题", headingIs("A Long Sample Video", FIRST_TITLE));
    assert.deepEqual(await panel.evaluate(heading), ["A Long Sample Video", FIRST_TITLE], "标题是译名，悬停是原标题");

    await showWith({ verdict: "可以看", summary: "旧版的结论" }, "没有译名的结论摆出来");
    await waitIn(panel, "标题和悬停都是原标题", headingIs(FIRST_TITLE, FIRST_TITLE));
    assert.deepEqual(await panel.evaluate(heading), [FIRST_TITLE, FIRST_TITLE], "旧结论没有译名，照旧是原标题");
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

test("侧边栏：先读结论和收获，评分依据可展开。连读各章摘要时保留原文的展开位置", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const tabs = [];
  const verdict = {
    verdict: 4,
    summary: "先用样本检查索引。",
    value: "比较扫描行数。",
    reason: "第三个例子给出了完整步骤。",
    criteria: { detail: 3, evidence: 0, density: 2, spread: 1 },
  };
  const chapters = [
    { title: "读表", timestamp: "0:00", timestampSeconds: 0, summary: "找出耗时最多的查询。" },
    { title: "验证", timestamp: "0:20", timestampSeconds: 20, summary: "对比索引前后的结果。" },
    { title: "补充", timestamp: "1:00", timestampSeconds: 60, summary: "" },
  ];
  const overview = { schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, analysis: { chapters, keyQuotes: [], verdict }, updatedAt: 1 };
  try {
    await editDatabase(panel, { overviews: [overview] });
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    const toggle = 'document.querySelector(".chapter-digest-toggle")';
    const digests = '[...document.querySelectorAll(".chapter-list .chapter-summary")].map((el) => el.textContent)';
    await waitIn(panel, "概览读到", `Boolean(${toggle})`);
    assert.equal(await panel.evaluate('document.querySelector(".chapter-range")'), null, "没有重点时不加筛选");
    assert.deepEqual(await panel.evaluate(`[...document.querySelectorAll(".verdict > p")].slice(0, 2).map((node) => node.textContent)`), [verdict.summary, verdict.value]);
    assert.equal(await panel.evaluate('document.querySelector(".verdict-why").open'), false);
    await panel.evaluate('document.querySelector(".verdict-why summary").click(), true');
    assert.equal(await panel.evaluate(textOf(".verdict-why[open] > p:first-of-type")), verdict.reason);
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".watch-criteria dt")].map((el) => el.textContent)'), ["原片补充", "信息密度", "回看范围"], "不把未知项显示成低分");
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".watch-criteria dd")].map((el) => el.textContent)'), ["有完整过程", "适中", "集中在一两处"]);
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".criterion-meter")].map((el) => el.querySelectorAll("[data-filled]").length)'), [3, 2, 1]);
    assert.equal(await panel.evaluate('document.querySelector(".criteria-note")'), null);
    assert.deepEqual(await panel.evaluate(digests), []);
    await panel.evaluate(`${toggle}.click(), true`);
    await waitIn(panel, "展开摘要", `${toggle}.getAttribute("aria-expanded") === "true"`);
    assert.deepEqual(await panel.evaluate(digests), chapters.slice(0, 2).map((chapter) => chapter.summary));
    assert.equal(await panel.evaluate('document.querySelectorAll(".chapter-cue").length'), 0, "连读不加载原文");
    await panel.evaluate('document.querySelector(".chapter-toggle").click(), true');
    await waitIn(panel, "第一章单独打开", 'Boolean(document.querySelector(".chapter-cue"))');
    assert.deepEqual(await panel.evaluate(digests), chapters.slice(0, 2).map((chapter) => chapter.summary), "同一章没有重复摘要");
    await panel.evaluate(`${toggle}.click(), true`);
    await waitIn(panel, "退出连读", `${toggle}.getAttribute("aria-expanded") === "false"`);
    assert.deepEqual(await panel.evaluate(digests), [chapters[0].summary], "已经打开的一章仍显示摘要");
    assert.equal(await panel.evaluate('Boolean(document.querySelector(".chapter-cue"))'), true);
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

test("侧边栏：连读中途回看结论或搜索后能回到原处，切到重点从第一条开始", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const chapters = Array.from({ length: 60 }, (_, index) => ({
    title: `步骤 ${index + 1}`,
    timestampSeconds: index * 20,
    summary: index === 42 ? "检查执行计划。" : "记录几次测量的结果，再计算中位数。",
  }));
  const verdict = { verdict: 4, summary: "测量要做对照。", reason: "几次测量要保证条件一致。", keyStarts: [20, 840] };
  const overview = { schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, analysis: { chapters, keyQuotes: [], verdict }, updatedAt: 1 };
  try {
    await editDatabase(from, { overviews: [overview] });
    await withVideo(ctx, async (panel) => {
      await panel.setReducedMotion(true);
      await panel.setWidth(320, 650);
      await waitIn(panel, "全部章节出现", 'document.querySelectorAll(".ai-overview .chapter").length === 60');
      const jump = 'document.querySelector(".verdict-jump")';
      assert.ok(await panel.evaluate(`!${jump}?.offsetWidth`), "结论在眼前，不显示回看入口");
      await panel.click(".chapter-digest-toggle");
      await waitIn(panel, "连读", 'document.querySelectorAll(".chapter-summary").length === 60');
      const place = 'document.querySelector(\'.ai-overview .chapter[data-index="22"]\')';
      await panel.evaluate(`${place}.scrollIntoView({ block: "center" }), true`);
      const toolbar = 'document.querySelector(".ai-overview .chapters-head")';
      const pinned = `Math.abs(${toolbar}.getBoundingClientRect().top - document.querySelector(".panel-top").getBoundingClientRect().bottom) < 1`;
      await waitIn(panel, "目录工具停在模式栏下", pinned);
      const before = await panel.evaluate(`${place}.getBoundingClientRect().top`);
      // 直接点屏幕上的按钮。通用 click 会先居中目标，改变准备验证的阅读位置。
      const clickHere = async (selector) => {
        const [x, y] = await panel.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
        await panel.clickAt(x, y);
      };
      await waitIn(panel, "结论滚出视口后能回看", `${jump}?.offsetWidth && ${jump}.textContent === "回看结论"`);
      await clickHere(".verdict-jump");
      const atVerdict = `${jump}.textContent === "回到原处" && Math.abs(document.querySelector(".verdict").getBoundingClientRect().top - document.querySelector(".panel-top").getBoundingClientRect().bottom - 8) < 2`;
      await waitIn(panel, "回看结论，焦点留在返回按钮", `${atVerdict} && document.activeElement === ${jump}`);
      await panel.pressEnter();
      await waitIn(panel, "回车返回原章原位置，保留连读和焦点", `Math.abs(${place}.getBoundingClientRect().top - ${before}) < 2 &&
        ${jump}.textContent === "回看结论" && document.activeElement === ${jump} && document.querySelectorAll(".chapter-summary").length === 60`);
      await panel.pressEnter();
      await waitIn(panel, "再次回看", atVerdict);
      await tap(panel, ".verdict-why summary");
      await waitIn(panel, "展开评分依据", 'document.querySelector(".verdict-why").open');
      await clickHere(".verdict-jump");
      await waitIn(panel, "结论变高仍返回原章原位置", `Math.abs(${place}.getBoundingClientRect().top - ${before}) < 2`);
      await clickHere(".verdict-jump");
      await waitIn(panel, "回看后主动滚到别处", atVerdict);
      await panel.evaluate(`${place}.scrollIntoView({ block: "center" }), true`);
      await waitIn(panel, "手动滚动清掉回程", `${jump}.textContent === "回看结论" && ${pinned}`);
      await clickHere(".chapter-search-toggle");
      await waitIn(panel, "不需回到开头就能搜索", 'document.activeElement.matches(".chapter-search input")');
      await panel.evaluate('(() => { const box = document.activeElement; box.value = "计划"; box.dispatchEvent(new Event("input", { bubbles: true })); })()');
      await waitIn(panel, "搜索后第一条可见", `(() => {
        const row = document.querySelector(".ai-overview .chapter");
        const r = row?.getBoundingClientRect();
        return row?.dataset.index === "42" && r.top >= ${toolbar}.getBoundingClientRect().bottom - 1 && r.bottom < innerHeight;
      })()`);
      await pressAtFocus(panel, "Escape");
      await waitIn(panel, "退出后仍在刚才的位置", `${place} && Math.abs(${place}.getBoundingClientRect().top - ${before}) < 2 && ${pinned}`);
      assert.ok(await panel.evaluate('document.activeElement.matches(".chapter-search-toggle")'));
      await clickHere(".chapter-key-filter");
      await waitIn(panel, "首个重点在屏幕上", `(() => {
        const row = document.querySelector(".ai-overview .chapter");
        return row?.dataset.index === "1" && row.getBoundingClientRect().top >= ${toolbar}.getBoundingClientRect().bottom - 1 && row.getBoundingClientRect().bottom < innerHeight;
      })()`);
      await panel.setWidth(320, 420);
      assert.notEqual(await panel.evaluate(`getComputedStyle(${toolbar}).position`), "sticky", "矮窗口让出阅读空间");

      // 矮窗口没有吸顶目录。这里用英文、大字和时间码主题核对回看按钮的空间。
      await clickHere(".chapter-all-filter");
      const settings = await setLanguage(panel, "en");
      try {
        await waitIn(panel, "切到英文", 'document.documentElement.lang === "en"');
        await panel.setWidth(300, 420);
        await panel.setAppearance({ accentTheme: "timecode", themeMode: "light", uiFontScale: 125 });
        await panel.evaluate(`${place}.scrollIntoView({ block: "center" }), true`);
        await waitIn(panel, "窄栏显示回看入口", `${jump}.offsetWidth && ${jump}.getAttribute("aria-label") === "Takeaway"`);
        const y = await panel.evaluate("scrollY");
        const fits = `(() => {
          const box = ${jump}.getBoundingClientRect();
          return box.width >= 24 && box.left >= document.querySelector(".modes").getBoundingClientRect().right &&
            box.right <= document.querySelector(".mode-row .icon-button").getBoundingClientRect().left;
        })()`;
        assert.ok(await panel.evaluate(fits), "不挡模式和笔记");
        await clickHere(".verdict-jump");
        await waitIn(panel, "窄栏可以返回", `${jump}.getAttribute("aria-label") === "Back to reading" && ${fits}`);
        await clickHere(".verdict-jump");
        await waitIn(panel, "矮窗口回到原位", `Math.abs(scrollY - ${y}) < 2`);
      } finally {
        await restoreSettings(panel, settings);
      }
    });
  } finally {
    await editDatabase(from, {}, { overviews: [VIDEO] });
  }
});

test("侧边栏：按阅读时间逐层加深，搜索覆盖全片，回到不限时原文和筛选还在", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const tabs = [];
  const chapters = Array.from({ length: 60 }, (_, i) => ({
    title: i === 35 ? "隐藏样例" : `测量 ${i}`,
    timestampSeconds: i * 20,
    summary: i === 40 ? "更正：只看工作日。" : "测量同一批订单的耗时。".repeat(4),
  }));
  const verdict = { verdict: 2, summary: "复测需要对照。", value: "检查扫描行数。", keyStarts: [20] };
  const keyQuotes = [{ timestampSeconds: 21, quote: "把索引列序记录下来。" }];
  const overview = { schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, analysis: { chapters, keyQuotes, verdict }, updatedAt: 1 };
  const selector = (index) => `.reading-options button:nth-child(${index})`;
  const list = '[...document.querySelectorAll(".ai-overview .chapter")].map((el) => Number(el.dataset.index))';
  const ids = () => panel.evaluate(list);
  const choose = async (i) => {
    await panel.click(selector(i));
    await waitIn(panel, "选中阅读时间", `document.querySelector("${selector(i)}").getAttribute("aria-pressed") === "true"`);
  };
  try {
    await editDatabase(panel, { overviews: [overview] });
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    await panel.setReducedMotion(true);
    await panel.setWidth(320, 660);
    await waitIn(panel, "显示时长和完整目录", `Boolean(document.querySelector(".reading-time")) && ${list}.length === 60`);
    await panel.click(".ai-overview .chapter-toggle");
    await waitIn(panel, "打开原文", 'Boolean(document.querySelector(".chapter-cue"))');
    await panel.click(".chapter-key-filter");
    await waitIn(panel, "只选重点", `${list}.length === 1`);
    await choose(1);
    const short = await ids();
    assert.deepEqual(short, [1, 40]);
    assert.equal(await panel.evaluate('document.querySelectorAll(".chapter-cue").length'), 0);
    assert.equal(await panel.evaluate('document.querySelectorAll(".chapter-digest").length'), short.length);
    assert.match(await panel.evaluate(textOf(".reading-estimate")), /约 .*秒.*选读/);
    await panel.click(".chapter-search-toggle");
    await waitIn(panel, "搜索框有焦点", 'document.activeElement.matches(".chapter-search input")');
    await typeSearch(panel, "隐藏样例");
    await waitIn(panel, "限时范围外的章节也能找到", `${list}.join() === "35"`);
    await pressAtFocus(panel, "Escape");
    await waitIn(panel, "关闭搜索后回到限时范围", `${list}.join() === "${short.join()}"`);
    await choose(2);
    const medium = await ids();
    assert.ok(short.every((i) => medium.includes(i)) && medium.length > short.length);
    assert.deepEqual(medium.slice(0, 2), [40, 1]);
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".reading-section")].map(n=>n.textContent)'), ["条件与更正", "核心要点", "相关内容"]);
    await panel.click(".chapter-search-toggle");
    await waitIn(panel, "按作用分组时也能跨组搜索", 'document.activeElement.matches(".chapter-search input")');
    await typeSearch(panel, "隐藏样例");
    await waitIn(panel, "分组外仍可搜索", `${list}.join() === "35"`);
    await pressAtFocus(panel, "Escape");
    await waitIn(panel, "搜索结束恢复分组", `${list}.join() === "${medium.join()}"`);
    await choose(3);
    const deep = await ids();
    assert.ok(medium.every((i) => deep.includes(i)) && deep.length > medium.length);
    assert.deepEqual(deep, [...deep].sort((a, b) => a - b));
    assert.equal(await panel.evaluate('document.querySelector(".reading-section")'), null);
    assert.equal(await panel.evaluate(textOf(".reading-source-label")), "概览摘录");
    assert.equal(await panel.evaluate(textOf('.reading-quote .quote-text')), keyQuotes[0].quote);
    assert.equal(await panel.evaluate(textOf('.reading-quote .stamp')), "0:21");
    const settings = await setLanguage(panel, "en");
    try {
      for (const [lang, expected] of [["en", "Reading time"], ["zh-Hant", "閱讀時間"], ["zh", "阅读时间"]]) {
        await setLanguage(panel, lang);
        await waitIn(panel, "时长标签随语言切换", `document.querySelector(".reading-time")?.getAttribute("aria-label") === ${JSON.stringify(expected)}`);
        await panel.setWidth(300, 690);
        for (const accentTheme of Object.keys(ACCENT_THEMES)) {
          for (const themeMode of ["light", "dark"]) {
            await panel.setAppearance({ accentTheme, themeMode, uiFontScale: 125 });
            const label = [lang, accentTheme, themeMode].join(" ");
            assert.equal(await panel.evaluate(`[...document.querySelectorAll(".reading-options button")].filter(b => {
              const r = b.getBoundingClientRect();
              return b.scrollWidth > b.clientWidth + 1 || r.left < 0 || r.right > innerWidth || r.height < 24;
            }).length`), 0, label);
            const targets = [".reading-label", selector(1), selector(3), ".reading-estimate"];
            for (const [target, ratio] of await panel.contrastAll(targets)) {
              assert.ok(ratio >= 4.5, label + " " + target + " " + ratio);
            }
          }
        }
      }
    } finally {
      await restoreSettings(panel, settings);
      await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 100 });
    }
    await choose(4);
    assert.deepEqual(await ids(), [1]);
    await panel.click(".chapter-all-filter");
    await waitIn(panel, "完整目录和原文都恢复", `${list}.length === 60 && Boolean(document.querySelector(".chapter-cue"))`);
    assert.equal(await panel.evaluate('document.querySelector(".reading-estimate")'), null);
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

test("侧边栏：从重点搜索所有章节的标题和摘要，命中保留原下标，关闭后回到重点和原文", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const chapters = Array.from({ length: 12 }, (_, index) => ({
    title: index === 2 ? "C++ [A]" : `测量 ${index + 1}`,
    timestamp: `0:${String(index * 5).padStart(2, "0")}`,
    timestampSeconds: index * 5,
    summary: index === 10 ? "İstanbul 的 SQL 查询耗时。" : index === 8 ? "再检查一次 c++ [a]。" : "记录耗时。",
  }));
  const verdict = { verdict: 4, summary: "复测对照。", keyStarts: [0, 5] };
  const overview = { schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, analysis: { chapters, keyQuotes: [], verdict }, updatedAt: 1 };
  const tabs = [];
  try {
    await editDatabase(panel, { overviews: [overview] });
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    const button = ".chapter-search-toggle";
    const input = ".chapter-search input";
    const list = '[...document.querySelectorAll(".ai-overview .chapter-list .chapter")].map((el) => Number(el.dataset.index))';
    await waitIn(panel, "长目录有搜索入口", `Boolean(document.querySelector("${button}"))`);
    await panel.click(".ai-overview .chapter-toggle");
    await waitIn(panel, "开场原文", 'Boolean(document.querySelector(".chapter-cue"))');
    await panel.click(".chapter-key-filter");
    await waitIn(panel, "只看重点", `${list}.length === 2`);
    await panel.click(button);
    await waitIn(panel, "搜索框有焦点", `document.activeElement.matches("${input}")`);
    await typeSearch(panel, "c++ [a]");
    await waitIn(panel, "找到标题和摘要", 'document.querySelectorAll(".chapter mark").length === 2');
    assert.deepEqual(await panel.evaluate(list), [2, 8]);
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".chapter mark")].map((el) => el.textContent)'), ["C++ [A]", "c++ [a]"]);
    assert.equal(await panel.evaluate('document.querySelector(".chapter-cue")'), null);
    await typeSearch(panel, "sql");
    await waitIn(panel, "偏移不影响高亮", 'document.querySelector(".chapter mark")?.textContent === "SQL"');
    assert.deepEqual(await panel.evaluate(list), [10]);
    assert.equal(await panel.evaluate(textOf(".ai-overview .chapter-time")), "0:50");
    assert.equal(await panel.evaluate(textOf(".chapter-search .search-count")), "1/12");
    await typeSearch(panel, "没有这句");
    await waitIn(panel, "找不到时给出反馈", 'document.querySelector(".chapter-search-empty")?.textContent.includes("没有匹配")');
    assert.deepEqual(await panel.evaluate(list), []);
    assert.equal(await pressAtFocus(panel, "Escape"), false);
    await waitIn(panel, "回到搜索按钮", `document.activeElement.matches("${button}")`);
    assert.deepEqual(await panel.evaluate(list), [0, 1]);
    assert.equal(await panel.evaluate('document.querySelector(".chapter-key-filter").getAttribute("aria-pressed")'), "true");
    await panel.click(".chapter-all-filter");
    await waitIn(panel, "先前的原文仍在", 'Boolean(document.querySelector(".chapter-cue"))');
    await panel.click(button);
    await waitIn(panel, "重新搜索时没有旧内容", `document.activeElement.matches("${input}") && document.activeElement.value === ""`);
    await panel.click(".chapter-search .button");
    await waitIn(panel, "关闭按钮恢复完整列表", `${list}.length === 12 && !document.querySelector("${input}")`);
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

test("侧边栏：精读的分章进度按原片时间定位，密集章节不会把末尾挤到屏幕外", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const video = videoKey({ platform: "bilibili", videoId: BRIEF_SAMPLE.id });
  const chapters = Array.from({ length: 175 }, (_, i) => ({ title: `分段 ${i}`, timestampSeconds: i, summary: "样例" }));
  const overview = { schemaVersion: 1, videoKey: video, snapshot: { title: "样例短片", author: "" }, analysis: { chapters, keyQuotes: [] }, updatedAt: 1 };
  try {
    await editDatabase(from, { overviews: [overview] });
    await withVideo(ctx, async (panel) => {
      await panel.setWidth(300, 720);
      await panel.setAppearance({ accentTheme: "timecode", themeMode: "light", uiFontScale: 125 });
      await waitIn(panel, "精读显示 175 段", 'document.querySelectorAll(".chapter-strip-piece").length === 175');
      const [total, start, end] = await panel.evaluate(`(() => {
        const area = document.querySelector(".chapter-strip").getBoundingClientRect();
        const last = document.querySelectorAll(".chapter-strip-piece")[174].getBoundingClientRect();
        return [area.width, last.left - area.left, last.right - area.left];
      })()`);
      assert.ok(total > 0 && Math.abs(start - total * 174 / 180) <= 1 && Math.abs(end - total) <= 1, JSON.stringify({ total, start, end }));
      assert.equal(await panel.overflowsX(), false);
    }, BRIEF_SAMPLE.id);
  } finally {
    await editDatabase(from, {}, { overviews: [video] });
  }
});

test("侧边栏：已有概览但服务没配好时只给一次设置入口，导出可用，配置恢复后可以补缺", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const overview = {
    schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, updatedAt: 1,
    analysis: { chapters: [{ title: "旧章节", timestampSeconds: 0, summary: "还能阅读。" }], keyQuotes: [] },
    analysisFailures: [{ index: 1, startSeconds: 30, endSeconds: 60 }],
  };
  const before = await from.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
  const stored = await storedSettings(ANTHROPIC);
  try {
    await editDatabase(from, { overviews: [overview] });
    await withVideo(ctx, async (panel) => {
      const buttons = '[...document.querySelectorAll(".overview-actions .button:not(:disabled)")].map((node) => node.textContent)';
      await waitIn(panel, "已有章节可以导出", `${buttons}.includes("导出学习稿")`);
      await waitIn(panel, "设置入口代替两个停用的操作", `${buttons}.includes("设置 AI 服务")`);
      assert.equal(await panel.evaluate('document.querySelector(".overview-actions .button:disabled") === null'), true);
      assert.deepEqual(await panel.evaluate(buttons), ["设置 AI 服务", "导出学习稿"]);
      try {
        await panel.evaluate(`chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}).then(() => true)`);
        await waitIn(panel, "重载后没记住密钥", `${buttons}.includes("重新填写密钥")`);
        await panel.evaluate(`chrome.storage.session.set(${JSON.stringify(stored.session)}).then(() => true)`);
        await waitIn(panel, "填好密钥后可补缺和重新生成", `${buttons}.includes("补上缺的部分") && ${buttons}.includes("重新生成概览")`);
      } finally {
        await from.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify(before)}), chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)})]).then(() => true)`);
      }
      // 侧栏会被下一项复用。存储写完时配置还没复查完，等设置入口恢复再离开视频。
      await waitIn(panel, "恢复未配置服务时的设置入口", `${buttons}.includes("设置 AI 服务")`);
    });
  } finally {
    await editDatabase(from, {}, { overviews: [VIDEO] });
  }
});

test("侧边栏：目录缺段、截断或取样时不把缺口算进重点时长，仍能读重点摘要", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const chapters = [
    { title: "测量", timestampSeconds: 0, summary: "先记下耗时。" },
    { title: "复测", timestampSeconds: 300, summary: "再测一次。" },
  ];
  const missing = [{ index: 1, startSeconds: 30, endSeconds: 299 }];
  const verdict = { verdict: 4, summary: "对比两次耗时。", keyStarts: [0] };
  const base = { chapters, keyQuotes: [], verdict };
  try {
    for (const partial of [
      { analysis: base, analysisFailures: missing },
      { analysis: { ...base, truncatedRanges: missing } },
      { analysis: { ...base, sampled: true } },
    ]) {
      const overview = { schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, ...partial, updatedAt: 1 };
      await editDatabase(from, { overviews: [overview] });
      await withVideo(ctx, async (panel) => {
        const key = 'document.querySelector(".chapter-key-filter")';
        await waitIn(panel, "重点入口", `Boolean(${key})`);
        assert.equal(await panel.evaluate(`${key}.innerText.trim()`), "重点 1 章");
        assert.equal(await panel.evaluate(`${key}.title`), "");
        assert.equal(await panel.evaluate(`${key}.getAttribute("aria-label")`), null);
        assert.equal(await panel.evaluate('[...document.querySelectorAll(".ai-overview .chapter-span")].every((node) => Number(node.style.getPropertyValue("--share")) === 0)'), true);
        await panel.click(".chapter-key-filter");
        await waitIn(panel, "仍可只读重点", 'document.querySelector(".chapter-summary")?.innerText === "先记下耗时。"');
      });
    }
  } finally {
    await editDatabase(from, {}, { overviews: [VIDEO] });
  }
});

test("侧边栏：只看重点先读这些章的摘要，合计按原章节算，切回全部保留上次展开的原文", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const chapters = [
    { title: "开场", timestamp: "0:00", timestampSeconds: 0, summary: "介绍问题。" },
    { title: "测量", timestamp: "0:10", timestampSeconds: 10, summary: "先记下耗时。" },
    { title: "补充", timestamp: "0:30", timestampSeconds: 30, summary: "检查测试环境。" },
    { title: "复测", timestamp: "1:10", timestampSeconds: 70, summary: "多次复测。" },
    { title: "结尾", timestamp: "1:45", timestampSeconds: 105, summary: "" },
  ];
  const verdict = { verdict: 4, summary: "对比两次耗时。", keyStarts: [70, 10, 10, 314] };
  const overview = { schemaVersion: 1, videoKey: VIDEO, snapshot: { title: FIRST_TITLE, author: "" }, analysis: { chapters, keyQuotes: [], verdict }, updatedAt: 1 };
  const tabs = [];
  try {
    await editDatabase(panel, { overviews: [overview] });
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    const focus = 'document.querySelector(".chapter-key-filter")';
    const all = 'document.querySelector(".chapter-all-filter")';
    const list = '[...document.querySelectorAll(".ai-overview .chapter-list .chapter")].map((el) => Number(el.dataset.index))';
    await waitIn(panel, "概览已读到", 'document.querySelectorAll(".ai-overview .chapter-list .chapter").length === 5');
    assert.ok(await panel.evaluate(`Boolean(${focus})`));
    assert.match(await panel.evaluate(`${focus}.textContent`), /重点 2 章.*共 55 秒/);
    assert.match(await panel.evaluate(`${focus}.getAttribute("aria-label")`), /重点 2.*原片.*0:55/);
    await panel.evaluate('document.querySelector(".chapter-toggle").click(), true');
    await waitIn(panel, "开场原文", 'Boolean(document.querySelector(".chapter-cue"))');
    await panel.evaluate(`${focus}.click(), true`);
    await waitIn(panel, "进入重点", `${focus}.getAttribute("aria-pressed") === "true"`);
    assert.deepEqual(await panel.evaluate(list), [1, 3], "保持原片顺序和原下标");
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".chapter-summary")].map((el) => el.textContent)'), [chapters[1].summary, chapters[3].summary]);
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".ai-overview .chapter-time")].map((el) => el.textContent)'), ["0:10", "1:10"]);
    assert.equal(await panel.evaluate('document.querySelectorAll(".chapter-cue").length'), 0);
    await panel.evaluate('document.querySelector(".chapter-digest-toggle").click(), true');
    await waitIn(panel, "收起重点摘要", '!document.querySelector(".chapter-summary")');
    await panel.evaluate(`${all}.click(), true`);
    await waitIn(panel, "恢复原文", `${all}.getAttribute("aria-pressed") === "true" && Boolean(document.querySelector(".chapter-cue"))`);
    assert.deepEqual(await panel.evaluate(list), [0, 1, 2, 3, 4]);
    assert.deepEqual(await panel.evaluate('[...document.querySelectorAll(".chapter-summary")].map((el) => el.textContent)'), [chapters[0].summary], "切换范围不影响另一边的展开状态");
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

test("侧边栏：结论带着评论区时，章节下面摆「评论区」一块，口碑标签加一句话，要点点开露出原评论；评论的标记写在章节旁边", async (ctx) => {
  const from = await ctx.open(LAUNCHER);
  const panel = await ctx.openSidePanel(from);
  const tabs = [];
  const comments = {
    readCount: 15,
    tag: "有人指出错误",
    line: "页面测试的评论区一句话",
    points: [{ text: "页面测试的要点", quotes: [{ text: "页面测试的原评论", likes: 230, pinned: true }] }],
    marks: [{ start: 0, kind: "有误" }],
  };
  const overview = {
    schemaVersion: 1,
    videoKey: VIDEO,
    snapshot: { title: FIRST_TITLE, author: "" },
    analysis: { chapters: [{ title: "页面测试的章节", timestamp: "0:00", timestampSeconds: 0, summary: "" }], keyQuotes: [], verdict: { verdict: "可以看", summary: "带评论区的结论", comments } },
    updatedAt: 1,
  };
  try {
    await editDatabase(panel, { overviews: [overview] });
    tabs.push(await openTab(panel, watchPage(FIRST_ID)));
    await waitIn(panel, "评论区摆出来", `${textOf(".comment-block .comment-line")}.includes("页面测试的评论区一句话")`);
    assert.equal(await panel.evaluate(`${textOf(".comment-block .section-title")}`), "已读 15 条评论");
    const shown = await panel.evaluate(`({
      tag: document.querySelector(".comment-block .badge")?.textContent ?? "",
      note: document.querySelector(".chapter-note")?.textContent ?? "",
      open: document.querySelector(".comment-point")?.open ?? null,
      count: document.querySelector(".comment-count")?.textContent ?? "",
    })`);
    assert.deepEqual(shown, { tag: "有人指出错误", note: "评论认为有误", open: false, count: "1 条评论" }, "原评论默认收着");
    await panel.evaluate(`(document.querySelector(".comment-point summary").click(), true)`);
    await waitIn(panel, "点开露出原评论", `${textOf(".comment-quote-text")} === "页面测试的原评论"`);
    assert.equal(await panel.evaluate(`document.querySelector(".comment-quote-meta")?.textContent ?? ""`), "置顶 · 赞 230");
  } finally {
    await editDatabase(panel, {}, { overviews: [VIDEO] });
    for (const tabId of tabs) await closeTab(from, tabId);
  }
});

test("侧边栏：没设置 AI 服务时不摆本窗口全部生成；设置好以后它在「生成概览」那排按钮里，清点时回到速读最上面写清几个视频、要新生成几个，取消回到那排按钮", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    const batchButton = `[...document.querySelectorAll(".ai-overview .state-actions .batch-start .button")].find((node) => node.textContent.startsWith("本窗口全部生成"))`;
    await waitIn(panel, "没设置时的主按钮", `[...document.querySelectorAll(".ai-overview .button")].some((node) => node.textContent === "设置 AI 服务")`);
    assert.equal(await panel.evaluate(`Boolean(${batchButton})`), false, "没设置时不摆");

    // 只在这个测试里配好模型服务，做完还原，后面的测试照旧是没设置的样子。
    const before = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
    const stored = await storedSettings(ANTHROPIC);
    await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}), chrome.storage.session.set(${JSON.stringify(stored.session)})]).then(() => true)`);
    try {
      await waitIn(panel, "批量按钮能点", `${batchButton}?.disabled === false`);
      assert.equal(await panel.evaluate(`(${batchButton}).dataset.variant`), "text", "和导出学习稿一个样子");
      await panel.evaluate(`(${batchButton}).click(), true`);
      await waitIn(panel, "清点完给出确认", `${textOf(".batch-bar .batch-status")} === "本窗口有 1 个视频，将生成 1 份概览。"`);
      assert.equal(await panel.evaluate(`document.querySelector(".skim").firstElementChild?.matches(".batch-bar")`), true, "确认时在速读最上面");
      assert.equal(await panel.evaluate(`Boolean(${batchButton})`), false, "那排按钮里先不摆");
      assert.match(await panel.evaluate(textOf(".batch-bar .batch-notice")), /会使用 API 额度.*同时.*关闭侧边栏后仍会继续/);
      assert.ok(await panel.evaluate(`[...document.querySelectorAll(".batch-bar .button")].some((node) => node.textContent === "开始生成 1 个")`), "确认按钮写着要生成几个");
      // 不真的开始：生成、停止和重开接上在端到端里走。
      assert.ok(await clickText(panel, ".batch-bar .button", "取消"));
      await waitIn(panel, "取消以后回到按钮", `Boolean(${batchButton})`);
    } finally {
      await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify(before)}), chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)})]).then(() => true)`);
    }
  });
});

test("侧边栏：打开时生成概览因为额度用完停着时，顶上一行说停了、给「恢复」，点了就恢复；再停一次，关掉开关以后这一行也消失", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    const before = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
    const stored = await storedSettings(ANTHROPIC);
    // 点「恢复」以后后台会把开着的视频页过一遍：门槛调到最高，这个 30 分钟的视频不会真的生成。
    const settings = { ...stored.local[SETTINGS_STORAGE_KEY], autoOverview: true, autoOverviewMinutes: 180 };
    const paused = { tried: [], sent: [], paused: { reason: "quota", at: Date.now() } };
    const setLocal = (value) => panel.evaluate(`chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: value })}).then(() => true)`);
    const pause = () => panel.evaluate(`chrome.storage.session.set(${JSON.stringify({ [AUTO_LEDGER_KEY]: paused })}).then(() => true)`);
    const resumed = `chrome.storage.session.get(${JSON.stringify(AUTO_LEDGER_KEY)}).then((items) => !items[${JSON.stringify(AUTO_LEDGER_KEY)}]?.paused)`;
    try {
      // 开关一动后台就清掉暂停。等预放的记录真的清掉再模拟下一次额度用完，避免两次存储操作相互覆盖。
      await panel.evaluate(`chrome.storage.session.set(${JSON.stringify(stored.session)}).then(() => true)`);
      await pause();
      await setLocal(settings);
      await waitIn(panel, "打开开关后后台已恢复", resumed);
      await waitIn(panel, "配置齐了", `!document.querySelector('.notice[data-id="config"]')`);
      await pause();
      await setLocal({ ...settings, analysisChunkMode: "short" });
      const pausedLine = `.notice[data-id="auto-paused"]`;
      await waitIn(panel, "暂停的提示", `${textOf(pausedLine + " .notice-text")} === "API 额度用完了，「打开时生成概览」已暂停"`);
      assert.equal(await panel.evaluate(textOf(pausedLine + " .notice-action")), "恢复");
      // 点「恢复」：后台恢复，告诉页面以后这一行消失。
      await tap(panel, pausedLine + " .notice-action");
      await waitIn(panel, "点了恢复，提示消失", `!document.querySelector(${JSON.stringify(pausedLine)})`);
      await waitIn(panel, "后台的暂停记录清掉了", resumed);

      // 再停一次，关掉开关：后台同样从暂停里恢复，这一行消失。
      await pause();
      await setLocal({ ...settings, analysisChunkMode: "long" });
      await waitIn(panel, "又停了", `Boolean(document.querySelector(${JSON.stringify(pausedLine)}))`);
      await setLocal({ ...settings, analysisChunkMode: "long", autoOverview: false });
      await waitIn(panel, "提示消失", `!document.querySelector(${JSON.stringify(pausedLine)})`);
      await waitIn(panel, "关掉开关后后台已恢复", resumed);
    } finally {
      await panel.evaluate(
        `Promise.all([chrome.storage.local.set(${JSON.stringify(before)}), chrome.storage.session.remove([${JSON.stringify(API_KEY_SESSION_KEY)}, ${JSON.stringify(AUTO_LEDGER_KEY)}])]).then(() => true)`,
      );
    }
  });
});

// 服务返回的原文里故意带一段标记：页面只能把它当文字显示。
const RETIRED_SAID = 'The model sample-old is no longer available to new users. Use sample-new instead. <a href="https://example.com/x">details</a> <img src=x onerror="alert(1)">';
const WRONG_KEY = "sk-test-wrongkey0000aaaa1111bbbb";
const GOOD_KEY = "sk-test-goodkey2222cccc3333dddd";

/** 本机的 OpenAI 兼容服务：错的密钥回 401 并回显半截密钥（有的服务就这样），对的密钥回 404 说型号下线了。 */
async function startRefusingService() {
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const wrong = String(req.headers.authorization ?? "").includes(WRONG_KEY);
      res.writeHead(wrong ? 401 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: wrong ? `Incorrect API key provided: ${WRONG_KEY.slice(0, 11)}****${WRONG_KEY.slice(-4)}.` : RETIRED_SAID } }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return {
    base: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve(undefined));
    }),
  };
}

test("侧边栏：模型服务回了带说明的报错时，三段式下面有一行默认收着的「服务返回的原文」，展开是纯文本；密钥不对时不带原话，看不到密钥", async (ctx) => {
  const service = await startRefusingService();
  try {
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
      const before = await panel.evaluate(`chrome.storage.local.get(${JSON.stringify([SETTINGS_STORAGE_KEY,KEY_EPOCH])})`);
      const configure = async (key) => {
        const stored = await storedSettings({ presetId: "custom", key, model: "sample-old", fields: { protocol: "openai", aiBaseUrl: service.base } });
        await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]:stored.local[KEY_EPOCH] })}), chrome.storage.session.set(${JSON.stringify(stored.session)})]).then(() => true)`);
      };
      const generateButton = `[...document.querySelectorAll(".button")].find((node) => node.textContent === "生成概览")`;
      const generate = async (label) => {
        await waitIn(panel, `${label}：生成概览能点`, `${generateButton}?.disabled === false`);
        await panel.evaluate(`(${generateButton}).click(), true`);
        await waitIn(panel, `${label}：报错`, `Boolean(document.querySelector(".error-line"))`, 20_000);
      };
      try {
        await configure(WRONG_KEY);
        await generate("密钥不对");
        assert.equal(await panel.evaluate(textOf(".error-line")), errorCopy("INVALID_AI_KEY").cause + errorCopy("INVALID_AI_KEY").impact + errorCopy("INVALID_AI_KEY").next);
        assert.equal(await panel.evaluate(`document.querySelectorAll(".service-said").length`), 0, "鉴权失败不带原话");
        const shown = await panel.evaluate(`document.documentElement.innerHTML`);
        for (const piece of [WRONG_KEY.slice(0, 11), WRONG_KEY.slice(-4)]) assert.ok(!shown.includes(piece), `页面上出现了密钥的片段 ${piece}`);

        await configure(GOOD_KEY);
        await generate("型号下线");
        await waitIn(panel, "原话那一行", `Boolean(document.querySelector(".service-said"))`);
        const said = await panel.evaluate(`(() => {
          const details = document.querySelector(".service-said");
          // 收起的 details 里，新版 Chrome 照样排版、只是不画，看得见与否用 checkVisibility 判断。
          const before = { open: details.open, visible: details.querySelector(".service-said-text").checkVisibility() };
          details.open = true;
          const text = details.querySelector(".service-said-text");
          return {
            before,
            summary: details.querySelector("summary")?.textContent,
            visible: text.checkVisibility(),
            text: text.textContent,
            elements: text.querySelectorAll("*").length,
            links: details.querySelectorAll("a, img").length,
          };
        })()`);
        assert.deepEqual(said.before, { open: false, visible: false }, "默认收着");
        assert.equal(said.summary, "服务返回的原文");
        assert.equal(said.visible, true, "点开以后看得到");
        assert.equal(said.text, RETIRED_SAID, "原样当文字显示");
        assert.equal(said.elements, 0, "原话里的标记没有变成元素");
        assert.equal(said.links, 0);
        assert.equal(await panel.evaluate(textOf(".error-line")), errorCopy("MODEL_OR_ENDPOINT_NOT_FOUND").cause + errorCopy("MODEL_OR_ENDPOINT_NOT_FOUND").impact + errorCopy("MODEL_OR_ENDPOINT_NOT_FOUND").next, "三段式照旧");
        assert.ok(!(await panel.evaluate(`document.documentElement.innerHTML`)).includes(GOOD_KEY.slice(8, 20)));
      } finally {
        await panel.evaluate(`Promise.all([chrome.storage.local.set(${JSON.stringify(before)}), chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)})]).then(() => true)`);
      }
    });
  } finally {
    await service.close();
  }
  // 这两次生成都是故意失败的，后台照常记一笔。
}, { expectedErrors: [/background\.js：概览生成失败 Error$/] });

test("侧边栏：不到 5 分钟的短视频打开就进精读，跟着播放的字幕在，不摆生成概览；没设置 AI 服务时也不摆整理字幕", async (ctx) => {
  await withVideo(
    ctx,
    async (panel) => {
      await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
      await waitIn(panel, "进了精读", `JSON.stringify(${modes}) === ${JSON.stringify(JSON.stringify(STUDY))}`);
      assert.equal(await panel.evaluate(`document.querySelector(".mode-view")?.getAttribute("aria-label")`), "精读");
      assert.equal(await panel.evaluate(`[...document.querySelectorAll(".button")].some((node) => node.textContent === "生成概览")`), false);
      assert.ok(await panel.evaluate(`[...document.querySelectorAll(".dock .button")].some((node) => node.textContent === "存笔记")`), "精读的工具条有存笔记");
      // 整理字幕要花额度：没设置 AI 服务时先不摆，顶上那一行带人去设置（配置检查是异步的，没问到时先摆着停用的，等它落定）。
      await waitIn(panel, "没设置时不摆整理字幕", `!document.querySelector(".study .tidy-row")`);
    },
    BRIEF_SAMPLE.id,
  );
});

// 精读的当前句在每套主题里怎么标：读的是计算出来的颜色，和主题变量比。
const activeCueLook = `(() => {
  const cue = document.querySelector(".cue[data-active='true']");
  if (!cue) return null;
  const color = (name) => { const probe = document.createElement("i"); probe.style.color = "var(" + name + ")"; document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; };
  const row = getComputedStyle(cue);
  const time = getComputedStyle(cue.querySelector(".cue-time"));
  return {
    rowBg: row.backgroundColor,
    rowShadow: row.boxShadow,
    timeBg: time.backgroundColor,
    timeColor: time.color,
    timeLine: time.borderRightWidth + " " + time.borderRightColor,
    vars: Object.fromEntries(["--bg", "--mark", "--on-mark", "--accent-text", "--bg-active", "--text", "--bg-subtle", "--panel-bg"].map((name) => [name, color(name)])),
  };
})()`;

test("侧边栏：三套主题各自标出精读的当前句：时间码铺页面底色、时间码是红底胶囊；荧光笔时间戳右边换粗线；色带铺浅底、时间用正文色", async (ctx) => {
  await withVideo(
    ctx,
    async (panel) => {
      await waitIn(panel, "进了精读", `JSON.stringify(${modes}) === ${JSON.stringify(JSON.stringify(STUDY))}`);
      await waitIn(panel, "播放到的那句标出来", `Boolean(document.querySelector(".cue[data-active='true']"))`);
      // 当前句的底色有过渡：先关掉，读到的是落定的颜色。
      await panel.evaluate(`(() => { const style = document.createElement("style"); style.id = "no-motion"; style.textContent = "*, *::before, *::after { transition: none !important; animation: none !important; }"; document.head.append(style); return true; })()`);
      try {
        for (const accentTheme of Object.keys(ACCENT_THEMES)) {
          for (const themeMode of ["light", "dark"]) {
            await panel.setAppearance({ accentTheme, themeMode, uiFontScale: 100 });
            const look = await panel.evaluate(activeCueLook);
            const label = `${accentTheme} ${themeMode}：${JSON.stringify(look)}`;
            assert.ok(look, label);
            const { vars } = look;
            if (accentTheme === "timecode") {
              assert.equal(look.rowBg, vars["--bg"], `当前句铺页面底色：${label}`);
              assert.deepEqual([look.timeBg, look.timeColor], [vars["--mark"], vars["--on-mark"]], `时间码是红底胶囊：${label}`);
            } else if (accentTheme === "marker") {
              assert.equal(look.rowBg, "rgba(0, 0, 0, 0)", `不铺底：${label}`);
              assert.equal(look.timeLine, `2px ${vars["--accent-text"]}`, `时间戳右边换成钢笔蓝的粗线：${label}`);
            } else if (accentTheme === "band") {
              assert.equal(look.rowBg, vars["--bg-active"], `整行铺当前句的底色：${label}`);
              assert.equal(look.timeColor, vars["--text"], `时间用正文色：${label}`);
            }
          }
        }
      } finally {
        await panel.evaluate(`(document.getElementById("no-motion")?.remove(), true)`);
        await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 100 });
      }
    },
    BRIEF_SAMPLE.id,
    playingWatchPage(BRIEF_SAMPLE.id),
  );
});

/** 精读里吸顶的几层在视口里的位置：模式切换和提示一层、当前章节、字幕的工具行；带上页面写进外壳的两个高度变量。 */
const stickyLayout = `(() => {
  const box = (selector) => { const node = document.querySelector(selector); if (!node) return null; const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; };
  const shell = document.querySelector(".panel")?.style;
  return { top: box(".panel-top"), notice: box(".panel-top .notice"), chapter: box(".study .chapter-bar"), tools: box(".study .cue-tools"), scrolled: scrollY, viewport: innerHeight, vars: [shell?.getPropertyValue("--panel-top-h"), shell?.getPropertyValue("--chapter-bar-h")] };
})()`;
/** 提示展开途中三层也可能碰巧相接。等提示完整露出，返回同一帧的位置供后面的断言使用。 */
const stickyStacked = `(() => {
  const at = ${stickyLayout};
  return at.top && at.notice && at.chapter && at.tools && Math.abs(at.top.top) < 1 &&
    at.notice.top >= 0 && at.notice.bottom <= at.top.bottom + 0.5 &&
    Math.abs(at.chapter.top - at.top.bottom) < 1 && Math.abs(at.tools.top - at.chapter.bottom) < 1 && at;
})()`;

test("侧边栏：精读里往下滚，模式切换和提示一起吸在顶上，当前章节和字幕的工具行接着吸在下面、彼此不压；360 和 400 宽时加起来都不到视口的四成", async (ctx) => {
  await withVideo(
    ctx,
    async (panel) => {
      await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
      await waitIn(panel, "进了精读", `JSON.stringify(${modes}) === ${JSON.stringify(JSON.stringify(STUDY))}`);
      // 顶上那一行提示要先在（这个样例是字幕时间轴对不上的提示，窄宽度下折成两行）。
      await waitIn(panel, "顶上有一行提示", `Boolean(document.querySelector(".panel-top .notice"))`);
      // 当前章节要等侧边栏问到播放位置才出来，早晚不定：先等它在，每一轮都量得到三层。
      await waitIn(panel, "当前章节出来了", `Boolean(document.querySelector(".study .chapter-bar"))`);
      // 字幕跟着播放，当前句一出来就被滚到中间，这一下在章节条画出来以后才跑；直接 scrollTo 不算用户在滚，跟随晚一点到就把页面拉回顶上。
      // 像用户那样在字幕上滚一下滚轮，停下跟随，等「回到当前句」出来再往下滚。
      await panel.evaluate(`(document.querySelector(".study .cues").dispatchEvent(new WheelEvent("wheel", { bubbles: true })), true)`);
      await waitIn(panel, "停下跟随", `Boolean(document.querySelector(".follow-pill[data-shown]"))`);
      // 短视频的字幕只有几段，撑高精读这一块才滚得动：吸在章节下面的几层只在这一块里吸着。
      await panel.evaluate(`(document.querySelector(".study").style.minHeight = "4000px", true)`);
      try {
        for (const width of [360, 400]) {
          await panel.setWidth(width, 800);
          await panel.evaluate("(scrollTo(0, 2500), true)");
          await waitIn(panel, `${width} 宽：滚下去了`, "scrollY > 0");
          // 换了宽度，提示和章节条的折行会变，两层的高度要等页面量好、写进变量，下面的层才跟上。章节条和工具行各跟各的变量，
          // 只等工具行接上章节条不够：吸顶那一层的变量还旧着时，这两层一起错开、彼此照样接得上。
          const at = await waitIn(panel, `${width} 宽：提示展开且三层首尾相接`, stickyStacked).catch(async (error) => {
            // 高度变量只在页面画新的一帧时更新：一并记下半秒里画了几帧、页面是不是可见。
            const frames = await panel.evaluate(`new Promise((done) => { let count = 0; const tick = () => { count += 1; requestAnimationFrame(tick); }; requestAnimationFrame(tick); setTimeout(() => done({ frames: count, visibility: document.visibilityState }), 500); })`);
            throw new Error(`${error.message}\n位置：${JSON.stringify(await panel.evaluate(stickyLayout))}\n半秒里：${JSON.stringify(frames)}`);
          });
          const label = `${width} 宽：${JSON.stringify(at)}`;
          assert.ok(at.top && at.notice && at.chapter && at.tools, label);
          assert.ok(Math.abs(at.top.top) < 1, `模式切换和提示吸在顶上：${label}`);
          assert.ok(at.notice.top >= 0 && at.notice.bottom <= at.top.bottom + 0.5, `提示在吸顶那一层里、看得见：${label}`);
          assert.ok(Math.abs(at.chapter.top - at.top.bottom) < 1, `当前章节接在吸顶那一层下面：${label}`);
          assert.ok(Math.abs(at.tools.top - at.chapter.bottom) < 1, `字幕的工具行接在当前章节下面，不压着：${label}`);
          assert.ok(at.tools.bottom - at.top.top <= at.viewport * 0.4, `吸顶的几层加起来不到视口的四成：${label}`);
          // 滚下去以后工具行里的菜单照样够得着，复制的结果落在吸顶的提示里，看得见。
          await panel.evaluate(recordClipboard);
          await tap(panel, ".study .cue-tools [aria-label='更多字幕操作']");
          assert.ok(await clickText(panel, ".menu-item", "复制全部字幕"));
          await waitIn(panel, `${width} 宽：复制的结果看得见`, `(() => { const node = [...document.querySelectorAll(".panel-top .notice-text")].find((item) => item.textContent === "已复制全部字幕"); if (!node) return false; const r = node.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`);
        }
      } finally {
        await panel.evaluate(`(document.querySelector(".study").style.minHeight = "", scrollTo(0, 0), true)`);
        await panel.setWidth(360, 800);
      }
    },
    BRIEF_SAMPLE.id,
  );
});

test("侧边栏：色带主题的章节时间，悬停和键盘聚焦时都能看清", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "章节栏出现", 'Boolean(document.querySelector(".chapter-bar-time"))');
    await panel.setAppearance({ accentTheme: "band", themeMode: "light", uiFontScale: 100 });
    // 沿用当前章节，只把建议切到一至二星。
    const { x, y } = await panel.evaluate(`(() => {
      document.querySelector(".chapter-bar").dataset.band = "skip";
      const r = document.querySelector(".chapter-bar-time").getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await panel.moveTo(x, y);
    await waitIn(panel, "悬停在章节时间上", '!!document.querySelector(".chapter-bar-time:hover")');
    await panel.evaluate('Promise.all(document.querySelector(".chapter-bar-time").getAnimations().map(a => a.finished.catch(() => {}))).then(() => true)');
    const ratio = await panel.contrastOf(".chapter-bar-time");
    assert.ok(ratio >= 4.5, `悬停时的对比度只有 ${ratio}:1`);
    await panel.moveTo(0, 0);
    await panel.press("Tab");
    await panel.evaluate('document.querySelector(".chapter-bar-time").focus()');
    assert.ok(await panel.evaluate(`(() => {
      const button = document.querySelector(".chapter-bar-time:focus-visible");
      return button && getComputedStyle(button).outlineColor === getComputedStyle(button).color;
    })()`), "焦点框要和色带上的文字一样清楚");
  }, BRIEF_SAMPLE.id);
});

// 这个测试会记住第一个样例视频的频道，做完从设置页清掉，免得影响后面打开同一个视频的测试。
test("侧边栏：主动切到精读立刻换、说一声记住了、旁边给「清除偏好」；同一频道再打开就进精读；设置页写明记住了几个，「清除频道阅读偏好」以后回到按时长进速读；点「清除偏好」只忘掉这一个、模式不变", async (ctx) => {
  try {
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
      assert.deepEqual(await panel.evaluate(modes), SKIM);
      assert.ok(await clickText(panel, ".mode", "精读"));
      await waitIn(panel, "换成精读", `document.querySelector(".mode-view")?.getAttribute("aria-label") === "精读"`);
      assert.deepEqual(await panel.evaluate(modes), STUDY);
      await waitIn(panel, "说记住了", `${textOf(".notice-text")}.includes("以后默认用「精读」打开样例作者的视频。")`);
      assert.equal(await panel.evaluate(textOf(".notice .notice-action")), "清除偏好");
      const before = await setLanguage(panel, "en");
      try {
        await waitIn(panel, "切到英文", 'document.documentElement.lang === "en"');
        assert.match(await panel.evaluate(textOf(".notice-text")), /Study.*样例作者/);
        assert.equal(await panel.evaluate(textOf(".notice .notice-action")), "Clear default");
        await setLanguage(panel, "zh-Hant");
        await waitIn(panel, "切到繁体", 'document.documentElement.lang === "zh-Hant"');
        assert.equal(await panel.evaluate(textOf(".notice-text")), PANEL_HANT.remembered("样例作者", true));
        assert.equal(await panel.evaluate(textOf(".notice .notice-action")), PANEL_HANT.forget);
      } finally {
        await restoreSettings(panel, before);
      }
    });
    await withVideo(ctx, async (panel) => {
      await waitIn(panel, "按频道进精读", `JSON.stringify(${modes}) === ${JSON.stringify(JSON.stringify(STUDY))}`);
    });
  } finally {
    // 从设置页「速读和精读」一节清掉记住的 UP 主：先写明记住了几个。
    const options = await ctx.open("pages/options.html");
    await options.waitFor("速读和精读一节写明记住了几个", `document.querySelector("#modes .field-hint")?.textContent === "已为 1 个 UP 主或频道保存阅读偏好。"`);
    await options.evaluate(`(document.querySelector("#modes .button").click(), true)`);
    await options.evaluate(`([...document.querySelectorAll("#modes .button")].find((node) => node.textContent === "清除").click(), true)`);
    await options.waitFor("清除好了", `document.querySelector("#modes .status")?.textContent.startsWith("已清除")`);
    assert.equal(await options.evaluate(`Boolean(document.querySelector("#modes .button") || document.querySelector("#modes .field-hint"))`), false, "一个都没记了：不摆清除按钮");
  }
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    assert.deepEqual(await panel.evaluate(modes), SKIM, "清掉以后回到按时长");
    // 再切一次，这次点「清除偏好」：模式留在精读，这个 UP 主不记。
    assert.ok(await clickText(panel, ".mode", "精读"));
    await waitIn(panel, "说记住了", `${textOf(".notice-text")}.includes("以后默认用「精读」")`);
    await panel.evaluate('document.querySelector(\'.mode[aria-checked="true"]\').focus(), document.querySelector(".notice .notice-action").focus(), true');
    assert.equal((await panel.focused())?.text, "清除偏好");
    await panel.pressEnter();
    await waitIn(panel, "说不记了", `${textOf(".notice-text")} === "已清除这个 UP 主的阅读偏好"`);
    assert.ok(await panel.evaluate('document.activeElement.matches(\'.mode[aria-checked="true"]\')'), "撤销后焦点回到原来的模式按钮");
    assert.deepEqual(await panel.evaluate(modes), STUDY, "眼下的模式不变");
  });
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    assert.deepEqual(await panel.evaluate(modes), SKIM, "不记以后回到按时长");
  });
});

// 要真的播满 1 分钟，这个测试要一分多钟。
test("侧边栏：长视频在速读里播满 1 分钟，侧边栏开着就不切；报不出侧边栏开关的浏览器里照样切，问答抽屉和草稿都留着；顶上一行「已切到精读」，点一下回速读、这次不再切", async (ctx) => {
  await withVideo(
    ctx,
    async (panel, _from, tabId) => {
      await waitIn(panel, "长视频进速读", `document.querySelector(".mode-view")?.getAttribute("aria-label") === "速读"`);
      await tap(panel, ".dock [aria-label='问答记录']");
      await waitIn(panel, "问答抽屉打开", `${qaSheet}?.open === true`);
      await panel.evaluate(`(() => { const input = document.querySelector(".qa-form input"); input.value = "还没发出去的草稿"; input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
      const watched = `chrome.storage.session.get(${JSON.stringify(WATCH_SESSIONS_KEY)}).then((items) => items[${JSON.stringify(WATCH_SESSIONS_KEY)}]?.[${JSON.stringify(String(tabId))}] ?? null)`;
      // 能报告侧边栏开关时，播过 1 分钟仍留在速读。再清空窗口列表，模拟收不到开关事件。
      if (await panel.evaluate("Boolean(chrome.sidePanel.onOpened && chrome.sidePanel.onClosed)")) {
        await waitIn(panel, "播满 1 分钟多", `${watched}.then((session) => (session?.playedSec ?? 0) >= 70)`, 120_000);
        assert.equal(await panel.evaluate(`document.querySelector(".mode-view")?.getAttribute("aria-label")`), "速读", "侧边栏开着不切");
        assert.deepEqual(await panel.evaluate(`${watched}.then((session) => [session?.modeSource, session?.autoSwitched])`), ["default", false]);
        await panel.evaluate(`chrome.storage.session.set({ ${JSON.stringify(OPEN_PANELS_KEY)}: [] }).then(() => true)`);
      } else {
        // 旧版会在满一分钟时直接切换，此后不再上报播放秒数。
        await waitIn(panel, "旧版浏览器播满一分钟后切换", `${watched}.then((session) => session?.autoSwitched && session.playedSec >= 60)`, 120_000);
      }
      await waitIn(panel, "下一次上报切到精读", `document.querySelector(".mode-view")?.getAttribute("aria-label") === "精读"`, 30_000);
      assert.equal(await panel.evaluate(`${qaSheet}?.open`), true, "切模式不关抽屉");
      assert.equal(await panel.evaluate(`document.querySelector(".qa-form input").value`), "还没发出去的草稿", "草稿留着");
      const stored = await panel.evaluate(`chrome.storage.session.get(${JSON.stringify(WATCH_SESSIONS_KEY)})`);
      const session = stored[WATCH_SESSIONS_KEY]?.[String(tabId)];
      assert.equal(session?.modeSource, "auto");
      assert.equal(session?.channel, channelKey({ platform: "bilibili", channelId: PLAYING_SAMPLE.channel }), "会话记着频道");

      await panel.evaluate(`(${qaSheet}).querySelector(".overlay-head [aria-label='关闭']").click(), true`);
      await waitIn(panel, "顶上一行", `${textOf(".notice-text")} === "已切到精读"`);
      assert.ok(await clickText(panel, ".notice-action", "回到速读"));
      await waitIn(panel, "回到速读", `document.querySelector(".mode-view")?.getAttribute("aria-label") === "速读"`);
      await waitIn(panel, "这一行消失", `!${textOf(".notice-text")}.includes("已切到精读")`);
      const after = await panel.evaluate(`chrome.storage.session.get(${JSON.stringify(WATCH_SESSIONS_KEY)})`);
      assert.equal(after[WATCH_SESSIONS_KEY]?.[String(tabId)]?.autoSwitched, true, "这次观看记着切过，不再切");
    },
    PLAYING_SAMPLE.id,
    playingWatchPage(PLAYING_SAMPLE.id),
  );
}, { timeoutMs: 180_000 });

/** 把设置里的语言改成这一项，回改之前存着的设置（没有时是 null）。 */
async function setLanguage(panel, language) {
  const key = JSON.stringify(SETTINGS_STORAGE_KEY);
  return panel.evaluate(
    `chrome.storage.local.get(${key}).then((items) => { const before = items[${key}] ?? null; return chrome.storage.local.set({ [${key}]: { ...(before ?? {}), language: ${JSON.stringify(language)} } }).then(() => before); })`,
  );
}

/** 把设置还原成改语言之前的样子。 */
const restoreSettings = (panel, before) =>
  panel.evaluate(
    before === null
      ? `chrome.storage.local.remove(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then(() => true)`
      : `chrome.storage.local.set(${JSON.stringify({ [SETTINGS_STORAGE_KEY]: before })}).then(() => true)`,
  );

test("侧边栏：语言选 English 以后，模式切换、底部工具条、各个状态的标题和按钮、问答抽屉、笔记层都是英文，<html lang> 是 en；切回中文恢复", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    await waitIn(panel, "设置 AI 服务的主按钮", `[...document.querySelectorAll(".button")].some((node) => node.textContent === "设置 AI 服务")`);
    await waitIn(panel, "没设置的提示", `Boolean(document.querySelector(${JSON.stringify(CONFIG_ACTION)}))`);
    assert.equal(await panel.evaluate(`document.documentElement.lang`), "zh-CN");
    const before = await setLanguage(panel, "en");
    try {
      await waitIn(panel, "界面换成英文", `document.documentElement.lang === "en"`);
      assert.equal(await panel.evaluate("document.title"), "Jianmu");
      assert.deepEqual(await panel.evaluate(modes), [
        ["Skim", "true"],
        ["Study", "false"],
      ]);
      const view = await panel.evaluate(`({
        modeView: document.querySelector(".mode-view")?.getAttribute("aria-label"),
        modeGroup: document.querySelector(".modes")?.getAttribute("aria-label"),
        settings: document.querySelector(".panel-head .icon-button")?.getAttribute("aria-label"),
        notes: document.querySelector(".mode-row .icon-button")?.getAttribute("aria-label"),
        ask: document.querySelector(".ask-entry input")?.getAttribute("aria-label"),
        askPlaceholder: document.querySelector(".ask-entry input")?.placeholder,
        history: document.querySelector(".dock .icon-button")?.getAttribute("aria-label"),
        config: document.querySelector('.notice[data-id="config"] .notice-text')?.textContent,
        configAction: document.querySelector(${JSON.stringify(CONFIG_ACTION)})?.textContent,
        official: document.querySelector(".guide .section-title")?.textContent,
        buttons: [...document.querySelectorAll(".ai-overview .button")].map((node) => node.textContent),
        count: document.querySelector(".toolbar-count")?.textContent ?? "",
      })`);
      const { count, ...rest } = view;
      assert.deepEqual(rest, {
        modeView: "Skim",
        modeGroup: "Mode",
        settings: "Open settings",
        notes: "Notes",
        ask: "Ask about this video",
        askPlaceholder: "Ask a question",
        history: "Q&A history",
        config: sharedTextOf("en").setup.notice.none,
        configAction: "Open settings",
        official: "Bilibili's official summary",
        buttons: ["Set up AI service", "Export study notes"],
      });
      assert.match(count, /^\d+ segments?$/);

      // 问答抽屉：标题、输入框、按钮、说明和空状态。
      const sheet = `[...document.querySelectorAll(".sheet")].find((node) => node.querySelector(".overlay-title")?.textContent === "Q&A")`;
      await tap(panel, ".dock [aria-label='Q&A history']");
      await waitIn(panel, "问答抽屉打开", `${sheet}?.open === true`);
      assert.equal(await panel.evaluate(`${appText}.includes("No Q&A yet")`), false);
      const qa = await panel.evaluate(`({
        placeholder: document.querySelector(".qa-form input")?.placeholder,
        button: document.querySelector(".qa-form .button")?.textContent,
        hint: document.querySelector(".qa-hint") !== null,
        close: (${sheet}).querySelector(".overlay-head .icon-button")?.getAttribute("aria-label"),
      })`);
      assert.deepEqual(qa, {
        placeholder: "Ask a question",
        button: "Open settings",
        hint: false,
        close: "Close",
      });
      await panel.evaluate(`(${sheet}).querySelector(".overlay-head [aria-label='Close']").click(), true`);
      await waitIn(panel, "抽屉关上", `${sheet}?.open === false`);

      // 笔记层：空状态保留范围切换，先不显示搜索和导出。
      await tap(panel, ".mode-row [aria-label='Notes']");
      await waitIn(panel, "笔记层打开", `document.querySelector(".layer")?.open === true`);
      // 同一侧边栏沿用上一次的范围。本视频和全部的空标题不同。
      await tap(panel, ".notes .segment:last-child");
      await waitIn(panel, "全部笔记的空状态", `${appText}.includes("No notes yet")`);
      await tap(panel, ".notes .segment:first-child");
      await waitIn(panel, "笔记的空状态", `${appText}.includes("No notes for this video yet")`);
      const notes = await panel.evaluate(`({
        title: document.querySelector(".layer .overlay-title")?.textContent,
        scopes: [...document.querySelectorAll(".layer .segment")].map((node) => node.textContent),
        toolsHidden: !document.querySelector(".layer .toolbar-actions, .layer .search-input, .notes .hint"),
        back: document.querySelector(".layer .overlay-head .icon-button")?.getAttribute("aria-label"),
      })`);
      assert.deepEqual(notes, { title: "Notes", scopes: ["This video", "All"], toolsHidden: true, back: "Back" });
      await tap(panel, ".layer [aria-label='Back']");
      await waitIn(panel, "笔记层关上", `document.querySelector(".layer")?.open === false`);

      // 被省略的文字也在 textContent 里，另查窄栏大字时实际显示的高度。
      await panel.setWidth(320, 410);
      await panel.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 125 });
      await waitIn(panel, "英文设置提示能完整读完", `(() => {
        const text = document.querySelector('.notice[data-id="config"] .notice-text');
        return text?.clientHeight > 0 && text.scrollHeight <= text.clientHeight + 1;
      })()`);

      // 切回中文：同几处又是中文。
      await setLanguage(panel, "zh");
      await waitIn(panel, "界面换回中文", `document.documentElement.lang === "zh-CN"`);
      assert.deepEqual(await panel.evaluate(modes), SKIM);
      assert.equal(await panel.evaluate(`document.querySelector(".ask-entry input")?.getAttribute("aria-label")`), "针对这个视频提问");
      assert.equal(await panel.evaluate("document.title"), "简幕");
      assert.ok(await panel.evaluate(`[...document.querySelectorAll(".button")].some((node) => node.textContent === "设置 AI 服务")`));
    } finally {
      await restoreSettings(panel, before);
    }
  });
});

test("侧边栏：语言选繁体以后，模式切换、底部工具条、各个状态的标题和按钮、问答抽屉、笔记层都是繁体，<html lang> 是 zh-Hant、字体是繁体那组；切回简体恢复", async (ctx) => {
  await withVideo(ctx, async (panel) => {
    await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
    await waitIn(panel, "设置 AI 服务的主按钮", `[...document.querySelectorAll(".button")].some((node) => node.textContent === "设置 AI 服务")`);
    await waitIn(panel, "没设置的提示", `Boolean(document.querySelector(${JSON.stringify(CONFIG_ACTION)}))`);
    const before = await setLanguage(panel, "zh-Hant");
    try {
      await waitIn(panel, "界面换成繁体", `document.documentElement.lang === "zh-Hant"`);
      assert.equal(await panel.evaluate("document.title"), "簡幕");
      assert.match(await panel.evaluate(`getComputedStyle(document.documentElement).getPropertyValue("--font-sans")`), /PingFang TC/);
      assert.deepEqual(await panel.evaluate(modes), [
        ["速讀", "true"],
        ["精讀", "false"],
      ]);
      const view = await panel.evaluate(`({
        modeView: document.querySelector(".mode-view")?.getAttribute("aria-label"),
        modeGroup: document.querySelector(".modes")?.getAttribute("aria-label"),
        settings: document.querySelector(".panel-head .icon-button")?.getAttribute("aria-label"),
        notes: document.querySelector(".mode-row .icon-button")?.getAttribute("aria-label"),
        ask: document.querySelector(".ask-entry input")?.getAttribute("aria-label"),
        askPlaceholder: document.querySelector(".ask-entry input")?.placeholder,
        history: document.querySelector(".dock .icon-button")?.getAttribute("aria-label"),
        config: document.querySelector('.notice[data-id="config"] .notice-text')?.textContent,
        configAction: document.querySelector(${JSON.stringify(CONFIG_ACTION)})?.textContent,
        official: document.querySelector(".guide .section-title")?.textContent,
        buttons: [...document.querySelectorAll(".ai-overview .button")].map((node) => node.textContent).join("|"),
        count: document.querySelector(".toolbar-count")?.textContent ?? "",
      })`);
      for (const [name, text] of Object.entries(view)) {
        assert.ok(text, `${name} 是空的`);
        assert.deepEqual(simplifiedIn(text), [], `${name}：${text}`);
      }
      assert.equal(view.modeView, "速讀");
      assert.equal(view.config, SHARED_HANT.setup.notice.none);
      assert.equal(view.ask, CARD_PANEL_HANT.ask.label);
      assert.equal(view.history, PANEL_HANT.dock.history);
      assert.equal(view.notes, PANEL_HANT.head.notes);
      assert.ok(view.buttons.split("|").includes(SHARED_HANT.setup.action.none), view.buttons);
      assert.equal(view.official, PANEL_HANT.guides.official);

      // 问答抽屉：标题、输入框、按钮、说明和空状态。
      const sheet = `[...document.querySelectorAll(".sheet")].find((node) => node.querySelector(".overlay-title")?.textContent === ${JSON.stringify(PANEL_HANT.qa.title)})`;
      await tap(panel, `.dock [aria-label='${PANEL_HANT.dock.history}']`);
      await waitIn(panel, "问答抽屉打开", `${sheet}?.open === true`);
      assert.equal(await panel.evaluate(`${sheet}.querySelector(".qa .state-block") === null`), true);
      const qa = await panel.evaluate(`({
        placeholder: document.querySelector(".qa-form input")?.placeholder,
        button: document.querySelector(".qa-form .button")?.textContent,
        hint: document.querySelector(".qa-hint") !== null,
        close: (${sheet}).querySelector(".overlay-head .icon-button")?.getAttribute("aria-label"),
        all: (${sheet}).innerText,
      })`);
      assert.equal(qa.placeholder, CARD_PANEL_HANT.ask.placeholder);
      assert.equal(qa.button, CARD_PANEL_HANT.openSettings);
      assert.equal(qa.hint, false);
      for (const [name, text] of Object.entries(qa)) assert.deepEqual(simplifiedIn(text), [], `问答抽屉 ${name}：${text}`);
      await panel.evaluate(`(${sheet}).querySelector(".overlay-head .icon-button").click(), true`);
      await waitIn(panel, "抽屉关上", `${sheet}?.open === false`);

      // 笔记层：空状态保留范围切换，先不显示搜索和导出。
      await tap(panel, `.mode-row [aria-label='${PANEL_HANT.head.notes}']`);
      await waitIn(panel, "笔记层打开", `document.querySelector(".layer")?.open === true`);
      // 同一侧边栏沿用上一次的范围。本视频和全部的空标题不同。
      await tap(panel, ".notes .segment:last-child");
      await waitIn(panel, "全部笔记的空状态", `${appText}.includes(${JSON.stringify(PANEL_HANT.notes.emptyTitle)})`);
      await tap(panel, ".notes .segment:first-child");
      await waitIn(panel, "笔记的空状态", `${appText}.includes(${JSON.stringify(PANEL_HANT.notes.emptyVideo)})`);
      const notes = await panel.evaluate(`({
        title: document.querySelector(".layer .overlay-title")?.textContent,
        scopes: [...document.querySelectorAll(".layer .segment")].map((node) => node.textContent).join("|"),
        toolsHidden: !document.querySelector(".layer .toolbar-actions, .layer .search-input, .notes .hint"),
        back: document.querySelector(".layer .overlay-head .icon-button")?.getAttribute("aria-label"),
        all: document.querySelector(".layer").innerText,
      })`);
      assert.equal(notes.toolsHidden, true);
      for (const [name, text] of Object.entries(notes)) {
        assert.ok(text, `笔记层 ${name} 是空的`);
        assert.deepEqual(simplifiedIn(text), [], `笔记层 ${name}：${text}`);
      }
      await panel.evaluate(`document.querySelector(".layer .overlay-head .icon-button").click(), true`);
      await waitIn(panel, "笔记层关上", `document.querySelector(".layer")?.open === false`);

      // 切回简体：同几处又是简体。
      await setLanguage(panel, "zh");
      await waitIn(panel, "界面换回简体", `document.documentElement.lang === "zh-CN"`);
      assert.deepEqual(await panel.evaluate(modes), SKIM);
      assert.equal(await panel.evaluate(`document.querySelector(".ask-entry input")?.getAttribute("aria-label")`), "针对这个视频提问");
      assert.equal(await panel.evaluate("document.title"), "简幕");
      assert.match(await panel.evaluate(`getComputedStyle(document.documentElement).getPropertyValue("--font-sans")`), /PingFang SC/);
    } finally {
      await restoreSettings(panel, before);
    }
  });
});

test("侧边栏：English 下精读的底部工具条、字幕视图和解释画面是英文；没设置 AI 服务时不摆整理字幕", async (ctx) => {
  await withVideo(
    ctx,
    async (panel) => {
      await waitIn(panel, "字幕读到", `document.querySelectorAll(".cue").length > 0`);
      await waitIn(panel, "进了精读", `JSON.stringify(${modes}) === ${JSON.stringify(JSON.stringify(STUDY))}`);
      const before = await setLanguage(panel, "en");
      try {
        await waitIn(panel, "界面换成英文", `document.documentElement.lang === "en"`);
        await waitIn(panel, "没设置时不摆整理字幕", `!document.querySelector(".study .tidy-row")`);
        const view = await panel.evaluate(`({
          modeView: document.querySelector(".mode-view")?.getAttribute("aria-label"),
          dock: [document.querySelector(".dock .ask-entry input")?.getAttribute("aria-label"), ...[...document.querySelectorAll(".dock button")].map((node) => node.textContent || node.getAttribute("aria-label"))],
          tidy: Boolean(document.querySelector(".study .tidy-row")),
          view: document.querySelector(".study .toolbar .menu-anchor .button")?.textContent,
        })`);
        assert.deepEqual(view, {
          modeView: "Study",
          dock: ["Ask about this video", "Q&A history", "Save note", "Explain this frame"],
          tidy: false,
          view: "Original",
        });
      } finally {
        await restoreSettings(panel, before);
      }
      await waitIn(panel, "界面换回中文", `document.documentElement.lang === "zh-CN"`);
      assert.ok(await panel.evaluate(`[...document.querySelectorAll(".dock .button")].some((node) => node.textContent === "存笔记")`));
    },
    BRIEF_SAMPLE.id,
  );
});

test("侧边栏：保存后继续输入、跨窗口插入挤出第 50 行，未保存的草稿仍留在原记录上",async ctx=>{
  const from=await ctx.open("pages/options.html");
  const notes=Array.from({length:60},(_,i)=>({id:"note_draft_"+i,kind:"note",origin:"user",video:VIDEO,atSec:i+10,createdAt:1,updatedAt:1,snapshot:{title:"测试",author:"样例"},text:"正文"+i}));
  await editDatabase(from,{notes});
  try{
    await withVideo(ctx,async panel=>{
      await waitIn(panel,"笔记入口",`!!document.querySelector(".mode-row [aria-label='笔记']")`);
      await tap(panel,".mode-row [aria-label='笔记']");
      await waitIn(panel,"选择当前视频",`!!document.querySelector(".notes .segment")`);
      await tap(panel,".notes .segment");
      await waitIn(panel,"前五十条",`!!document.querySelector('[data-id="note_draft_49"]')`);
      const edit=async i=>{
        const row='[data-id="note_draft_'+i+'"]';
        await panel.evaluate(`document.querySelector('${row} button[aria-label^="笔记操作 · "]').click()`);
        await panel.evaluate(`[...document.querySelectorAll('${row} [role=menuitem]')].find(b=>b.textContent.trim()==="编辑").click()`);
        await waitIn(panel,"编辑框",`!!document.querySelector('${row} textarea')`);
      };
      await edit(0);
      await panel.evaluate(`(async()=>{
        const input=document.querySelector(".note-edit textarea");
        function type(s){input.value=s;input.dispatchEvent(new Event("input",{bubbles:true}));}
        type("已提交");await Promise.resolve();
        document.querySelector(".note-edit button").click();
        type("随后输入的草稿");
      })()`);
      await waitIn(panel,"第一版已保存",`chrome.runtime.sendMessage({type:"notes.list",req:{id:"note_draft_0"}}).then(r=>r.value.notes[0]?.text==="已提交")`);
      await waitIn(panel,"保存结束",`!document.querySelector(".note-edit button")?.disabled`);
      assert.equal(await panel.evaluate('document.querySelector(".note-edit textarea")?.value'),"随后输入的草稿");
      await edit(49);
      await panel.evaluate(`(()=>{const input=document.querySelector('[data-id="note_draft_49"] textarea');input.value="第 50 条的草稿";input.dispatchEvent(new Event("input",{bubbles:true}));input.focus()})()`);
      const restore=async rows=>from.call(`records=>new Promise(resolve=>{
        const p=chrome.runtime.connect({name:"backup.import"});
        p.onMessage.addListener(e=>{p.disconnect();resolve(e)});
        p.postMessage({type:"part",seq:0,kind:"notes",records});
      })`,rows);
      const earlier=Array.from({length:55},(_,i)=>({...notes[0],id:"note_early_"+i,atSec:1,text:"较早的笔记"}));
      notes.push(...earlier);
      assert.equal((await restore(earlier)).added.length,55);
      await waitIn(panel,"前面已插入",`document.querySelector('[data-id="note_early_0"] .note-text')?.textContent==="较早的笔记"`);
      assert.equal(await panel.evaluate(`document.querySelector('[data-id="note_draft_49"] textarea')?.value`),"第 50 条的草稿");
      assert.equal(await panel.evaluate(`document.activeElement===document.querySelector('[data-id="note_draft_49"] textarea')`),true);
      // 换时间点必须被拒绝。切换到按更新时间排序的「全部」后再重排同一行。
      const now=Date.now()+1000;
      assert.equal((await restore([{...notes[49],atSec:0,updatedAt:now}])).skipped,1);
      assert.equal((await restore([{...notes[49],updatedAt:now},{...notes[1],updatedAt:now+1}])).updated.length,2);
      await tap(panel,".notes .segment:last-child");
      await waitIn(panel,"全部笔记按更新时间排列",`document.querySelector(".notes .note")?.dataset.id==="note_draft_1"&&!!document.querySelector('[data-id="note_draft_49"] textarea')`);
      await panel.evaluate(`(()=>{const t=document.querySelector('[data-id="note_draft_49"] textarea');t.focus();t.setSelectionRange(1,4)})()`);
      assert.equal((await restore([{...notes[49],updatedAt:now+2}])).updated.length,1);
      await waitIn(panel,"正在编辑的笔记移到了第一行",`document.querySelector(".notes .note")?.dataset.id==="note_draft_49"`);
      assert.deepEqual(await panel.evaluate(`[document.activeElement===document.querySelector('[data-id="note_draft_49"] textarea'),document.activeElement.selectionStart,document.activeElement.selectionEnd]`),[true,1,4]);
      assert.ok((await from.evaluate(`chrome.runtime.sendMessage({type:"notes.delete",req:{id:"note_draft_49"}})`)).ok);
      await waitIn(panel,"已删除笔记的草稿已移除",`!document.querySelector('[data-id="note_draft_49"] textarea')`);
      assert.equal((await restore([{...notes[49],updatedAt:now+3,text:"从备份恢复"}])).added.length,1);
      await waitIn(panel,"恢复同 ID 不重用旧草稿",`document.querySelector('[data-id="note_draft_49"] .note-text')?.textContent==="从备份恢复"`);
    });
  }finally{await editDatabase(from,{}, {notes:notes.map(n=>n.id)});}
});
