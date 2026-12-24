// 端到端里的稍后再看粗筛：从设置页打开粗筛页，读列表；第一步取官方总结，两次请求至少隔 1 秒，本机缓存里有的不再问；
// 第二步只发模型请求、不向平台读；按判断分组、筛选，导出的 Markdown 按组列出。要在登录、配好模型服务之后跑。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FIRST_VIDEO, FOURTH_VIDEO, SECOND_VIDEO, SKIPPED_VIDEO, THIRD_VIDEO, VIDEOS, watchLaterData } from "./fixtures.mjs";
import { officialRead, watchLaterRead } from "./mock-server.mjs";

const LISTED = [FIRST_VIDEO, SECOND_VIDEO, THIRD_VIDEO, FOURTH_VIDEO];
/** 样例视频的编号：VIDEOS 里它的键。 */
const idOf = (video) => Object.keys(VIDEOS).find((id) => VIDEOS[id] === video) ?? "";

/**
 * @param {{ until: (label: string, read: () => unknown) => Promise<any>, evaluate: (session: string, expression: string, gesture?: boolean) => Promise<any>,
 *   cdp: { send: (method: string, params?: object, sessionId?: string) => Promise<any> }, findSession: (type: string, url: string) => string | null,
 *   mock: { requests: any[] }, extensionId: string, downloads: string }} deps
 */
export async function triageFlow({ until, evaluate, cdp, findSession, mock, extensionId, downloads }) {
  const optionsUrl = `chrome-extension://${extensionId}/pages/options.html`;
  const triageUrl = `chrome-extension://${extensionId}/pages/triage.html`;
  await cdp.send("Target.createTarget", { url: optionsUrl });
  const options = await until("设置页打开", () => findSession("page", optionsUrl));
  await until("设置页的粗筛入口", () => evaluate(options, `(() => { const link = document.getElementById("openTriage"); if (!link) return false; link.click(); return true; })()`, true));
  const page = await until("点入口后打开粗筛页", () => findSession("page", triageUrl));
  const text = (selector) => evaluate(page, `document.querySelector(${JSON.stringify(selector)})?.innerText ?? ""`);
  const click = (label) =>
    until(`点「${label}」`, () =>
      evaluate(page, `(() => { const node = [...document.querySelectorAll("button")].find((button) => button.textContent.trim().startsWith(${JSON.stringify(label)}) && !button.disabled); if (!node) return false; node.click(); return true; })()`),
    );
  const rows = () => evaluate(page, `[...document.querySelectorAll(".video")].map((row) => ({ text: row.innerText, group: row.dataset.group, title: row.querySelector(".video-title").textContent }))`);
  const rowOf = (list, video) => list.find((row) => row.text.includes(video.title));

  const listReads = mock.requests.filter(watchLaterRead).length;
  await click("读取我的稍后再看");
  await until("列出稍后再看", async () => (await rows()).length === LISTED.length);
  if (mock.requests.filter(watchLaterRead).length !== listReads + 1) throw new Error("读列表应该只问一次平台");
  console.log(`✓ 粗筛：从设置页打开粗筛页，读到稍后再看的 ${LISTED.length} 个视频`);

  const beforeOfficial = mock.requests.length;
  // 读完列表就摆出第一步的确认，直接点「现在开始」。
  await until("第一步的确认", async () => (await text("#step-official .confirm")) !== "");
  await click("现在开始");
  await until("第一步取完", async () => (await text("#step-official")).includes("官方总结已查完"));
  const summaries = mock.requests.slice(beforeOfficial).filter(officialRead);
  const asked = summaries.map((entry) => entry.video);
  // 前面的步骤读过两个视频，官方总结已经在本机缓存里。
  if (asked.join() !== [idOf(THIRD_VIDEO), idOf(FOURTH_VIDEO)].join()) throw new Error(`第一步问了 ${asked.join("、") || "（无）"}，应只问本机没有的两个`);
  const gaps = summaries.slice(1).map((entry, index) => entry.at - summaries[index].at);
  if (gaps.some((gap) => gap < 1000)) throw new Error(`两次官方总结请求的间隔不足 1 秒：${gaps.join("、")} ms`);
  const fetched = await rows();
  if (!/没有官方总结/.test(rowOf(fetched, FOURTH_VIDEO)?.text ?? "")) throw new Error("没有官方总结的那个视频没标出来");
  console.log(`✓ 粗筛第一步：只问本机没有的 ${asked.length} 个，两次请求隔了 ${gaps.join("、")} ms`);

  // 列表封面按视口懒加载。让最后一张也进入视口，确认列表读完后再单独统计提炼期间的全部请求。
  await evaluate(page, 'document.querySelector(".video:last-child .cover").scrollIntoView({ block: "end", behavior: "instant" }), true');
  await until("稍后再看列表的封面全部加载", () => evaluate(page, `(() => {
    const covers = [...document.querySelectorAll(".video .cover img")];
    return covers.length === ${LISTED.length} && covers.every(img => img.complete && img.naturalWidth > 0);
  })()`));
  await evaluate(page, 'window.scrollTo({ top: 0, behavior: "instant" }), true');
  const beforeVerdict = mock.requests.length;
  await click("查看提炼范围");
  const confirm = await until("第二步的确认", () => text(".confirm"));
  // 之前生成过概览的两个视频已经有结论。
  if (!confirm.includes("会给 1 个有官方总结的视频提炼核心结论") || !confirm.includes("跳过已有结论的 2 个视频")) throw new Error(`第二步的确认不对：${confirm}`);
  // 第二步花额度：等确认时摆着「关掉页面……仍可能产生费用」。
  if (!(await text("#triage-steps .note")).includes("仍可能产生费用")) throw new Error("第二步等确认时没有计费提示");
  assert.equal((await text("#step-verdict")).split("不发送字幕或观看进度").length, 2, "发送范围只说一次");
  assert.equal(mock.requests.slice(beforeVerdict).filter(r => r.kind === "verdict").length, 0, "查看范围不调用模型");
  await click("确认提炼（1 个视频）");
  await until("第二步写完", async () => (await text("#step-verdict .status")).includes("3 个视频有结论"));
  assert.match(await text("#step-verdict .status"), /1 个视频没有官方总结/);
  assert.equal(await evaluate(page, 'document.querySelector("#triage-steps button") === null'), true);
  const during = mock.requests.slice(beforeVerdict);
  const site = during.filter((entry) => !entry.provider);
  if (site.length) throw new Error(`第二步向平台发了请求：${site.map((entry) => entry.path).join("、")}`);
  const verdicts = during.filter((entry) => entry.provider && entry.kind === "verdict").map((entry) => entry.video);
  if (verdicts.join() !== SKIPPED_VIDEO) throw new Error(`第二步的模型请求不对：${JSON.stringify(during.map(({ kind, video }) => ({ kind, video })))}`);
  console.log("✓ 粗筛第二步：只发了一次模型请求写结论，没向平台读");

  const grouped = await until("分好组", async () => {
    const list = await rows();
    return rowOf(list, THIRD_VIDEO)?.group === "1" ? list : null;
  });
  assert.deepEqual(
    grouped.map((row) => row.title),
    watchLaterData().list.map((video) => video.title),
    "全部应保留稍后再看里高低星级穿插的原顺序",
  );
  const groups = LISTED.map((video) => rowOf(grouped, video)?.group);
  const expected = ["3", "3", "1", "pending"];
  if (JSON.stringify(groups) !== JSON.stringify(expected)) throw new Error(`分组不对：${JSON.stringify(groups)}`);

  const beforeOrder = mock.requests.length;
  const toggleOrder = () => evaluate(page, 'document.querySelector(".order-toggle input").click(),true');
  await toggleOrder();
  await until("本机推荐把第二条三星排到前面", async () => (await rows())[0]?.title === SECOND_VIDEO.title && (await text(".local-score strong")) === "3.2");
  const personal = await rows();
  assert.deepEqual(personal.map((row) => row.group), ["3", "3", "1", "pending"]);
  assert.equal(await evaluate(page, 'document.querySelectorAll(".video .cover").length'), 0, "排序后不按推荐顺序加载封面");
  assert.equal(mock.requests.slice(beforeOrder).some((request) => request.provider), false, "本机排序不请求模型");
  await click("原片补充不多");
  await until("筛选后只剩可跳过的", async () => {
    const list = await rows();
    return list.length === 1 && list[0].text.includes(THIRD_VIDEO.title);
  });

  await click("导出 Markdown");
  const file = await until("导出的 Markdown 下载下来", () => readdirSync(downloads).find((name) => name.endsWith(".md")) ?? null);
  const markdown = readFileSync(join(downloads, file), "utf8");
  const sections = Object.fromEntries(markdown.split(/^## /m).slice(1).map((block) => [block.split("\n")[0], block]));
  const expectSection = (heading, videos) => {
    const block = sections[heading];
    if (!block || videos.some((video) => !block.includes(video.title))) throw new Error(`导出的「${heading}」不对：${block ?? "没有这一组"}`);
  };
  expectSection("★★★☆☆ 按章回看（2）", [FIRST_VIDEO, SECOND_VIDEO]);
  expectSection("★☆☆☆☆ 原片补充不多（1）", [THIRD_VIDEO]);
  expectSection("尚无结论（1）", [FOURTH_VIDEO]);
  assert.doesNotMatch(markdown, /推荐分|3\.2/);
  await click("全部");
  await until("返回全部推荐结果", async () => (await rows()).length === LISTED.length);
  const clear = await evaluate(options, 'chrome.runtime.sendMessage({type:"ratings.clear",req:{}})');
  assert.ok(clear.ok);
  await until("清空偏好后相同星级恢复先后顺序", async () => (await rows())[0]?.title === FIRST_VIDEO.title && (await text(".local-score strong")) === "3.0");
  await toggleOrder();
  await until("关闭推荐恢复原始顺序", async () => JSON.stringify((await rows()).map((row) => row.title)) === JSON.stringify(grouped.map((row) => row.title)));
  console.log("✓ 粗筛：主动排序才使用本机偏好，筛选和导出按原分，清空个人评分后恢复");
  console.log("✓ 粗筛：按判断分组、筛选，导出的 Markdown 按组列出");
}
