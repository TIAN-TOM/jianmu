// 端到端冒烟：把 zip 解压出来的扩展装进 Chrome for Testing，站点请求都到本机模拟服务器，其余域名解析失败。
// 核对后台和侧边栏都没有报错，主机权限和登录状态都生效，后台取字幕在确认前、没登录、付费时都按规矩停下，也没有意外请求。
// 播放页之后在真实的侧边栏里走一遍主流程：跟着视频页读字幕、点一句跳过去、生成概览、把金句存为笔记、提问并点引用跳转；
// 侧边栏开着时卡片让位收起，关上再回来（浏览器报不出侧边栏开关的老版本里，卡片照旧只跟模式走）；
// 让位收起的那一行写着星级和短词；
// 再从设置页打开粗筛页，读稍后再看、两步批次、分组和导出；然后在侧边栏里本窗口全部生成，跳过已有的、生成中停止、重开接上；
// 最后打开就出结论：开着时后台打开的长视频也排队生成、前台的先，卡片上出结论，关着时不发请求。
// 第一个加载：装的是发行包，之后导入的产品模块按发行构建的开关取值算。
import "../scripts/lib/release-globals.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { videoKey } from "../src/core/video-ref.ts";
import { stillFalse } from "../tests/helpers/wait-until.ts";
import { launchChrome, prepareExtension } from "./browser.mjs";
import { ANTHROPIC, VIDEOS } from "./fixtures.mjs";
import { autoFlow } from "./auto-steps.mjs";
import { apiHost, contentRead, fileHost, infoRead, PROBE, startMockServer, watchPage } from "./mock-server.mjs";
import { storedSettings } from "./settings.mjs";
import { triageFlow } from "./triage-steps.mjs";
import { windowFlow } from "./window-steps.mjs";
import { createWatchSteps } from "./watch-steps.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TIMEOUT_MS = 20_000;
const [FIRST_ID = "", SECOND_ID = ""] = Object.keys(VIDEOS);
const FIRST = videoKey({ platform: "bilibili", videoId: FIRST_ID });
const SECOND = videoKey({ platform: "bilibili", videoId: SECOND_ID });

// 调试器接上 service worker 时脚本可能还没跑，求值报错也接着等，超时才算失败。
async function until(label, read) {
  const deadline = Date.now() + TIMEOUT_MS;
  let lastError = null;
  for (;;) {
    try {
      const value = await read();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > deadline) throw new Error(`等不到：${label}${lastError ? `（${lastError.message}）` : ""}`);
    await new Promise((done) => setTimeout(done, 50));
  }
}

const executable = process.env.CHROME_PATH;
if (!executable) throw new Error("用 CHROME_PATH 指定 Chrome for Testing 的可执行文件");

const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const expectedId = readFileSync(join(ROOT, "tests/fixtures/extension-id.txt"), "utf8").trim();
const work = mkdtempSync(join(tmpdir(), "jianmu-e2e-"));
const extensionDir = join(work, "extension");
// 模型服务的主机权限要用户在设置页点了才申请，无头 Chrome 里点不了，只给这份副本的清单加上。
prepareExtension({ zip: join(ROOT, "dist", `jianmu-${version}.zip`), dir: extensionDir, origins: [ANTHROPIC.origin] });

const mock = await startMockServer({ dir: work });
const browser = launchChrome({ executable, profileDir: join(work, "profile"), hostRules: mock.hostRules, extensionDir });
const { cdp } = browser;
const sessions = new Map();
const errors = [];

cdp.on(({ method, params, sessionId }) => {
  if (method === "Target.attachedToTarget") {
    sessions.set(params.sessionId, params.targetInfo);
    for (const domain of ["Runtime.enable", "Log.enable"]) cdp.send(domain, {}, params.sessionId).catch(() => {});
    cdp.send("Runtime.runIfWaitingForDebugger", {}, params.sessionId).catch(() => {});
    return;
  }
  if (method === "Target.detachedFromTarget") {
    sessions.delete(params.sessionId);
    return;
  }
  // 刚建的目标先停在空白页上，导航以后才是真正的地址。
  if (method === "Target.targetInfoChanged") {
    for (const [id, info] of sessions) if (info.targetId === params.targetInfo.targetId) sessions.set(id, params.targetInfo);
    return;
  }
  const origin = sessions.get(sessionId)?.url ?? "";
  if (!origin.startsWith("chrome-extension://")) return;
  if (method === "Runtime.exceptionThrown") errors.push(`${origin}：${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
  if (method === "Runtime.consoleAPICalled" && params.type === "error") errors.push(`${origin}：${params.args.map((arg) => arg.value ?? arg.description).join(" ")}`);
  if (method === "Log.entryAdded" && params.entry.level === "error") errors.push(`${origin}：${params.entry.text}`);
});

function findSession(type, url) {
  for (const [sessionId, info] of sessions) {
    if (info.type === type && info.url === url) return sessionId;
  }
  return null;
}

async function evaluate(sessionId, expression, userGesture = false) {
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture }, sessionId);
  if (exceptionDetails) throw new Error(`页面脚本出错：${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
  return result.value;
}

/** 侧边栏页面里点一个元素：按选择器找，可以再按文字筛。 */
const clickIn = (session, selector, text = "") =>
  evaluate(
    session,
    `(() => { const node = [...document.querySelectorAll(${JSON.stringify(selector)})].find((item) => item.textContent.includes(${JSON.stringify(text)}) && !item.disabled); if (!node) return false; node.click(); return true; })()`,
  );

const textOf = (session, selector) => evaluate(session, `[...document.querySelectorAll(${JSON.stringify(selector)})].map((node) => node.textContent).join("\\n")`);

/** 嵌在某个视频页里的卡片框架：卡片框架都是同一个地址，按它所在的标签页认。 */
async function cardOf(watchUrl) {
  const { targetInfos } = await cdp.send("Target.getTargets");
  for (const info of targetInfos.filter((item) => item.type === "iframe" && item.url.includes("/pages/card.html"))) {
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: info.targetId, flatten: true });
    await cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => {});
    if ((await evaluate(sessionId, "chrome.tabs.getCurrent().then((tab) => tab?.url ?? '')")) === watchUrl) return sessionId;
  }
  return null;
}

/** 在真实的侧边栏里走主流程。启动用的扩展页面带着用户手势打开侧边栏，再在同一个窗口里打开视频页。 */
async function panelFlow(launcher, panelUrl, videoId) {
  const stored = await storedSettings(ANTHROPIC);
  await evaluate(launcher, `Promise.all([chrome.storage.local.set(${JSON.stringify(stored.local)}), chrome.storage.session.set(${JSON.stringify(stored.session)})]).then(() => true)`);
  const windowId = await evaluate(launcher, "chrome.tabs.getCurrent().then((tab) => chrome.sidePanel.open({ windowId: tab.windowId }).then(() => tab.windowId))", true);
  const panel = await until("侧边栏打开", () => {
    for (const [sessionId, info] of sessions) if (info.url === panelUrl && sessionId !== launcher && (info.type === "page" || info.type === "other")) return sessionId;
    return null;
  });
  const watchUrl = watchPage(videoId);
  await evaluate(launcher, `chrome.tabs.create({ windowId: ${windowId}, url: ${JSON.stringify(watchUrl)} }).then(() => true)`);
  const video = await until("视频页打开", () => findSession("page", watchUrl));

  // 两个样例视频共用一份字幕：要认准标题，免得在切过来之前就把上一个视频页的字幕当成这一个的。
  const title = VIDEOS[videoId]?.title ?? "";
  await until("侧边栏跟着视频页读到字幕", async () => (await textOf(panel, ".video-title")) === title && (await textOf(panel, ".cue-text")).includes("样例台词二"));
  await until("视频页连上", () => evaluate(panel, `!document.querySelector(".notice[data-id='connect']")`));
  // 平台把自动生成的英文轨叫「English」，中文界面的换字幕语言菜单里要换成中文并标出自动生成。
  await until("字幕语言菜单里自动生成的英文轨标成「英语（自动生成）」", async () => (await textOf(panel, ".menu[aria-label='换字幕语言'] [role='menuitem']")).includes("英语（自动生成）"));
  // 点最后一句的时间，视频页跳到的秒数要和按钮上写的对得上。先把播放位置挪开，看得出跳没跳。
  await evaluate(video, `(document.querySelector("video").currentTime = 100, true)`);
  const label = await until("点最后一句", () => evaluate(panel, `(() => { const times = document.querySelectorAll(".cue-time"); const last = times[times.length - 1]; if (!last) return null; last.click(); return last.textContent; })()`));
  const seeked = await until("视频页跳到那一句", async () => {
    const at = await evaluate(video, `document.querySelector("video")?.currentTime ?? 100`);
    return at !== 100 ? String(at) : null;
  });
  const seconds = Math.floor(Number(seeked));
  if (`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` !== label) throw new Error(`点的是 ${label}，视频页跳到了 ${seeked} 秒`);
  console.log("✓ 侧边栏跟着视频页读到字幕，点一句跳到了那里");

  // 长视频打开进速读，还没有概览时字幕接在下面。
  await until("长视频进速读", async () => (await evaluate(panel, `document.querySelector(".mode-view")?.getAttribute("aria-label")`)) === "速读");
  await until("生成概览可以点", () => clickIn(panel, "button", "生成概览"));
  await until("概览生成完", async () => (await textOf(panel, ".chapter-name")).includes("模拟服务写的章节"));
  await until("结论写好", async () => (await textOf(panel, ".verdict-text")).includes("模拟服务写的核心结论"));
  await until("结论标的重点章节读屏读得出「重点」", () => evaluate(panel, `[...document.querySelectorAll(".skim .chapter[data-key] .sr-only")].some((node) => node.textContent.trim() === "重点")`));
  console.log("✓ 生成概览：章节和核心结论都显示出来，重点章节标出来");

  await until("展开章节", () => clickIn(panel, ".chapter-toggle"));
  await until("展开的这一章里字幕按原始的行分开", async () => (await evaluate(panel, `[...document.querySelectorAll(".chapter-cue .cue-line")].map((line) => line.textContent).join("|")`)) === "样例台词一|样例台词二");
  await until("把金句存为笔记", () => clickIn(panel, ".quote button", "存为笔记"));
  await until("存好笔记", async () => (await textOf(panel, ".notice-text")).includes("已存为笔记"));
  await until("打开笔记层", () => clickIn(panel, ".mode-row [aria-label='笔记']"));
  await until("笔记层列出这条", async () => (await textOf(panel, ".layer .note-text")).includes("模拟服务挑的金句"));
  await until("关上笔记层", () => clickIn(panel, ".layer [aria-label='返回']"));
  console.log("✓ 金句存成笔记，笔记层列出来");

  await until("在底下的提问框输入问题", () =>
    evaluate(panel, `(() => { const input = document.querySelector(".ask-entry input"); if (!input) return false; input.value = "这个视频讲了什么"; input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`),
  );
  // 和按回车一样走表单提交：发出问题，打开问答抽屉。
  await until("回车提问", () => evaluate(panel, `(() => { const form = document.querySelector(".ask-entry"); if (!form) return false; form.requestSubmit(); return true; })()`));
  await until("问答抽屉打开", () => evaluate(panel, `[...document.querySelectorAll(".sheet")].some((node) => node.open && node.querySelector(".qa-form"))`));
  await until("回答回来", async () => (await textOf(panel, ".qa-answer")).includes("模拟服务的回答"));
  await evaluate(video, `(document.querySelector("video").currentTime = 100, true)`);
  await until("点回答里的引用", () => clickIn(panel, ".qa-answer .stamp"));
  await until("视频页跳到引用的时间点", async () => (await evaluate(video, `document.querySelector("video")?.currentTime`)) === 0);
  console.log("✓ 问答：回答带引用，点引用跳到视频里的时间点");

  // 问答抽屉开着时切到精读：抽屉留着；关上以后精读跟着播放显示当前章节。
  await evaluate(panel, `(() => { const sheet = [...document.querySelectorAll(".sheet")].find((node) => node.open); sheet?.querySelector(".overlay-head [aria-label='关闭']")?.click(); return true; })()`);
  const card = await until("这个视频页的卡片", () => cardOf(watchUrl));
  const cardCollapsed = () => evaluate(card, `document.getElementById("card")?.dataset.collapsed ?? ""`);
  const keyChapterOnCard = () => until("卡片上的重点章节也标出来", () => evaluate(card, `Boolean(document.querySelector("#card-overview .chapter[data-key] .sr-only"))`));
  // 浏览器报得出侧边栏开关时（新一些的版本），侧边栏开着卡片就让位收起；报不出的照旧只跟模式走。
  const yields = await evaluate(launcher, `Boolean(chrome.sidePanel.onOpened && chrome.sidePanel.onClosed)`);
  if (yields) await until("侧边栏开着，速读的卡片也让位收起", async () => (await cardCollapsed()) === "true");
  else {
    await until("速读时卡片展开", async () => (await cardCollapsed()) === "false");
    await keyChapterOnCard();
  }
  await until("切到精读", () => clickIn(panel, ".mode", "精读"));
  await until("精读显示当前章节", async () => (await textOf(panel, ".chapter-bar-title")).includes("模拟服务写的章节"));
  await until("当前章节是重点，条上读屏也读得出「重点」", () => evaluate(panel, `Boolean(document.querySelector(".chapter-bar-title .sr-only"))`));
  // 整理字幕：点了才发，整理后的替换原文显示，不再按行断开；能切回原始字幕。
  await until("点整理字幕", () => clickIn(panel, ".tidy-row .button", "整理字幕"));
  await until("显示整理后的字幕", async () => (await textOf(panel, ".study .cue-text")).includes("样例台词一样例台词二。"));
  if (await evaluate(panel, `Boolean(document.querySelector(".study .cue-line"))`)) throw new Error("整理过的段还在按行断开");
  await until("切回原始字幕", () => clickIn(panel, ".tidy-row .button", "看原始字幕"));
  await until("原始字幕按行分开", async () => (await evaluate(panel, `[...document.querySelectorAll(".study .cue-line")].map((line) => line.textContent).join("|")`)) === "样例台词一|样例台词二");
  console.log("✓ 整理字幕：点了才整理，整理后的替换原文显示，能切回原始字幕");
  await until("说记住了这个频道", async () => (await textOf(panel, ".notice-text")).includes("以后默认用「精读」打开"));
  // 用模拟站点已有的静音媒体，让隔离世界也能读到真实时长。改变位置后立即点击，不等字幕轮询。
  await evaluate(video, `(async () => {
    const v = document.querySelector("video");
    v.src = URL.createObjectURL(await (await fetch("/e2e/quiet.wav")).blob());
    v.load();
  })()`);
  await until("模拟媒体可以定位", () => evaluate(video, `(() => {
    const v = document.querySelector("video");
    return v.readyState >= 2 && v.seekable.length && v.seekable.end(0) > 42;
  })()`));
  await evaluate(video, `(document.querySelector("video").currentTime = 41.25, true)`);
  if (!(await clickIn(panel, ".dock button", "存笔记"))) throw new Error("没有存笔记入口");
  await until("笔记采用跳转后的实时时间", () => evaluate(panel, `chrome.runtime.sendMessage({type:"notes.list",req:{}}).then(reply =>
    reply.ok && reply.value.notes.some(note => note.atSec === 41 && note.text.includes("样例台词")))`));
  console.log("✓ 跳转后立即存笔记，时间和字幕均来自落点");
  await evaluate(video, `(document.querySelector("video").currentTime = 0, true)`);
  await until("精读时卡片收起", async () => (await cardCollapsed()) === "true");
  await until("切回速读", () => clickIn(panel, ".mode", "速读"));
  await until("回到速读的章节", async () => (await textOf(panel, ".chapter-name")).includes("模拟服务写的章节"));
  if (!yields) {
    await until("回到速读卡片展开", async () => (await cardCollapsed()) === "false");
    console.log("✓ 速读和精读：主动切到精读显示当前章节、卡片跟着收起，记住频道，再切回速读、卡片展开");
    return;
  }
  if (!(await stillFalse(async () => (await cardCollapsed()) !== "true", 20))) throw new Error("侧边栏开着时切回速读，卡片不该展开");
  console.log("✓ 速读和精读：主动切到精读显示当前章节，记住频道，再切回速读；侧边栏开着，卡片一直让位收着");
  // 关上侧边栏：速读的卡片回来；再打开又让位。侧边栏页面自己调 window.close() 就关掉面板，关掉以后求值等不到回复，不等它。
  void evaluate(panel, "window.close()").catch(() => {});
  await until("关上侧边栏，速读的卡片展开", async () => (await cardCollapsed()) === "false");
  await keyChapterOnCard();
  await evaluate(launcher, `chrome.sidePanel.open({ windowId: ${windowId} }).then(() => true)`, true);
  await until("再打开侧边栏，卡片又让位收起", async () => (await cardCollapsed()) === "true");
  // 让位收起的那一行：读到过结论，写着星级和播放到的章节；侧边栏开着，不摆打开它的入口。
  await until("让位收起时也跟着播放显示当前章", async () => (await textOf(card, "#card-glance")).includes("模拟服务写的章节"));
  const line = await evaluate(card, `JSON.stringify([document.querySelector(".card-score")?.textContent ?? "", document.getElementById("card-glance")?.textContent ?? "", document.querySelector("#card-panel, #card-more-actions") === null])`);
  if (line !== JSON.stringify(["★3", "1/1 模拟服务写的章节", true])) throw new Error(`让位收起的那一行不对：${line}`);
  console.log("✓ 卡片给侧边栏让位：关上侧边栏卡片展开、重点章节标着，再打开又收起，收起的那一行写着星级和当前章、没有打开侧边栏的入口");
}

let failed = false;
try {
  const { product } = await cdp.send("Browser.getVersion", {}, undefined, TIMEOUT_MS);
  await cdp.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await cdp.send("Target.setDiscoverTargets", { discover: true });
  // 粗筛页导出 Markdown 会下载文件：落到临时目录。
  const downloads = join(work, "downloads");
  mkdirSync(downloads, { recursive: true });
  await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const { id } = await browser.loadExtension(TIMEOUT_MS);
  // 清单里的 key 固定了扩展 ID，换文件夹加载也不变。
  if (id !== expectedId) throw new Error(`扩展 ID 是 ${id}，应为 ${expectedId}`);
  console.log(`✓ ${product} 装上了扩展 ${id}`);

  const worker = await until("service worker 启动", () => findSession("service_worker", `chrome-extension://${id}/background.js`));
  await until("工具栏图标打开侧边栏的设置生效", () =>
    evaluate(worker, "chrome.sidePanel.getPanelBehavior().then((behavior) => behavior.openPanelOnActionClick)"),
  );
  const manifestVersion = await evaluate(worker, "chrome.runtime.getManifest().version");
  if (manifestVersion !== version) throw new Error(`清单版本是 ${manifestVersion}，应为 ${version}`);
  console.log("✓ service worker 启动");

  const pageUrl = `chrome-extension://${id}/pages/sidepanel.html`;
  await cdp.send("Target.createTarget", { url: pageUrl });
  const page = await until("侧边栏页面打开", () => findSession("page", pageUrl));
  const text = await until("侧边栏渲染出内容", () => evaluate(page, 'document.getElementById("app")?.textContent ?? ""'));
  console.log(`✓ 侧边栏显示：${text}`);

  // 从侧边栏页面给后台发消息：自己占一个标签页时按路径算侧边栏。
  const ask = (type, req = {}) => evaluate(page, `chrome.runtime.sendMessage(${JSON.stringify({ type, req })})`);
  const status = await ask("activation.get");
  if (!status?.ok || status.value.state !== "needed") throw new Error(`装好以后应该还没确认启用：${JSON.stringify(status)}`);
  const beforeConfirm = mock.requests.length;
  const refused = await ask("transcript.get", { video: FIRST, mode: "full" });
  if (refused?.code !== "NOT_ENABLED") throw new Error(`确认前取字幕应该回还没启用：${JSON.stringify(refused)}`);
  if (mock.requests.length !== beforeConfirm) throw new Error("确认前取字幕发了请求");
  console.log("✓ 确认启用之前取字幕回还没启用，一个请求都没发");

  const watch = createWatchSteps({ cdp, until, evaluate, findSession, url: `https://${PROBE.pageHost}/video/${FIRST_ID}` });
  await watch.beforeActivation();
  if (mock.requests.some(contentRead)) throw new Error("确认启用前打开播放页就读了视频内容");
  console.log("✓ 确认启用前打开播放页：内容脚本什么都没挂，也没读视频内容");

  const confirmed = await ask("activation.confirm");
  if (!confirmed?.ok || confirmed.value.state !== "current") throw new Error(`确认启用失败：${JSON.stringify(confirmed)}`);
  const loggedOut = await ask("transcript.get", { video: FIRST, mode: "full" });
  if (loggedOut?.code !== "NEED_LOGIN") throw new Error(`没登录时取字幕应该回要登录：${JSON.stringify(loggedOut)}`);
  if (!loggedOut.info?.title) throw new Error(`没登录时也该带上视频信息：${JSON.stringify(loggedOut)}`);
  const peeked = mock.requests.filter((entry) => contentRead(entry) && !infoRead(entry));
  if (peeked.length > 0) throw new Error(`没登录时读了视频内容：${JSON.stringify(peeked)}`);
  console.log("✓ 确认以后、没登录时取字幕报要登录，只读了视频信息，字幕和官方总结都没读");
  await watch.afterActivation();
  console.log("✓ 确认启用以后不刷新页面，播放页挂上了笔记图标和卡片");

  const readLogin = () =>
    evaluate(worker, `fetch(${JSON.stringify(PROBE.account)}, { credentials: "include", cache: "no-store" }).then((response) => response.json()).then(${PROBE.loginOf})`);
  if ((await readLogin()) !== false) throw new Error("没登录时账号接口就回了已登录");
  await cdp.send("Target.createTarget", { url: PROBE.login });
  await until("模拟登录生效", readLogin);
  console.log("✓ 接口请求带上了浏览器的登录状态");

  // 模拟服务器不回跨域响应头，读得到全靠清单的主机权限。
  const file = await evaluate(worker, `fetch(${JSON.stringify(PROBE.file)}, { credentials: "omit" }).then(async (response) => response.status + " " + (await response.text()))`);
  if (!file.startsWith("200 ")) throw new Error(`读不到字幕文件：${file}`);
  const lastApi = mock.requests.filter((entry) => apiHost(entry.host)).at(-1);
  const files = mock.requests.filter((entry) => fileHost(entry.host));
  if (!lastApi?.cookie.includes(PROBE.cookie)) throw new Error("接口请求没带登录状态");
  if (files.length === 0 || files.some((entry) => entry.cookie)) throw new Error("字幕文件请求不该带 Cookie");
  console.log("✓ 字幕文件靠主机权限读到，没带 Cookie");

  const read = await ask("transcript.get", { video: FIRST, mode: "full" });
  if (!read?.ok || read.value.transcript.cues.length === 0) throw new Error(`登录以后取不到字幕：${JSON.stringify(read)}`);
  if (read.value.official?.status !== "ok" || read.value.transcript.ref.kind === "official-ai") throw new Error(`官方总结没跟着字幕回来，或者拿它附带的字幕顶替了：${JSON.stringify(read.value.official)}`);
  const cached = await ask("transcript.get", { video: FIRST, mode: "cache-only" });
  if (!cached?.ok || !cached.value.fromCache || cached.value.official?.status !== "ok") throw new Error(`读到的字幕和官方总结没进本机缓存：${JSON.stringify(cached)}`);
  console.log(`✓ 登录以后后台读到 ${read.value.transcript.cues.length} 条字幕、${read.value.tracks.length} 条字幕轨和官方总结，存进了本机缓存`);

  mock.setScenario("paid");
  const paid = await ask("transcript.get", { video: SECOND, mode: "full" });
  mock.setScenario("");
  if (paid?.code !== "UNPLAYABLE") throw new Error(`付费视频应该报看不了：${JSON.stringify(paid)}`);
  console.log("✓ 付费视频读完视频信息就停下，报看不了");

  const { card } = await watch.notesAndOfficial(ask, FIRST);
  console.log("✓ 卡片显示官方总结，没配模型服务时摆「打开设置」；笔记图标平时藏着、悬停才露、跟着控制栏信号走，穿过透明层点图标、按 n 各存下一条笔记");
  await watch.generate(card, page, ANTHROPIC);
  console.log("✓ 配好模型服务后能在卡片上生成概览，从更多操作打开章节下面的官方总结");
  // 用真实评分入口给另一条合成视频设置第二个频道的偏好，供稍后再看排序测试。
  const rating = await evaluate(card, `chrome.runtime.sendMessage({type:"ratings.set",req:{video:${JSON.stringify(FIRST)},channelId:String(${VIDEOS[SECOND_ID].mid}),kind:null,stars:5}}).then(r=>r.ok)`);
  if (!rating) throw new Error("未能写入测试评分");
  await watch.wideScreen();
  console.log("✓ 宽屏时卡片挪到弹幕列表下面");
  // 第一个视频的概览卡片已经生成过，侧边栏用第二个视频从头走。
  await panelFlow(page, pageUrl, SECOND_ID).catch(async (error) => {
    // 卡住时把侧边栏上的文字带出来，看得出停在哪一步。
    const panel = [...sessions].find(([sessionId, info]) => info.url === pageUrl && sessionId !== page)?.[0];
    const shown = panel ? await evaluate(panel, `document.getElementById("app")?.innerText ?? ""`).catch(() => "") : "";
    throw new Error(`${error.message}\n侧边栏上显示：${shown}`);
  });
  // 确认实际业务写入的引文、章节和整理字幕能通过完整备份校验。
  const exportTarget = await cdp.send("Target.createTarget", {url: `chrome-extension://${id}/pages/options.html`});
  const exportTab = await until("备份页接上", () => [...sessions].find(([,info])=>info.targetId===exportTarget.targetId)?.[0]);
  await until("备份页就绪",()=>evaluate(exportTab,"Boolean(globalThis.chrome?.runtime?.id)"));
  const exported = await evaluate(exportTab, `new Promise(resolve=>{
    const p=chrome.runtime.connect({name:"backup.export"});
    const kinds=new Set();
    p.onMessage.addListener(e=>{
      if(e.type==="part")kinds.add(e.part.kind);
      if(e.type==="end"||e.type==="port.error"){
        resolve(e.type==="end"&&e.skipped===0&&kinds.size===4);
        p.disconnect();
      }
    });
    p.onDisconnect.addListener(()=>resolve(false));
    p.postMessage({type:"start"});
  })`);
  if(!exported)throw Error("四类资料没有完整导出");
  await cdp.send("Target.closeTarget",{targetId:exportTarget.targetId});
  sessions.delete(exportTab);
  console.log("✓ 侧边栏和卡片保存的四类学习资料可以完整导出");
  await triageFlow({ until, evaluate, cdp, findSession, mock, extensionId: id, downloads });
  await windowFlow({ until, evaluate, cdp, sessions, launcher: page, panelUrl: pageUrl, mock }).catch(async (error) => {
    const panel = [...sessions].filter(([sessionId, info]) => info.url === pageUrl && sessionId !== page).at(-1)?.[0];
    const shown = panel ? await evaluate(panel, `document.getElementById("app")?.innerText ?? ""`).catch(() => "") : "";
    throw new Error(`${error.message}\n侧边栏上显示：${shown}`);
  });
  await autoFlow({ until, evaluate, cdp, launcher: page, mock });
  await watch.afterClear(page);
  console.log("✓ 清掉本机设置让启用失效，播放页上的笔记图标和卡片不用刷新就全部撤下");

  // 启动期的报错可能晚一点才到，等一小会再查。
  await new Promise((done) => setTimeout(done, 500));
  if (errors.length > 0) throw new Error(`扩展有报错：\n${errors.join("\n")}`);
  console.log("✓ 没有报错");
  const stray = mock.requests.filter((entry) => entry.unexpected);
  if (stray.length > 0) throw new Error(`模拟服务器收到意外请求：${JSON.stringify(stray)}`);
  console.log(`✓ ${mock.requests.length} 个请求都在模拟路由里`);
} catch (error) {
  failed = true;
  console.error(`✗ ${error.message}`);
  // 无头模式的显示日志没有用，只会盖住真正的错误。
  const stderr = browser.stderr().split("\n").filter((line) => line && !line.includes("cv_display_link")).join("\n");
  if (stderr) console.error(`Chrome 的输出：\n${stderr.slice(-2000)}`);
} finally {
  browser.child.kill("SIGKILL");
  mock.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
