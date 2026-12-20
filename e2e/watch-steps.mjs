// 端到端里播放页的几步：确认启用前内容脚本什么都不挂；确认后不刷新页面就挂上笔记图标和卡片；
// 登录后卡片显示模拟的官方总结，笔记图标平时藏着、鼠标移上播放器才露、页面给了控制栏信号就跟着信号，
// 点图标、按快捷键各存一条笔记，配好模型服务后在卡片里点「生成概览」出结果；
// 宽屏时卡片挪到弹幕列表下面；清掉本机设置让启用失效后，不用刷新就全部撤下。点击和按键都经调试协议发，是真实的用户操作，要穿过页面上那层透明层。
import { alphaOf, contrastOf } from "../src/content/click-guard.ts";
import { createSettingsStore } from "../src/platform/settings-store.ts";
import { INJECTED } from "../src/shared/names.ts";
import { stillFalse } from "../tests/helpers/wait-until.ts";
import { QUIET_MEDIA_PATH, WATCH_PAGE_AT_SEC } from "./watch-page.mjs";

/** 页面框架激活以后内容脚本还要稳一会儿再插节点；这里多等一截，确认前确实什么都没插。 */
const SETTLE_MS = 3000;

/** 用真实的设置读写算出存储里该有的样子：选好服务商、填好密钥、同意数据说明、确认启用。 */
async function storedSettings(service) {
  const area = (data) => ({
    async get(keys) {
      return Object.fromEntries((typeof keys === "string" ? [keys] : keys).filter((key) => key in data).map((key) => [key, structuredClone(data[key])]));
    },
    async set(entries) {
      Object.assign(data, structuredClone(entries));
    },
    async remove(keys) {
      for (const key of typeof keys === "string" ? [keys] : keys) delete data[key];
    },
  });
  const local = {};
  const session = {};
  const locks = { exclusive: (_name, work) => Promise.resolve().then(work), shared: (_name, work) => Promise.resolve().then(work) };
  const store = createSettingsStore({ storage: { local: area(local), session: area(session) }, locks });
  // 语言写明中文，不跟随无头 Chrome 的界面语言。
  await store.save({ presetId: service.presetId, aiApiKey: service.key, aiModel: service.model, language: "zh" }, "");
  await store.setDataConsent(true);
  await store.confirmActivation();
  return { local, session };
}

/**
 * @param {{ cdp: any, until: (label: string, read: () => any) => Promise<any>, evaluate: (session: string, expression: string) => Promise<any>,
 *   findSession: (type: string, url: string) => string | null, url: string }} deps
 */
export function createWatchSteps({ cdp, until, evaluate, findSession, url }) {
  let page = "";
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const mounted = () => evaluate(page, `JSON.stringify({ injected: document.querySelectorAll('[id^="jianmu-"]').length, frames: document.querySelectorAll("iframe").length })`);
  const rectOf = (session, selector) =>
    evaluate(session, `(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return box && box.width > 0 ? { x: box.x, y: box.y, width: box.width, height: box.height } : null; })()`);

  const PLAYER = ".bpx-player-container";
  const moveTo = (x, y) => cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, page);
  /** 笔记图标这会儿露没露、上面有没有字。 */
  const icon = async () =>
    JSON.parse(
      await evaluate(
        page,
        `JSON.stringify({ visibility: getComputedStyle(document.getElementById(${JSON.stringify(INJECTED.noteButton)})).visibility, text: document.getElementById(${JSON.stringify(INJECTED.noteButton)}).textContent })`,
      ),
    );
  /** 确认播放器真的收到了移动或移出事件，再核对图标。 */
  async function moveAndWait(x, y, event = "pointermove") {
    await evaluate(page, `(window.__playerMoved = false, document.querySelector("${PLAYER}").addEventListener("${event}", () => { window.__playerMoved = true; }, { once: true }), true)`);
    await moveTo(x, y);
    await until(`播放器收到 ${event}`, () => evaluate(page, "window.__playerMoved"));
  }
  /** 改播放器容器上标的控制栏状态，null 是去掉标记。 */
  const setControlsHidden = (value) =>
    evaluate(page, `(${value === null ? `document.querySelector("${PLAYER}").removeAttribute("data-ctrl-hidden")` : `document.querySelector("${PLAYER}").setAttribute("data-ctrl-hidden", ${JSON.stringify(value)})`}, true)`);

  async function click(x, y) {
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, page);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, page);
  }

  async function press(key, code, keyCode) {
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, text: key, windowsVirtualKeyCode: keyCode }, page);
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode }, page);
  }

  /** 卡片是嵌在网页里的扩展框架，单独附加上去读它的文字。 */
  async function cardSession() {
    const target = await until("卡片框架出现", async () => {
      const { targetInfos } = await cdp.send("Target.getTargets");
      return targetInfos.find((info) => info.type === "iframe" && info.url.includes("/pages/card.html"));
    });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
    await cdp.send("Runtime.runIfWaitingForDebugger", {}, sessionId).catch(() => {});
    return sessionId;
  }

  /**
   * 卡片换了内容会变高，框架跟着卡片报的高度变，卡片的视口和画出来的那一块要晚一两帧才跟上：没跟上的那一截按下去落在页面上。
   * 等卡片里没有在跑的过渡、视口和框架一样大、按钮整个露在视口里且中心点到的就是它，连着两次量到的一样，再点。
   * 测试窗口比右栏窄时卡片右半截在页面视口外面，先把框架滚进视口，点的位置也要落在页面视口里。
   */
  async function clickInCard(card, selector) {
    let previous = "";
    const { frame, spot } = await until(`卡片里的 ${selector} 停住了`, async () => {
      await evaluate(page, `(document.getElementById(${JSON.stringify(INJECTED.cardFrame)})?.scrollIntoView({ block: "nearest", inline: "nearest" }), true)`);
      const frame = await rectOf(page, `#${INJECTED.cardFrame}`);
      const spot = await evaluate(
        card,
        `(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return null; const box = node.getBoundingClientRect(); const x = box.left + box.width / 2; const y = box.top + box.height / 2; return { x, y, top: box.top, bottom: box.bottom, viewWidth: innerWidth, viewHeight: innerHeight, moving: document.getAnimations().some((item) => item.playState === "running"), hit: document.elementFromPoint(x, y)?.closest(${JSON.stringify(selector)}) === node }; })()`,
      );
      const now = JSON.stringify({ frame, spot });
      const steady = now === previous;
      previous = now;
      if (!frame || !spot || spot.moving || !spot.hit || !steady) return null;
      const view = await evaluate(page, "({ width: innerWidth, height: innerHeight })");
      const inPage = frame.x + spot.x < view.width && frame.y + spot.y < view.height;
      const fits = inPage && Math.abs(spot.viewWidth - frame.width) < 1 && Math.abs(spot.viewHeight - frame.height) < 1 && spot.top >= 0 && spot.bottom <= spot.viewHeight;
      return fits ? { frame, spot } : null;
    });
    await click(frame.x + spot.x, frame.y + spot.y);
  }

  const cardText = (card) => evaluate(card, `document.getElementById("card")?.textContent ?? ""`);

  return {
    /** 确认启用前打开播放页：等页面激活、再稳一会儿，什么都没插。 */
    async beforeActivation() {
      await cdp.send("Target.createTarget", { url });
      page = await until("播放页打开", () => findSession("page", url));
      await cdp.send("Page.enable", {}, page);
      await cdp.send("Page.bringToFront", {}, page);
      await until("页面框架激活", () => evaluate(page, `document.readyState === "complete" && !document.querySelector("[data-server-rendered]")`));
      await sleep(SETTLE_MS);
      const found = JSON.parse(await mounted());
      if (found.injected !== 0 || found.frames !== 0) throw new Error(`确认启用前播放页上挂了东西：${JSON.stringify(found)}`);
    },

    /** 确认启用以后不用刷新页面，笔记图标和卡片就挂上。 */
    async afterActivation() {
      await until("确认后挂上笔记图标和卡片", async () => {
        const found = JSON.parse(await mounted());
        return found.injected >= 3 && found.frames === 1;
      });
    },

    /** 登录后：卡片显示官方总结，笔记图标悬停才露，图标和快捷键各存一条笔记。返回模型服务配好之前卡片的文字。 */
    async notesAndOfficial(ask, video) {
      await cdp.send("Page.reload", {}, page);
      await until("刷新后页面框架激活", () => evaluate(page, `document.readyState === "complete" && !document.querySelector("[data-server-rendered]")`));
      await cdp.send("Page.bringToFront", {}, page);
      const card = await cardSession();
      const text = await until("卡片显示官方总结", async () => {
        const value = await cardText(card);
        return value.includes("自造的样例总结") && await evaluate(card, `Boolean(document.querySelector("#card-body .card-flow > #card-start:first-child > #card-setup + #card-settings"))`) ? value : null;
      });

      // 鼠标没碰播放器：图标挂着但藏着，上面没有字。
      const player = await until("播放器有了尺寸", () => rectOf(page, PLAYER));
      // 右下方可能落进刚展开的卡片框架，主页面收不到移出事件。用播放页左边的留白。
      const leavePlayer = () => moveAndWait(player.x / 2, player.y + player.height / 2, "pointerleave");
      const button = await until("笔记图标挂上", () => rectOf(page, `#${INJECTED.noteButton}`));
      // 解释当前画面首发带上：发行包的浮层里笔记图标下面是解释当前画面的图标。
      const buttons = await evaluate(page, `document.querySelectorAll("#${INJECTED.overlay} > button").length`);
      const frameButton = await evaluate(page, `document.getElementById(${JSON.stringify(INJECTED.frameButton)}) !== null`);
      if (buttons !== 2 || !frameButton) throw new Error(`发行包的浮层里要有笔记和解释当前画面两个图标：${JSON.stringify({ buttons, frameButton })}`);
      await until("图标平时藏着", async () => (await icon()).visibility === "hidden");
      const resting = await icon();
      if (resting.text !== "" || button.width > 40) throw new Error(`笔记图标平时不该带字：${JSON.stringify({ ...resting, width: button.width })}`);

      await moveTo(player.x + player.width / 2, player.y + player.height / 2);
      await until("鼠标移上播放器，图标露出来", async () => (await icon()).visibility === "visible");
      await click(button.x + button.width / 2, button.y + button.height / 2);
      const feedback = await until("笔记图标显示保存提示", () => evaluate(page, `(() => {
        const note = document.getElementById("${INJECTED.noteButton}");
        if (!note.textContent) return null;
        const style = getComputedStyle(note);
        const box = note.getBoundingClientRect();
        const frame = document.getElementById("${INJECTED.frameButton}").getBoundingClientRect();
        const gap = document.elementFromPoint(frame.left + frame.width / 2, (box.bottom + frame.top) / 2);
        return { colour: getComputedStyle(note.lastElementChild).color, background: style.backgroundColor, blocked: note.parentElement.contains(gap) };
      })()`));
      if (feedback.blocked) throw new Error("两个图标之间的空白挡住了播放器");
      if (alphaOf(feedback.background) !== 1 || contrastOf(feedback.colour, feedback.background) < 4.5) throw new Error("提示文字要在不透明的主题色上清晰可读");
      await until("图标存下一条笔记", async () => {
        const reply = await ask("notes.list", { video });
        return reply?.ok && reply.value.notes.some((note) => note.atSec === WATCH_PAGE_AT_SEC);
      });
      await leavePlayer();
      await until("鼠标移出播放器、提示闪完，图标收起", async () => {
        const now = await icon();
        return now.visibility === "hidden" && now.text === "";
      });

      // 页面给了控制栏信号就跟着信号，鼠标在不在播放器上都不算；信号没了退回看鼠标。
      await setControlsHidden("false");
      await until("控制栏露出来，图标跟着露", async () => (await icon()).visibility === "visible");
      // 模拟矮播放器。即使宿主从右往左排版，笔记仍在最右边，两枚按钮都能点到。
      const host = `document.getElementById("${INJECTED.overlay}").parentElement`;
      await evaluate(page, `(Object.assign(${host}.style, { width: "192px", height: "108px", direction: "rtl" }), true)`);
      const narrow = await until("矮播放器里两个图标完整并排", () => evaluate(page, `(() => {
        const [note, frame] = document.querySelectorAll("#${INJECTED.overlay} > button");
        const a = note.getBoundingClientRect(), b = frame.getBoundingClientRect();
        const hit = (node, box) => node.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
        return a.top === b.top && b.right < a.left && a.bottom <= ${host}.getBoundingClientRect().bottom && hit(note, a) && hit(frame, b)
          ? { x: a.left + a.width / 2, y: a.top + a.height / 2 } : null;
      })()`));
      await click(narrow.x, narrow.y);
      await until("并排的笔记图标能点击，重复提示没有被截断", () => evaluate(page, `(() => {
        const label = document.querySelector(".${INJECTED.noteLabel}");
        return label.textContent === "这里已经记过了" && label.scrollWidth <= label.clientWidth && label.scrollHeight <= label.clientHeight
          && label.parentElement.title.includes(label.textContent) && label.parentElement.getAttribute("aria-description") === label.textContent;
      })()`));
      await leavePlayer();
      await evaluate(page, `(Object.assign(${host}.style, { width: "", height: "", direction: "" }), true)`);
      await until("播放器恢复后图标重新竖排", async () => (await rectOf(page, `#${INJECTED.frameButton}`))?.y > button.y + button.height);
      await setControlsHidden("true");
      await until("控制栏藏了，图标跟着藏", async () => (await icon()).visibility === "hidden");
      await moveAndWait(player.x + player.width / 2, player.y + player.height / 2);
      if (!(await stillFalse(async () => (await icon()).visibility !== "hidden", 20))) throw new Error("页面说控制栏藏着时，鼠标在播放器上动不该让图标露出来");
      await leavePlayer();
      await setControlsHidden(null);

      await evaluate(page, `(async () => {
        const video = document.querySelector("video");
        video.src = ${JSON.stringify(QUIET_MEDIA_PATH)};
        await video.play();
        document.addEventListener("keydown", () => { window.noteKeySecond = Math.floor(video.currentTime); }, { capture: true, once: true });
        return true;
      })()`);
      await until("视频已播放五秒", () => evaluate(page, `(() => { const video = document.querySelector("video"); return !video.paused && video.currentTime >= 5; })()`));
      await press("n", "KeyN", 78);
      const keySecond = await evaluate(page, `(document.querySelector("video").pause(), window.noteKeySecond)`);
      await until("按快捷键时图标带着提示露出来", async () => {
        const now = await icon();
        return now.visibility === "visible" && now.text !== "";
      });
      const playingNote = await until("播放中按快捷键存下第二条笔记", async () => {
        const reply = await ask("notes.list", { video });
        return reply?.ok && reply.value.notes.find((note) => note.atSec !== WATCH_PAGE_AT_SEC);
      });
      if (playingNote.atSec !== keySecond - 3) throw new Error(`按键时在第${keySecond}秒，笔记记在第${playingNote.atSec}秒`);
      await until("提示闪完，图标收起", async () => {
        const now = await icon();
        return now.visibility === "hidden" && now.text === "";
      });
      return { card, text };
    },

    /** 配好模型服务以后「打开设置」换回「生成概览」，点一下出概览。 */
    async generate(card, panel, service) {
      const { local, session } = await storedSettings(service);
      await evaluate(panel, `Promise.all([chrome.storage.local.set(${JSON.stringify(local)}), chrome.storage.session.set(${JSON.stringify(session)})]).then(() => true)`);
      await until("结论位置出现「生成概览」", () => evaluate(card, `Boolean(document.querySelector("#card-body .card-flow > #card-start:first-child > #card-generate"))`));
      await clickInCard(card, "#card-generate");
      try {
        await until("卡片显示生成的概览和结论", async () => {
          const value = await cardText(card);
          return value.includes("模拟服务写的核心结论") && value.includes("模拟服务写的章节") ? value : null;
        });
        await clickInCard(card, "#card-more-actions");
        await clickInCard(card, "#card-toggle-official");
        await until("章节下面露出官方总结，更多操作收起", () => evaluate(card, `document.querySelector("#card-official .card-reading")?.textContent.includes("自造的样例总结") && document.getElementById("card-more-actions").getAttribute("aria-expanded") === "false"`));
      } catch (error) {
        throw new Error(`${error.message}；卡片上是：${await cardText(card).catch(() => "读不到")}`);
      }
    },

    /** 清掉本机设置（清除全部数据会这样）：启用失效，播放页上的按钮和卡片不用刷新就全部撤下。 */
    async afterClear(panel) {
      await evaluate(panel, "chrome.storage.local.clear().then(() => true)");
      await until("启用失效后播放页上什么都不剩", async () => {
        const found = JSON.parse(await mounted());
        return found.injected === 0 && found.frames === 0;
      });
    },

    /** 宽屏时弹幕列表被推到视频下面：卡片挪到它后面。 */
    async wideScreen() {
      await evaluate(page, `(document.querySelector(".bpx-player-container").dataset.screen = "wide", document.getElementById("danmukuBox").style.marginTop = "400px", true)`);
      await until("宽屏时卡片挪到弹幕列表后面", () => evaluate(page, `document.getElementById("danmukuBox").nextElementSibling?.id === ${JSON.stringify(INJECTED.cardFrame)}`));
    },
  };
}
