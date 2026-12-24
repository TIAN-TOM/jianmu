// 解释当前画面（测试构建打开了构建开关）：模拟的播放页上，真实的内容脚本截帧，结果从截帧指令一路看到侧边栏里的解释
// （点图标只展开卡片，确认后截帧、看图探测和解释请求都发到模拟的模型服务）。
// 视频元素的画面用页面自己画布的媒体流喂，颜色是自造的，截出来的像素要和画上去的一致。
// 画面没加载好、视频对不上、加密播放、找不到视频各按各的拒绝。正在播广告、画布被污染、不在前台只在单元测试里造：
// 模拟的播放页不报广告，无头 Chrome 里切标签页、最小化窗口，页面都还算看得见。
import assert from "node:assert/strict";
import { videoKey } from "../../src/core/video-ref.ts";
import { INJECTED, SETTINGS_STORAGE_KEY, KEY_EPOCH, API_KEY_SESSION_KEY } from "../../src/shared/names.ts";
import { ANTHROPIC, VIDEOS } from "../fixtures.mjs";
import { PROBE, watchPage } from "../mock-server.mjs";
import { storedSettings } from "../settings.mjs";
import { scenario } from "./harness.mjs";

const test = scenario(import.meta.url);
const LAUNCHER = "pages/gallery.html";
const [FIRST_ID = "", SECOND_ID = ""] = Object.keys(VIDEOS);
const URL = watchPage(FIRST_ID);
const KEY = videoKey({ platform: "bilibili", videoId: FIRST_ID, segment: 1 });
// 画到画布上的颜色，截出来中间那个点要是它。
const FILL = [200, 48, 48];

/** 从扩展页面给播放页发截帧指令；画面只回前缀、尺寸和中间那个点的颜色。 */
const CAPTURE = `async (url, req) => {
  const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
  const reply = await chrome.tabs.sendMessage(tab.id, { type: "player.captureFrame", req });
  if (!reply?.ok) return reply;
  const { dataUrl, width, height, atSec, video } = reply.value;
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  const center = [...context.getImageData(Math.floor(width / 2), Math.floor(height / 2), 1, 1).data.slice(0, 3)];
  return { ok: true, prefix: dataUrl.slice(0, 23), width, height, bitmap: [bitmap.width, bitmap.height], atSec, video, center };
}`;

/** 页面主世界里给视频元素喂一路画布的媒体流，等它出画面。 */
const FEED = `async (fill) => {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const context = canvas.getContext("2d");
  const draw = () => {
    context.fillStyle = "rgb(" + fill.join(",") + ")";
    context.fillRect(0, 0, 640, 360);
    requestAnimationFrame(draw);
  };
  draw();
  const video = document.querySelector("video");
  video.srcObject = canvas.captureStream(30);
  await video.play();
  return true;
}`;

/** 加密播放：给视频元素挂上浏览器自带的明文密钥系统的钥匙；传 false 摘掉。挂着媒体流时挂不上钥匙，先摘下媒体流。 */
const KEYS = `async (on) => {
  const video = document.querySelector("video");
  video.pause();
  video.srcObject = null;
  if (!on) {
    await video.setMediaKeys(null);
    return video.mediaKeys === null;
  }
  const access = await navigator.requestMediaKeySystemAccess("org.w3.clearkey", [
    { initDataTypes: ["keyids"], videoCapabilities: [{ contentType: 'video/webm; codecs="vp8"' }] },
  ]);
  await video.setMediaKeys(await access.createMediaKeys());
  return video.mediaKeys !== null;
}`;

const near = (actual, expected) => actual.every((value, index) => Math.abs(value - expected[index]) <= 12);

// 每个场景都建立自己的模拟登录，只还原本用例改动的键，不清除其他测试使用的学习资料标记。
async function configure(launcher) {
  const stored = await storedSettings(ANTHROPIC);
  const local = { [SETTINGS_STORAGE_KEY]: stored.local[SETTINGS_STORAGE_KEY], [KEY_EPOCH]: stored.local[KEY_EPOCH] };
  const old = await launcher.call(`async (local, session) => {
    const before = {
      local: await chrome.storage.local.get(Object.keys(local)),
      session: await chrome.storage.session.get("${API_KEY_SESSION_KEY}"),
    };
    await chrome.storage.local.set(local);
    await chrome.storage.session.set(session);
    return before;
  }`, local, stored.session);
  return () => launcher.call(`async (before, keys) => {
    for (const area of ["local", "session"]) {
      const missing = keys[area].filter(key => !Object.hasOwn(before[area], key));
      if (missing.length) await chrome.storage[area].remove(missing);
      await chrome.storage[area].set(before[area]);
    }
    return true;
  }`, old, { local: Object.keys(local), session: [API_KEY_SESSION_KEY] });
}

test("解释当前画面：播放页浮层多一个图标，截帧指令的拒绝分开报，截到的画面和画上去的一致，被劫持的页面改样子、骗按键都不发，真实点图标只开卡片、确认后才发", async ({ open, openPage, openSidePanel, inPageCard, requests }) => {
  const launcher = await open(LAUNCHER);
  const restore = await configure(launcher);
  try {
    await openPage(PROBE.login);
    const page = await openPage(URL);
    const capture = (req) => launcher.call(CAPTURE, URL, req);

    // 浮层里笔记在上、解释画面在下，平时都藏着。
    const order = await page.waitFor(
      "浮层里两个图标",
      `(() => { const ids = [...document.querySelectorAll("#${INJECTED.overlay} > button")].map((node) => node.id); return ids.length === 2 ? ids : null; })()`,
    );
    assert.deepEqual(order, [INJECTED.noteButton, INJECTED.frameButton]);
    assert.equal(await page.evaluate(`getComputedStyle(document.getElementById("${INJECTED.overlay}")).visibility`), "hidden");
    assert.equal(await page.evaluate(`document.getElementById("${INJECTED.frameButton}").getAttribute("aria-label")`), "解释当前画面");

    // 视频元素还没有画面。
    assert.deepEqual(await capture({ video: KEY, maxEdge: 1456 }), { ok: false, code: "FRAME_NOT_READY" });
    // 指令里的视频不是这个页面上的。
    const other = videoKey({ platform: "bilibili", videoId: SECOND_ID, segment: 1 });
    assert.deepEqual(await capture({ video: other, maxEdge: 1456 }), { ok: false, code: "VIDEO_CHANGED" });

    await page.call(FEED, FILL);
    await page.waitFor("视频出了画面", `document.querySelector("video").readyState >= 2 && document.querySelector("video").videoWidth > 0`);
    const full = await capture({ video: KEY, maxEdge: 1456 });
    assert.equal(full.ok, true, JSON.stringify(full));
    assert.equal(full.prefix, "data:image/jpeg;base64,");
    assert.deepEqual([full.width, full.height, ...full.bitmap], [640, 360, 640, 360], "不放大");
    assert.equal(full.video, KEY);
    assert.ok(near(full.center, FILL), `截到的颜色 ${full.center} 和画上去的 ${FILL} 对不上`);
    const small = await capture({ video: KEY, maxEdge: 320 });
    assert.deepEqual([small.width, small.height], [320, 180], "按长边缩小");

    // 页面脚本派发的点击不算：不发给后台。
    await page.evaluate(`document.getElementById("${INJECTED.frameButton}").click(), true`);
    assert.equal(await page.evaluate(`document.querySelector(".${INJECTED.frameLabel}")?.textContent ?? ""`), "");

    // 被劫持的页面：真实的点击、按键都送到了按钮上，但样子被改过或者不是鼠标点的，一律不发。
    // 页面里在捕获阶段数送到按钮上的真实点击，先确认点击确实到了，再看图标上没出提示。
    await page.evaluate(`(() => { window.__frameClicks = []; document.addEventListener("click", (event) => { if (event.target.closest?.("#${INJECTED.frameButton}") && event.isTrusted) window.__frameClicks.push(event.detail); }, true); return true; })()`);
    const label = () => page.evaluate(`document.querySelector(".${INJECTED.frameLabel}")?.textContent ?? ""`);
    // 页面给了控制栏信号，浮层跟着它露：先把鼠标移过去、等浮层露出来再点。
    const reveal = async (x, y) => {
      await page.moveTo(x - 30, y + 30);
      await page.moveTo(x, y);
      await page.waitFor("图标露出来", `getComputedStyle(document.getElementById("${INJECTED.overlay}")).visibility === "visible"`);
    };
    const center = () => page.evaluate(`(() => { const r = document.getElementById("${INJECTED.frameButton}").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    // 几种改法都把热区放在用户要点的地方：按钮本身、或者视频正中。
    const middle = await page.evaluate(`(() => { const r = document.querySelector("video").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const button = `#${INJECTED.frameButton}`;
    for (const [name, rule, where, prepare] of [
      ["透明的按钮", `${button} { background: transparent !important; color: transparent !important; }`, "button"],
      ["滤镜藏起来", `${button} { filter: opacity(0) !important; }`, "button"],
      ["遮罩藏起来", `${button} { -webkit-mask-image: linear-gradient(transparent, transparent) !important; mask-image: linear-gradient(transparent, transparent) !important; }`, "button"],
      ["固定定位铺到视频中间", `${button} { position: fixed !important; left: ${middle.x}px !important; top: ${middle.y}px !important; }`, "button"],
      ["浮层挪到视频中间", `#${INJECTED.overlay} { top: ${middle.y - 60}px !important; right: auto !important; left: ${middle.x - 16}px !important; }`, "button"],
      ["提示文字撑满视口", `.${INJECTED.frameLabel} { display: block !important; position: fixed !important; inset: 0 !important; opacity: 0 !important; }`, "middle"],
      ["半透明白底配灰字", `${button} { background: rgba(255, 255, 255, 0.4) !important; color: rgb(102, 102, 102) !important; }`, "button"],
      ["底色上铺一层白", `${button} { background-image: linear-gradient(#fff, #fff) !important; }`, "button"],
      // 按钮自己的白字黑底照样看得清，只有线条和底色分不出来。
      ["底色和图标线条都改成黑色", `${button} { background: rgb(0, 0, 0) !important; } ${button} svg { stroke: rgb(0, 0, 0) !important; }`, "button"],
      ["图标线条透明", `${button} path { stroke: transparent !important; }`, "button"],
      ["图标线条藏起来", `${button} path { visibility: hidden !important; }`, "button"],
      // 样式表先放好，再把按钮摘掉等它补回：补回来的按钮一插进去就是被改过的样子。
      ["摘掉按钮等它补回", `${button} { position: fixed !important; left: ${middle.x}px !important; top: ${middle.y}px !important; }`, "button", "remove"],
    ]) {
      await page.evaluate(`(() => { const style = document.createElement("style"); style.id = "hijack"; style.textContent = ${JSON.stringify(rule)}; document.head.append(style); return true; })()`);
      if (prepare === "remove") {
        await page.evaluate(`document.getElementById("${INJECTED.frameButton}").remove(), true`);
        await page.waitFor("按钮补回来了", `Boolean(document.getElementById("${INJECTED.frameButton}"))`);
      }
      const clicksBefore = await page.evaluate("window.__frameClicks.length");
      const spot = where === "middle" ? middle : await center();
      await reveal(spot.x, spot.y);
      await page.clickAt(spot.x, spot.y);
      await page.waitFor(`${name}：点击送到了按钮`, `window.__frameClicks.length > ${clicksBefore}`);
      assert.equal(await label(), "", `${name}：不该发出去`);
      await page.evaluate(`document.getElementById("hijack").remove(), true`);
    }
    const inCard = await inPageCard(page);
    // 站点的网页全屏会挡住卡片，不能把用户送到看不见的确认区。
    await page.evaluate('document.querySelector(".bpx-player-container").dataset.screen = "web"');
    const web = await center();
    await reveal(web.x, web.y);
    await page.clickAt(web.x, web.y);
    await page.waitFor("提示先退出网页全屏", 'document.querySelector(".' + INJECTED.frameLabel + '")?.textContent === "请先退出全屏"');
    assert.equal(await inCard.evaluate('!!document.querySelector(".card-frame-send")'), false);
    await page.evaluate('document.querySelector(".bpx-player-container").dataset.screen = "normal"');
    await page.waitFor("退出提示消失", '(document.querySelector(".' + INJECTED.frameLabel + '")?.textContent ?? "") === ""');
    await page.evaluate('document.getElementById("bilibili-player").requestFullscreen().then(() => true)', { userGesture: true });
    assert.equal(await page.evaluate("document.fullscreenElement?.id"), "bilibili-player");
    const before = requests.filter((item) => item.kind === "frame" || item.kind === "probe").length;
    const box = await center();
    await reveal(box.x, box.y);
    await page.clickAt(box.x, box.y);
    await page.waitFor("退出浏览器全屏后能看到卡片", "document.fullscreenElement === null");
    await inCard.waitFor("图标打开本片确认", '!!document.querySelector(".card-frame-send:enabled")');
    assert.equal(await page.evaluate('document.querySelector("video").paused'), true);
    assert.equal(requests.filter((item) => item.kind === "frame" || item.kind === "probe").length, before);
    await inCard.click(".card-frame-send");
    await inCard.waitFor("卡片收到结果", '!!document.querySelector(".card-frame-explanation")');
    // 侧边栏里出这一帧的解释，带时间，能跳回去。
    const panel = await openSidePanel(launcher);
    const card = await panel.waitFor("侧边栏的画面卡片收尾", `(() => { const node = document.querySelector(".frame-card"); return node && node.getAttribute("aria-busy") !== "true" ? node.textContent : null; })()`);
    const explained = await panel.evaluate(`document.querySelector(".frame-card-text")?.textContent ?? ""`);
    assert.ok(explained, card);
    assert.match(explained, /模拟服务的画面解释/);
    assert.match(await panel.evaluate(`document.querySelector(".frame-card .stamp")?.textContent ?? ""`), /^\d+:\d{2}$/);

    // 加密播放：挂了钥匙就不截，摘掉以后又能截。
    assert.equal(await page.call(KEYS, true), true);
    assert.deepEqual(await capture({ video: KEY, maxEdge: 1456 }), { ok: false, code: "PROTECTED" });
    assert.equal(await page.call(KEYS, false), true);
    await page.call(FEED, FILL);
    await page.waitFor("摘掉钥匙后又出了画面", `document.querySelector("video").readyState >= 2`);
    assert.equal((await capture({ video: KEY, maxEdge: 1456 })).ok, true);

    // 键盘：页面把焦点挪到图标上，等用户按空格。按键触发的点击 detail 是 0，不算。
    // 放在最后：经调试协议发的空格之后，无头 Chrome 里这一页不再出新的视频帧，后面截不了帧。
    const spot = await center();
    await reveal(spot.x, spot.y);
    const focused = await page.evaluate(`(() => { document.getElementById("${INJECTED.frameButton}").focus(); return document.activeElement?.id; })()`);
    assert.equal(focused, INJECTED.frameButton, "焦点挪到了图标上");
    await page.waitFor("前面的提示消失", `(document.querySelector(".${INJECTED.frameLabel}")?.textContent ?? "") === ""`);
    const pressed = await page.evaluate("window.__frameClicks.length");
    await page.press(" ");
    await page.waitFor("空格送到了按钮", `window.__frameClicks.length > ${pressed}`);
    assert.equal(await page.evaluate("window.__frameClicks.at(-1)"), 0, "按键触发的点击");
    assert.equal(await label(), "", "按空格不该发出去");

    // 视频元素没了。
    await page.evaluate(`document.querySelector("video").remove(), true`);
    assert.deepEqual(await capture({ video: KEY, maxEdge: 1456 }), { ok: false, code: "NO_VIDEO" });
  } finally {
    await restore();
  }
});

test("解释当前画面：标题栏展开时有文字，收起时只留图标。确认前不发，完成后仍留在本片卡片里", async ({ open, openPage, inPageCard, requests }) => {
  const launcher = await open(LAUNCHER);
  const restore = await configure(launcher);
  try {
    await openPage(PROBE.login);
    const page = await openPage(URL, { width: 1440 });
    await page.setWidth(1440, 960);
    await page.call(FEED, FILL);
    await page.waitFor("视频已有画面", 'document.querySelector("video").readyState >= 2');
    const card = await inPageCard(page);
    await card.setReducedMotion(true);
    await card.waitFor("卡片加载完成", '!!document.getElementById("card-generate") && document.getElementById("card")?.dataset.collapsed === "false"');
    const count = (kind) => requests.filter((request) => request.kind === kind).length;
    const before = [count("probe"), count("frame")];
    const button = ".card-head-row .card-frame-toggle";
    assert.equal(await card.evaluate('document.querySelector(".card-head-row .card-frame-toggle")?.innerText'), "解释画面");
    await card.click("#card-toggle");
    await card.waitFor("收起后只留可访问的取景框", 'document.querySelector(".card-frame-toggle")?.innerText === "" && document.querySelector(".card-frame-toggle")?.getAttribute("aria-label") === "解释画面" && !!document.querySelector(".card-frame-toggle svg")');
    await card.click(button);
    await card.waitFor("展开后可取消", '!!document.querySelector(".card-frame-dismiss")');
    await card.click(".card-frame-dismiss");
    await card.waitFor("取消后恢复收起状态", 'document.getElementById("card").dataset.collapsed === "true"');
    await card.click("#card-toggle");
    await card.waitFor("回到概览", 'document.getElementById("tab-overview")?.getAttribute("aria-selected") === "true"');
    await card.evaluate('document.querySelector(".card-frame-toggle").click()');
    assert.equal(await card.evaluate('!!document.querySelector(".card-frame-send")'), false);
    await card.click(".card-frame-toggle");
    await card.waitFor("先说明画面、时间、附近字幕和费用", 'document.querySelector(".card-frame-confirm")?.innerText.includes("额度") && !!document.querySelector(".card-frame-send:enabled")');
    await card.evaluate('document.querySelector(".card-frame-send").click()');
    assert.deepEqual([count("probe"), count("frame")], before);
    await card.click(".card-frame-send");
    await card.waitFor("卡片接收解释", 'document.querySelector(".card-frame-explanation")?.innerText.includes("模拟服务的画面解释")');
    assert.equal(count("frame"), before[1] + 1);
    assert.equal(await page.evaluate('document.body.innerText.includes("模拟服务的画面解释")'), false);
    assert.equal(await card.evaluate('document.querySelector("#tab-questions")?.getAttribute("aria-selected")'), "true");
    await card.click("#tab-overview");
    await card.click("#tab-questions");
    assert.equal(await card.evaluate('!!document.querySelector(".card-frame-send")'), false);
    await card.waitFor("重新打开只查最近的本片解释", '!!document.querySelector(".card-frame-explanation")');
    assert.equal(count("frame"), before[1] + 1);
    assert.equal(await card.evaluate('document.querySelector("#card")?.dataset.collapsed'), "false");
  } finally {
    await restore();
  }
}, { timeoutMs: 50_000 });
