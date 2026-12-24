// 速览页：读稍后再看、读完直接摆出第一步的确认、第一步取官方总结、没设置模型服务时第二步不开始并给「打开设置」（设置页停在 AI 服务那一节）、
// 「关掉这个页面……」只在进行中或等确认时显示、按判断筛选，重新打开时直接显示读过的、不自动弹确认；
// 语言选 English 以后页面上的字是英文，读列表失败时的说明也是英文，切回中文马上恢复；选繁体时读列表失败的说明是繁体。
// 排在侧边栏之后：那时已经确认启用、登录了模拟的 B 站；页面测试里没有设置模型服务的密钥。
import assert from "node:assert/strict";
import { describe } from "../../src/core/errors.ts";
import { formatDuration } from "../../src/core/triage/export.ts";
import { emptyState } from "../../src/core/triage/state.ts";
import { parseWatchLater } from "../../src/sites/bilibili/watch-later.ts";
import { PAGE_PATHS, SETTINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY } from "../../src/shared/names.ts";
import { FOURTH_VIDEO, watchLaterData } from "../fixtures.mjs";
import { PROBE } from "../mock-server.mjs";
import { TRIAGE_HANT } from "../../src/pages/triage/text-hant.ts";
import { triageTextOf } from "../../src/pages/triage/text.ts";
import { charsIn, SIMPLIFIED_ONLY } from "../../tests/helpers/hant-chars.ts";
import { scenario } from "./harness.mjs";

const test = scenario(import.meta.url);
const WIDTH = 900;
// 只数稍后再看列表里的：样例视频表里还有别的步骤用的视频。
const TITLES = watchLaterData().list.map((item) => item.title);

/** 按文字找按钮，真实点击它中间。 */
async function clickButton(page, text) {
  const box = await page.call(
    `(text) => {
      const node = [...document.querySelectorAll("button")].find((button) => button.textContent.trim().startsWith(text) && !button.disabled);
      if (!node) throw new Error("找不到按钮 " + text);
      node.scrollIntoView({ block: "center" });
      const rect = node.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }`,
    text,
  );
  await page.clickAt(box.x, box.y);
}

const statusOf = (page, id) => page.evaluate(`document.querySelector("#${id} .status")?.textContent ?? ""`);

async function statusHas(page, id, text, timeoutMs) {
  try {
    await page.waitFor(`状态行出现「${text}」`, `(document.querySelector("#${id} .status")?.textContent ?? "").includes(${JSON.stringify(text)})`, timeoutMs);
  } catch (error) {
    throw new Error(`${error.message}；状态行是「${await statusOf(page, id)}」`);
  }
  return statusOf(page, id);
}

const rows = (page) =>
  page.evaluate(`[...document.querySelectorAll(".video")].map((row) => ({ video: row.dataset.video, group: row.dataset.group, text: row.innerText }))`);

const OPTIONS_PATH = "/pages/options.html";
const optionsView = `chrome.extension.getViews({ type: "tab" }).find((view) => view.location.pathname === ${JSON.stringify(OPTIONS_PATH)})`;
/** 设置页「AI 服务」一节的顶边在视口里的位置；设置页没开或没渲染出这一节时是 null。 */
const aiSectionTop = `(() => { const view = ${optionsView}; const top = view?.document.getElementById("ai-service")?.getBoundingClientRect().top; return top === undefined ? null : top; })()`;
const closeOptions = `chrome.runtime.getContexts({ contextTypes: ["TAB"] }).then((list) => Promise.all(list.filter((item) => new URL(item.documentUrl).pathname === ${JSON.stringify(OPTIONS_PATH)}).map((item) => chrome.tabs.remove(item.tabId)))).then(() => true)`;
const hasCloseNote = `document.querySelector("#triage-steps .note") !== null`;

test("速览页：读列表、读完直接确认第一步、取官方总结、没设置模型服务时第二步不开始、按判断筛选", async ({ open }) => {
  const page = await open(PAGE_PATHS.triage, { width: WIDTH });
  await page.waitFor("读取按钮出来", `[...document.querySelectorAll("button")].some((button) => button.textContent.includes("读取我的稍后再看"))`);
  assert.equal(await page.evaluate(`document.querySelector("#triage-steps") === null`), true, "读列表之前没有两步");

  await clickButton(page, "读取我的稍后再看");
  await statusHas(page, "triage-list", "读取于");
  assert.equal(await page.evaluate('document.querySelector("#triage-list h2").textContent'), `共 ${TITLES.length} 个视频`);
  const listed = await rows(page);
  assert.deepEqual(
    listed.map((row) => TITLES.find((title) => row.text.includes(title))),
    TITLES,
  );

  // 读完就摆出第一步的确认，不用再点「开始获取官方总结」；第一步不花额度，不摆计费提示。
  await page.waitFor("第一步的确认", `document.querySelector('#step-official .confirm') !== null`);
  const confirm = await page.evaluate(`document.querySelector(".confirm")?.innerText ?? ""`);
  assert.match(confirm, new RegExp(`会逐个请求 ${TITLES.length} 个视频的 B 站官方总结`));
  assert.match(confirm, /不调用模型，也不消耗 API 额度.*至少间隔 1 秒/);
  assert.equal(await page.evaluate(hasCloseNote), false, "第一步不花额度，等确认时不摆计费提示");
  assert.equal((await page.focused())?.text, "取消");
  await page.evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape", bubbles:true, cancelable:true }))');
  await page.waitFor("退出确认后键盘回到这一步", 'document.activeElement.textContent === "开始获取官方总结" && !document.querySelector(".confirm")');
  await page.pressEnter();
  await page.waitFor("从键盘再次打开，连续回车不会开始请求", 'document.activeElement.textContent === "取消" && !!document.querySelector("#step-official .confirm")');
  // 等待确认时切换语言，范围和原视频内容保持不变，正文、费用说明和状态行同步更新。
  try {
    for (const language of ["en", "zh-Hant"]) {
      const t = triageTextOf(language);
      await setLanguage(page, language);
      await page.waitFor("确认说明随语言切换", `document.querySelector(".confirm-question")?.textContent === ${JSON.stringify(t.askOfficial.request(TITLES.length, 0))}`);
      assert.deepEqual(await page.evaluate(`[...document.querySelectorAll("#step-official .confirm-question")].map(n => n.textContent)`), [
        t.askOfficial.request(TITLES.length, 0), t.askOfficial.cost(1), t.askOfficial.stop,
      ]);
      assert.deepEqual((await rows(page)).map((row) => row.video), listed.map((row) => row.video));
      assert.deepEqual(await page.evaluate(`[...document.querySelectorAll(".video-title")].map(n => n.textContent)`), TITLES);
    }
  } finally {
    await setLanguage(page, "zh");
    await page.waitFor("换回中文", `document.documentElement.lang === "zh-CN"`);
  }
  await clickButton(page, "现在开始");
  await statusHas(page, "step-official", "3 个有官方总结，1 个没有", 20_000);
  assert.equal(await page.evaluate(hasCloseNote), false, "做完以后不再摆费用提示");
  const fetched = await rows(page);
  const fourth = fetched.find((row) => row.text.includes(FOURTH_VIDEO.title));
  assert.match(fourth?.text ?? "", /没有官方总结/);
  assert.match(fourth?.text ?? "", /去视频页生成概览/);
  for (const row of fetched.filter((entry) => entry !== fourth)) assert.match(row.text, /B 站官方总结：/);

  assert.equal(await page.evaluate('document.querySelector("#step-official button") === null'), true, "没有待查项不重复查询");
  assert.match(await page.evaluate('document.querySelector("#step-verdict").innerText'), /3 个视频.*API 额度/);
  await clickButton(page, "查看提炼范围");
  await statusHas(page, "step-verdict", "还没设置好 AI 服务");
  assert.equal(await page.evaluate(`document.querySelector(".confirm") === null`), true, "没设置好时不弹确认");
  await page.evaluate(closeOptions);
  try {
    await clickButton(page, "打开设置");
    await page.waitFor("设置页停在 AI 服务", `(() => { const top = ${aiSectionTop}; return top !== null && top > -1 && top <= 200; })()`);
  } finally {
    await page.evaluate(closeOptions);
  }

  const counts = await page.evaluate(`[...document.querySelectorAll("button.filter")].map(button => [button.dataset.group, Number(button.textContent.trim().split(" ").at(-1))])`);
  assert.deepEqual(counts, [
    ["all", TITLES.length], ["5", 0], ["4", 0], ["3", 0], ["2", 0], ["1", 0], ["pending", TITLES.length], ["unknown", 0],
  ]);
  await clickButton(page, "尚无结论");
  assert.equal((await rows(page)).length, TITLES.length);
  await clickButton(page, "原片补充不多");
  await page.waitFor("这一组是空的", `document.querySelector("#triage-results")?.innerText.includes("这一组还没有视频")`);
  assert.equal(await page.overflowsX(), false);
});

test("速览页：重新打开时直接显示读过的列表和官方总结；设置页有打开它的入口", async ({ open }) => {
  const page = await open(PAGE_PATHS.triage, { width: WIDTH });
  await page.waitFor("直接列出读过的", `document.querySelectorAll(".video").length === ${TITLES.length}`);
  assert.match(await statusOf(page, "triage-list"), /读取于/);
  assert.match(await statusOf(page, "step-official"), new RegExp(`${TITLES.length - 1} 个有官方总结，1 个没有`));
  assert.equal(await page.evaluate(`document.querySelector(".confirm") === null`), true, "重新打开时不自动弹确认");
  assert.equal(await page.evaluate(hasCloseNote), false);
  assert.equal(await page.evaluate('document.querySelector(".lede, #step-official button") === null'), true);
  assert.equal(await page.evaluate('document.querySelector("#triage-list").innerText.includes("30 天")'), true);

  const options = await open(PAGE_PATHS.options, { width: WIDTH });
  await options.waitFor("设置页有速览入口", `document.getElementById("openTriage") !== null`);
  assert.equal(await options.evaluate(`new URL(document.getElementById("openTriage").href).pathname`), `/${PAGE_PATHS.triage}`);
});

/** 在一个扩展页面里改设置里的语言选项：读出整份设置，只换这一项再写回。 */
const setLanguage = (page, language) =>
  page.evaluate(
    `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => chrome.storage.local.set({ ${JSON.stringify(SETTINGS_STORAGE_KEY)}: { ...(items[${JSON.stringify(SETTINGS_STORAGE_KEY)}] ?? {}), language: ${JSON.stringify(language)} } })).then(() => true)`,
  );

test("速览页：语言选 English 以后标题、各步、按钮、分组和视频行都换成英文，<html lang> 是 en，重新打开第一屏就是英文；切回中文马上恢复", async ({ open }) => {
  const page = await open(PAGE_PATHS.triage, { width: WIDTH });
  await page.waitFor("直接列出读过的", `document.querySelectorAll(".video").length === ${TITLES.length}`);
  const view = `({
    lang: document.documentElement.lang,
    title: document.title,
    heading: document.querySelector("h1")?.textContent,
    back: document.querySelector(".back-link")?.textContent,
    sections: [...document.querySelectorAll(".card h2")].map((node) => node.textContent),
    buttons: [...document.querySelectorAll(".actions button, .results-head button")].map((node) => node.textContent.trim()),
    filters: [...document.querySelectorAll(".filter")].map((node) => node.textContent.replace(/ \\d+$/, "")),
    status: document.querySelector("#triage-list .status")?.textContent ?? "",
  })`;
  await setLanguage(page, "en");
  try {
    await page.waitFor("界面换成英文", `document.documentElement.lang === "en"`);
    const english = await page.evaluate(view);
    assert.match(english.status, /Read /);
    assert.deepEqual({ ...english, status: undefined }, {
      lang: "en",
      title: "Watch Later overview · Jianmu",
      heading: "Watch Later overview",
      back: "Settings",
      sections: ["4 videos", "Summary check complete", "Key takeaways", "Results"],
      buttons: ["Reload list", "Review videos", "Export Markdown"],
      filters: ["All", "Watch in full", "Revisit several parts", "Revisit key moments", "Summary is enough", "Little extra detail", "No takeaway yet", "Not enough info"],
      status: undefined,
    });
    const fourth = (await rows(page)).find((row) => row.text.includes(FOURTH_VIDEO.title));
    assert.match(fourth?.text ?? "", /No official summary/);
    assert.match(fourth?.text ?? "", /Generate an overview on the video page/);

    // 首帧缓存记下了英文：重新打开时一出内容就是英文。
    const reopened = await open(PAGE_PATHS.triage, { width: WIDTH });
    await reopened.waitFor("重新打开后出现标题", `document.querySelector("h1") !== null`);
    assert.equal(await reopened.evaluate(`document.querySelector("h1").textContent`), "Watch Later overview");
    await reopened.waitFor("读出列表的状态行是英文", `(document.querySelector("#triage-list .status")?.textContent ?? "").includes("Read ")`);

    await setLanguage(page, "zh");
    await page.waitFor("界面换回中文", `document.documentElement.lang === "zh-CN"`);
    const chinese = await page.evaluate(view);
    assert.match(chinese.status, /读取于/);
    assert.deepEqual({ ...chinese, status: undefined }, {
      lang: "zh-CN",
      title: "稍后再看速览 · 简幕",
      heading: "稍后再看速览",
      back: "设置",
      sections: ["共 4 个视频", "官方总结已查完", "提炼核心结论", "结果"],
      buttons: ["重新读取列表", "查看提炼范围", "导出 Markdown"],
      filters: ["全部", "建议看完", "多处可回看", "按章回看", "读摘要即可", "原片补充不多", "尚无结论", "信息不足"],
      status: undefined,
    });
  } finally {
    await setLanguage(page, "zh");
  }
});

test("速览页：English 下读列表失败时，说明的原因、影响和下一步是英文", async ({ open, openPage }) => {
  const page = await open(PAGE_PATHS.triage, { width: WIDTH });
  await page.waitFor("直接列出读过的", `document.querySelectorAll(".video").length === ${TITLES.length}`);
  // 在模拟的 B 站页面上把登录的 Cookie 清掉，读列表就说要先登录；做完重新登录，后面的测试照旧。
  const site = await openPage(PROBE.login);
  const [cookieName] = PROBE.cookie.split("=");
  await site.evaluate(`(document.cookie = ${JSON.stringify(`${cookieName}=; Domain=.bilibili.com; Path=/; Max-Age=0; Secure; SameSite=Lax`)}, true)`);
  await setLanguage(page, "en");
  try {
    await page.waitFor("界面换成英文", `document.documentElement.lang === "en"`);
    await clickButton(page, "Reload list");
    const expected = describe("NEED_LOGIN", undefined, "en");
    await statusHas(page, "triage-list", expected);
    assert.equal(await statusOf(page, "triage-list"), expected);
  } finally {
    await setLanguage(page, "zh");
    await openPage(PROBE.login);
  }
});

test("速览页：繁体下读列表失败时，说明的原因、影响和下一步是繁体，页面自己的字没有简体专用字", async ({ open, openPage }) => {
  const page = await open(PAGE_PATHS.triage, { width: WIDTH });
  await page.waitFor("直接列出读过的", `document.querySelectorAll(".video").length === ${TITLES.length}`);
  const site = await openPage(PROBE.login);
  const [cookieName] = PROBE.cookie.split("=");
  await site.evaluate(`(document.cookie = ${JSON.stringify(`${cookieName}=; Domain=.bilibili.com; Path=/; Max-Age=0; Secure; SameSite=Lax`)}, true)`);
  await setLanguage(page, "zh-Hant");
  try {
    await page.waitFor("界面换成繁体", `document.documentElement.lang === "zh-Hant"`);
    assert.equal(await page.evaluate(`document.querySelector("h1")?.textContent`), TRIAGE_HANT.heading);
    assert.match(await page.evaluate(`getComputedStyle(document.documentElement).getPropertyValue("--font-sans")`), /PingFang TC/);
    await clickButton(page, TRIAGE_HANT.list.refresh);
    const expected = describe("NEED_LOGIN", undefined, "zh-Hant");
    assert.deepEqual(charsIn(expected, SIMPLIFIED_ONLY), []);
    await statusHas(page, "triage-list", expected);
    assert.equal(await statusOf(page, "triage-list"), expected);
    // 重新打开：一出内容就是繁体。视频标题是平台给的内容，不算；页面自己的字（列表以外的部分）没有简体专用字。
    await setLanguage(page, "en");
    await statusHas(page, "triage-list", describe("NEED_LOGIN", undefined, "en"));
    await setLanguage(page, "zh-Hant");
    await statusHas(page, "triage-list", expected);
    const reopened = await open(PAGE_PATHS.triage, { width: WIDTH });
    await reopened.waitFor("直接列出读过的", `document.querySelectorAll(".video").length === ${TITLES.length} && document.documentElement.lang === "zh-Hant"`);
    const own = await reopened.evaluate(`(() => { const copy = document.body.cloneNode(true); copy.querySelectorAll(".video").forEach((node) => node.remove()); return copy.innerText; })()`);
    assert.deepEqual(charsIn(own, SIMPLIFIED_ONLY), [], own);
  } finally {
    await setLanguage(page, "zh");
    await openPage(PROBE.login);
  }
});

test("速览页：缺少封面或图片损坏时保留视频链接和时长，筛选不重试坏图，更新地址后能显示新图", async ({ open }) => {
  const from = await open("pages/gallery.html");
  const key = JSON.stringify(TRIAGE_STORAGE_KEY);
  const previous = await from.worker(`fixtureStore.area.get(${key})`);
  const broken = "data:image/png;base64,AA==";
  const parsed = parseWatchLater(watchLaterData());
  assert.ok(parsed.ok);
  const items = parsed.value.items.slice(0, 3).map((item, index) => ({
    ...item,
    cover: index === 0 ? broken : index === 1 ? "" : item.cover,
  }));
  const saved = { version: 1, list: { items, count: items.length, fetchedAt: Date.now() }, official: {} };
  try {
    await from.worker(`fixtureStore.area.set({[${key}]:${JSON.stringify(saved)}}).then(() => true)`);
    const page = await open(PAGE_PATHS.triage, { width: WIDTH });
    await page.waitFor("显示三条视频", 'document.querySelectorAll(".video").length === 3');
    await page.evaluate('document.querySelector(".video-list").scrollIntoView(), true');
    await page.waitFor("加载成功或换成占位", '[...document.querySelectorAll(".cover img")].every(img => img.naturalWidth > 0)');
    const info = await page.evaluate(`Array.from(document.querySelectorAll(".video"), row => {
      const cover = row.querySelector(".cover");
      const img = cover.querySelector("img");
      return {
        link: cover.href === row.querySelector(".video-title").href && cover.target === "_blank" && cover.relList.contains("noopener") && cover.relList.contains("noreferrer"),
        duration: cover.querySelector(".cover-duration")?.textContent,
        decorative: cover.tabIndex === -1 && cover.getAttribute("aria-hidden") === "true",
        placeholder: !!cover.querySelector(".cover-placeholder svg[aria-hidden=true]"),
        image: img ? (img.naturalWidth > 0 ? "loaded" : "broken") : "none",
      };
    })`);
    assert.ok(info.every(row => row.link && row.decorative));
    assert.deepEqual(info.map(row => row.duration), items.map(item => formatDuration(item.duration)));
    assert.deepEqual(info.map(row => [row.placeholder, row.image]), [[true, "none"], [true, "none"], [false, "loaded"]]);

    // 把整组移出页面再切回来。即使封面组件重建，也不该再请求同一坏图。
    await page.call(`url => {
      window.failedCoverLoads = 0;
      document.addEventListener("error", event => {
        if (event.target instanceof HTMLImageElement && event.target.src === url) window.failedCoverLoads++;
      }, true);
    }`, broken);
    await page.click('.filter[data-group="5"]');
    await page.waitFor("空分组", '!document.querySelector(".video")');
    await page.click('.filter[data-group="all"]');
    await page.waitFor("占位立即恢复", 'document.querySelectorAll(".cover-placeholder").length === 2');
    assert.equal(await page.evaluate("window.failedCoverLoads"), 0);

    // 用原来的列表读取按钮更新同一条视频，模拟站点会提供可用的新地址。
    await page.evaluate('document.querySelector(".video").dataset.originalRow = "true"');
    await clickButton(page, "重新读取列表");
    await page.waitFor("同一行恢复正常封面", 'document.querySelector(".video[data-original-row] .cover img")?.naturalWidth > 0');
    assert.equal(await page.evaluate('document.querySelector(".video[data-original-row] img").referrerPolicy'), "no-referrer");
    assert.equal(await page.evaluate("window.failedCoverLoads"), 0);
  } finally {
    const restore = previous[TRIAGE_STORAGE_KEY] ?? emptyState();
    await from.worker(`fixtureStore.area.set({[${key}]:${JSON.stringify(restore)}}).then(() => true)`);
  }
});
