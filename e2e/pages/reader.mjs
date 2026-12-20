// 不打开侧边栏，在一张嵌入式卡片上阅读、摘录、提问并导出。所有内容由本机的站点、字幕和模型替身提供。
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ANTHROPIC, READER_SAMPLE } from "../fixtures.mjs";
import { playingWatchPage, PROBE } from "../mock-server.mjs";
import { storedSettings } from "../settings.mjs";
import { scenario, until } from "./harness.mjs";

const test = scenario(import.meta.url);

// 不依赖先前用例是否还打开着本窗口的真实侧边栏。只在这个隔离的测试窗口重置。
async function prepareReader(open) {
  const options = await open("pages/options.html");
  await options.evaluate(`(async () => {
    if (chrome.sidePanel?.close) {
      const { id: windowId } = await chrome.windows.getCurrent();
      await chrome.sidePanel.close({ windowId });
    }
    return chrome.runtime.sendMessage({type:"data.clear",req:{scope:"all"}});
  })()`);
  const launcher = await open("pages/gallery.html");
  await launcher.call(`async settings => {
    await chrome.storage.local.set(settings.local);
    await chrome.storage.session.set(settings.session);
  }`, await storedSettings(ANTHROPIC));
}

test("卡片：不打开侧边栏就能读取、搜索、复制、保存、提问、生成和导出，切换页签与折叠不丢草稿", async ({ open, openPage, inPageCard, extensionDir, requests }) => {
  await prepareReader(open);
  await openPage(PROBE.login);
  const host = await openPage(playingWatchPage(READER_SAMPLE.id), { width: 1440 });
  await host.setWidth(1440, 960);
  const card = await inPageCard(host);
  await card.setReducedMotion(true);
  const selected = (id) => card.waitFor(id, `document.getElementById("tab-${id}")?.getAttribute("aria-selected") === "true"`);
  const tab = async (id) => { await card.click("#tab-" + id); await selected(id); };
  await card.waitFor("可生成", '!!document.querySelector("#card-generate")');
  assert.equal(await card.evaluate('document.getElementById("card-panel") === null'), true);
  const count = () => requests.filter((request) => ["qa", "analysis", "verdict"].includes(request.kind)).length;
  const initial = count();
  await tab("transcript");
  await card.waitFor("先查本机", '!!document.querySelector("#read-subtitles")');
  await card.click("#read-subtitles");
  await card.waitFor("字幕已加载", '!!document.querySelector(".reader-line")');
  const line = await card.evaluate('document.querySelector(".reader-line").innerText');
  assert.ok(line.includes("样例台词"));
  await card.click(".reader-search input");
  await host.insertText("台词");
  await card.waitFor("搜索高亮", '!!document.querySelector(".reader-line mark")');
  assert.match(await card.evaluate('document.querySelector("#pane-transcript .reader-origin")?.textContent ?? ""'), /B 站播放器字幕/);
  await card.click("#pane-transcript .reader-creator-open");
  await card.waitFor("查看平台已经给出的分段", 'document.querySelector("#pane-transcript .reader-creator-list")?.innerText.includes("样例分段二")');
  await card.click("#pane-transcript .reader-creator-head button");
  await card.waitFor("返回字幕保留搜索和焦点", 'document.querySelector("#pane-transcript .reader-search input")?.value === "台词" && document.activeElement === document.querySelector("#pane-transcript .reader-creator-open")');
  await card.click(".reader-dot");
  await card.click('.reader-line-actions button:last-child');
  await selected("notes");
  await card.waitFor("摘录进入草稿", `document.querySelector(".card-notes-input")?.value === ${JSON.stringify(line)}`);
  assert.equal(await card.evaluate('document.querySelectorAll(".card-notes-item").length'), 0);
  await card.click("#card-toggle");
  await card.waitFor("折叠后卸下正文", '!document.getElementById("pane-notes")');
  await card.click("#card-toggle");
  await card.waitFor("同一视频保留草稿", `document.querySelector(".card-notes-input")?.value === ${JSON.stringify(line)}`);
  await card.click('.card-notes-actions button[data-variant="primary"]');
  await card.waitFor("笔记已保存", '!!document.querySelector(".card-notes-item")');
  await tab("transcript");
  await card.click(".reader-dot");
  await card.click(".reader-line-actions button:nth-child(2)");
  await selected("questions");
  await card.waitFor("先填问题", `document.getElementById("card-ask-input")?.value.includes(${JSON.stringify(line)})`);
  assert.equal(count(), initial, "搜索、记笔记和准备问题都不消耗模型额度");
  await tab("overview");
  await tab("questions");
  await card.click(".card-ask-send");
  await card.waitFor("回答和引用", '!!document.querySelector("#card-answer .stamp")');
  assert.equal(count(), initial + 1);
  await tab("overview");
  await card.click("#card-generate");
  await card.waitFor("生成完毕", '!!document.querySelector("#card-overview .card-summary") && !document.querySelector("#card-progress")');
  await card.click("#card-more-actions");
  await card.waitFor("侧边栏入口仅在更多菜单中", '!!document.querySelector("#card-tools #card-panel")');
  await card.click("#card-study-export");
  const files = join(dirname(extensionDir), "downloads");
  await until("学习稿包含本视频的概览和笔记", () => readdirSync(files).filter((name) => name.endsWith(".md")).some((name) => {
    const text = readFileSync(join(files, name), "utf8");
    return text.includes("模拟服务写的核心结论") && text.includes(line);
  }));
  await card.click("#card-more-actions");
  await tab("transcript");
  await card.click(".reader-file-tools summary");
  // 用浏览器本身的权限结果和写入替身检查，不读写系统剪贴板。
  assert.deepEqual(await card.evaluate('[document.featurePolicy.allowsFeature("clipboard-write"), document.featurePolicy.allowsFeature("clipboard-read")]'), [true, false]);
  await card.evaluate('Object.defineProperty(navigator.clipboard, "writeText", { value: async text => { window.copied = text; }, configurable: true })');
  await card.click(".reader-file-actions button:first-child");
  await card.waitFor("带时间复制", `window.copied?.includes(${JSON.stringify(line)}) && window.copied.includes("0:00")`);
  await card.evaluate('Object.defineProperty(navigator.clipboard, "writeText", { value: async () => { throw new Error("denied"); }, configurable: true })');
  await card.click(".reader-file-tools summary");
  await card.click(".reader-file-actions button:first-child");
  await card.waitFor("写入失败时选中全文，用户可直接手动复制", `(() => {
    const fallback = document.querySelector(".reader-manual textarea");
    return fallback && document.activeElement === fallback && fallback.selectionStart === 0 && fallback.selectionEnd === fallback.value.length && fallback.value === window.copied;
  })()`);
  await card.click(".reader-manual button");
  const srt = join(dirname(extensionDir), "self-made.srt");
  writeFileSync(srt, "1\n00:00:01,000 --> 00:00:05,000\n新导入的一句话\n");
  await card.click(".reader-file-tools summary");
  await card.chooseFile('.reader-file-actions input[type="file"]', srt);
  await card.waitFor("手动导入覆盖显示", 'document.querySelector(".reader-line")?.innerText.includes("新导入的一句话")');
  await card.waitFor("明确标为用户导入的文件", 'document.querySelector("#pane-transcript .reader-origin")?.textContent.includes("导入的文件")');
  await card.click(".reader-file-tools summary");
  await card.click(".reader-file-actions button:last-child");
  await card.waitFor("清除单份字幕需要再次确认", '!!document.querySelector(".reader-confirm")');
  await card.click(".reader-confirm button:last-child");
  await card.waitFor("回到未读取状态", '!!document.querySelector("#read-subtitles")');
  assert.equal(await card.evaluate('document.querySelector(".card-head-row #card-panel") === null'), true);
}, { timeoutMs: 60_000 });

test("卡片：看已有译文、切换双语、取消确认都不花额度。主动翻译才发送，复制与下载跟随显示方式", async ({ open, openPage, inPageCard, extensionDir, requests }) => {
  await prepareReader(open);
  await openPage(PROBE.login);
  const host = await openPage(playingWatchPage(READER_SAMPLE.id), { width: 1440 });
  await host.setWidth(1440, 960);
  const card = await inPageCard(host);
  await card.setReducedMotion(true);
  await card.waitFor("播放页卡片", '!!document.getElementById("card-generate")');
  await card.click("#tab-transcript");
  await card.click("#read-subtitles");
  await card.waitFor("显示原文", '!!document.querySelector(".reader-line")');
  const original = await card.evaluate('document.querySelector(".reader-line").innerText');
  const translated = "A line from the sample video.";
  const billable = () => requests.filter((r) => r.kind && r.kind !== "models").length;
  const before = billable();
  const display = (value) => card.call(`value => {
    const control = document.querySelector(".reader-mode");
    control.value = value;
    control.dispatchEvent(new Event("change", { bubbles: true }));
  }`, value);
  const start = ".reader-language-confirm .button";
  const confirm = async () => {
    await card.waitFor("额外确认", 'document.getElementById("reader-cost")?.textContent.includes("API")');
    await card.evaluate('new Promise(resolve => setTimeout(() => resolve(true), 430))');
    await card.click(start);
  };
  const sizeOfControls = () => card.evaluate('[...document.querySelectorAll(".reader-filter > *")].map(n => [n.clientWidth, n.clientHeight])');
  const firstLayout = await sizeOfControls();
  await display("bilingual");
  await card.click(".reader-begin");
  assert.deepEqual(await sizeOfControls(), firstLayout);
  assert.equal(await card.evaluate('document.activeElement.id'), "reader-cost");
  await card.evaluate(`document.querySelector("${start}").click()`);
  assert.equal(await card.evaluate('!!document.getElementById("reader-cost")'), true);
  await card.click(".reader-language-confirm .reader-button");
  await card.click(".reader-begin");
  await card.click("#tab-notes");
  await card.click("#tab-transcript");
  await card.waitFor("换页签撤回确认", '!document.getElementById("reader-cost") && !!document.querySelector(".reader-begin")');
  assert.equal(billable(), before);
  await card.click(".reader-begin");
  await confirm();
  await card.waitFor("出现双语字幕", `document.querySelector(".reader-line-extra")?.innerText === ${JSON.stringify(translated)}`);
  assert.equal(billable(), before + 1);
  const select = async (from, startOffset, to, endOffset) => {
    await card.call(`(from, startOffset, to, endOffset) => {
      const lines = document.querySelectorAll(".reader-line [data-caption-text]");
      const selection = getSelection();
      selection.removeAllRanges();
      const range = document.createRange();
      range.setStart(lines[from].firstChild, startOffset);
      range.setEnd(lines[to].firstChild, endOffset);
      selection.addRange(range);
    }`, from, startOffset, to, endOffset);
    await card.waitFor("选区操作在字幕下方", '!!document.querySelector(".reader-selection")');
  };
  // 整行边界可以落在行元素本身；右键不能把下一次划选卡在拖动状态。
  await card.evaluate(`(() => {
    const area = document.querySelector(".reader-lines li");
    area.dispatchEvent(new PointerEvent("pointerdown", { button: 2, bubbles: true }));
    getSelection().selectAllChildren(area);
  })()`);
  await card.waitFor("整行选区仍有工具条", '!!document.querySelector(".reader-selection")');
  await card.evaluate('getSelection().removeAllRanges()');
  await card.waitFor("取消整行选区", '!document.querySelector(".reader-selection")');
  await select(1, 2, 1, 6);
  assert.equal(await card.evaluate('getSelection().toString()'), "line");
  await card.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))');
  await card.waitFor("Esc 收起操作", '!document.querySelector(".reader-selection")');
  assert.equal(await card.evaluate('getSelection().toString()'), "line", "关闭操作不破坏原生选区");
  await card.evaluate('document.getElementById("body-transcript").focus({preventScroll:true})');
  await select(1, 2, 1, 6);
  await host.press("Tab");
  await card.waitFor("一次 Tab 直接到选区操作", 'document.activeElement === document.querySelector(".reader-selection button")');
  await host.pressEnter();
  await card.waitFor("解释只预填选中的几个词", 'document.getElementById("card-ask-input")?.value.includes("line") && !document.getElementById("card-ask-input")?.value.includes("sample")');
  await card.evaluate(`(() => {
    const input = document.getElementById("card-ask-input");
    input.value = "deadline";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await card.click("#tab-transcript");
  await select(1, 2, 1, 6);
  await card.click(".reader-selection button:first-of-type");
  await card.waitFor("line 不是 deadline 里已经准备好的引用", '!!document.querySelector(".reader-suggest") && document.getElementById("card-ask-input").value === "deadline"');
  await card.click(".reader-suggest button:first-of-type");
  assert.ok(await card.evaluate('document.querySelector(".reader-suggest p").textContent === "deadline"'));
  await card.evaluate(`(() => {
    const input = document.getElementById("card-ask-input");
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await card.click("#tab-transcript");
  await select(1, 2, 1, 6);
  await card.click(".reader-selection button:first-of-type");
  await card.waitFor("新的提问不保留旧的候选草稿", '!document.querySelector(".reader-suggest") && document.getElementById("card-ask-input").value.includes("line")');
  await card.click("#tab-transcript");
  await select(0, 1, 1, 6);
  await card.click(".reader-selection button:nth-of-type(2)");
  await card.waitFor("跨原文和译文的选区按行放进草稿，排除时间和按钮", `document.querySelector(".card-notes-input")?.value === ${JSON.stringify(original.slice(1) + "\nA line")}`);
  assert.equal(await card.evaluate('document.querySelectorAll(".card-notes-item").length'), 0);
  assert.equal(billable(), before + 1);
  await card.click("#tab-transcript");
  assert.equal(await card.evaluate('!!document.querySelector(".reader-selection")'), false);
  await card.click(".reader-search input");
  await host.insertText("sample");
  await card.waitFor("可以检索译文", 'document.querySelector(".reader-line-extra mark")?.innerText === "sample"');
  await card.evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))');
  await card.waitFor("清空搜索", 'document.querySelector(".reader-search input")?.value === ""');
  await card.evaluate('Object.defineProperty(navigator.clipboard, "writeText", { value: async text => { window.copied = text; }, configurable: true })');
  await card.click(".reader-file-tools summary");
  await card.click(".reader-file-actions button:first-child");
  await card.waitFor("复制的双语文字含时间和两行文本", `window.copied === ${JSON.stringify("[0:00] " + original + "\n" + translated)}`);
  await card.click(".reader-file-tools summary");
  await card.click(".reader-file-actions button:nth-child(2)");
  const dir = join(dirname(extensionDir), "downloads");
  await until("导出当前的双语 SRT", () => readdirSync(dir).some((file) => file.endsWith(".srt") &&
    readFileSync(join(dir, file), "utf8").replaceAll("\r", "").includes(original + "\n" + translated)));
  await display("original");
  await card.waitFor("切回原文", `document.querySelector(".reader-line")?.innerText === ${JSON.stringify(original)}`);
  await display("translated");
  await card.waitFor("本机加载译文", `document.querySelector(".reader-line")?.innerText === ${JSON.stringify(translated)}`);
  assert.equal(billable(), before + 1);
  await display("tidy");
  await card.click(".reader-begin");
  assert.deepEqual(await sizeOfControls(), firstLayout, "整理版标签不折行，搜索框不跳动");
  await card.waitFor("整理另行确认", 'document.getElementById("reader-cost")?.textContent.includes("补标点")');
  await card.click(".reader-language-confirm .reader-button");
  await display("bilingual");
  await card.waitFor("翻译仍使用原文", `document.querySelector(".reader-line")?.innerText === ${JSON.stringify(original + "\n" + translated)}`);
  assert.equal(billable(), before + 1);
}, { timeoutMs: 60_000 });
