// 设置页：确认启用之前只有启用说明、资料和「关于」两节，「关于」里的版本号、构建标识和四个链接都对；确认以后能保存服务商、密钥和模型，拉模型列表（状态行说已保存，框里的型号不在列表里时提醒）、测试连接对着模拟的模型服务走通，
// 密钥默认只进会话存储，保存后不再回填或二次询问；本机 http 地址不填密钥也能保存、拉列表和测试连接，Ollama 预设不填密钥也能保存，本机服务回 403 时报来源被拒；导出的备份清除全部数据后能再导回来，
// 超过单条消息上限的备份也一样；清除数据的确认框同一时间只开一个。各测试开头先清除全部数据，从没启用的状态开始。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { videoKey } from "../../src/core/video-ref.ts";
import { BUILD_ID_FILE } from "../../src/shared/build-id.ts";
import { API_KEY_LOCAL_KEY, API_KEY_SESSION_KEY, AUTO_LEDGER_KEY, ISSUES_URL, PAGE_PATHS, PRIVACY_POLICY_URL, RELEASES_URL, SETTINGS_STORAGE_KEY, SOURCE_URL } from "../../src/shared/names.ts";
import { DATA_CONSENT_TABLE, dataConsentErrorText, noticeStatus, noticeText, versionStamps } from "../../src/core/consent.ts";
import { OPTIONS_EN } from "../../src/pages/options/text-en.ts";
import { OPTIONS_HANT } from "../../src/pages/options/text-hant.ts";
import { OPTIONS_ZH } from "../../src/pages/options/text-zh.ts";
import { FEATURE_MODEL_SLOTS, UI_FONT_SCALES } from "../../src/shared/settings-schema.ts";
import { charsIn, SIMPLIFIED_ONLY, TRADITIONAL_ONLY } from "../../tests/helpers/hant-chars.ts";
import { ANTHROPIC, VIDEOS } from "../fixtures.mjs";
import { scenario } from "./harness.mjs";

const test = scenario(import.meta.url);
const FULL_CONSENT = noticeStatus(DATA_CONSENT_TABLE, {});
/** 数据说明第一条的英文措辞。 */
const DATA_CONSENT_EN_FIRST = FULL_CONSENT.state === "needed" ? (FULL_CONSENT.items[0]?.en ?? "") : "";
/** 数据说明第一条的繁体措辞。 */
const DATA_CONSENT_HANT_FIRST = FULL_CONSENT.state === "needed" && FULL_CONSENT.items[0] ? noticeText(FULL_CONSENT.items[0], "zh-Hant") : "";
const WIDTH = 900;
const PACKAGE_VERSION = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
const [VIDEO_ID = ""] = Object.keys(VIDEOS);
const VIDEO = videoKey({ platform: "bilibili", videoId: VIDEO_ID, segment: 1 });

/** 发给后台一条消息，回后台的回复。 */
const send = (page, type, req) => page.call(`(type, req) => chrome.runtime.sendMessage({ type, req })`, type, req);

/** 清掉上一个测试留下的数据，另开一个设置页。 */
async function freshOptions(open) {
  const first = await open(PAGE_PATHS.options, { width: WIDTH });
  assert.deepEqual(await send(first, "data.clear", { scope: "all" }), { ok: true, value: {} });
  const page = await open(PAGE_PATHS.options, { width: WIDTH });
  await page.waitFor("显示启用说明", `document.querySelector(".activation") !== null`);
  return page;
}

/** 按文字找按钮，真实点击它中间。 */
async function clickButton(page, text, within = "body") {
  const box = await page.call(
    `(text, within) => {
      const node = [...document.querySelector(within).querySelectorAll("button")].find((button) => button.textContent.trim() === text);
      if (!node) throw new Error("找不到按钮 " + text);
      node.scrollIntoView({ block: "center" });
      const rect = node.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }`,
    text,
    within,
  );
  await page.clickAt(box.x, box.y);
}

/** 填输入框或选下拉框，按用户输入的样子发事件。 */
const fill = (page, selector, value) =>
  page.call(
    `(selector, value) => {
      const node = document.querySelector(selector);
      if (!node) throw new Error("找不到 " + selector);
      node.focus();
      node.value = value;
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }`,
    selector,
    value,
  );

/** 某一节里有字的那条状态行。「AI 服务」一节有好几个位置，同一时间只有一个位置有字。 */
const statusText = (section) => `([...document.querySelectorAll("#${section} .status")].map((node) => node.textContent).find((text) => text) ?? "")`;
const statusOf = (page, section) => page.evaluate(statusText(section));

/** 等某一节的状态行以这段文字开头；等不到时把当时的状态行写进报错。 */
async function statusStarts(page, section, prefix, timeoutMs = undefined) {
  try {
    await page.waitFor(`状态行出现「${prefix}」`, `${statusText(section)}.startsWith(${JSON.stringify(prefix)})`, timeoutMs);
  } catch (error) {
    throw new Error(`${error.message}；状态行是「${await statusOf(page, section)}」`);
  }
  return statusOf(page, section);
}

/** 「AI 服务」一节里有字的状态行落在哪：跟着哪个控件、离上面那个元素多远、在不在视口里，这一节一共几条有字。 */
const placedStatus = (page, above) =>
  page.call(
    `(above) => {
      const shown = [...document.querySelectorAll("#ai-service .status")].filter((node) => node.textContent);
      const [node] = shown;
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      const anchor = document.querySelector(above).getBoundingClientRect();
      return { at: node.dataset.statusAt, gap: Math.round(rect.top - anchor.bottom), inView: rect.top >= 0 && rect.bottom <= innerHeight, shown: shown.length };
    }`,
    above,
  );

async function enable(page) {
  await clickButton(page, "启用简幕");
  await page.waitFor("确认启用后出现 AI 服务一节", `document.getElementById("preset") !== null`);
}

test("设置页：确认启用之前只有启用说明和资料一节，确认以后才有 AI 服务和外观", async ({ open }) => {
  const page = await freshOptions(open);
  const before = await page.evaluate(`({
    sections: [...document.querySelectorAll(".card > h2")].map((node) => node.textContent),
    hasPreset: document.getElementById("preset") !== null,
    buttons: [...document.querySelectorAll("#learning-data button")].map((node) => node.textContent.trim()),
  })`);
  assert.equal(before.hasPreset, false);
  assert.equal(await page.evaluate('document.querySelector(".settings-index") === null'), true);
  assert.deepEqual(before.sections, ["学习资料", "关于"]);
  assert.deepEqual(before.buttons, ["导出备份", "清除缓存", "删除全部笔记", "清除全部数据"], "确认前不能恢复备份");
  await enable(page);
  const after = await page.evaluate(`[...document.querySelectorAll(".card > h2")].map((node) => node.textContent)`);
  assert.deepEqual(after, ["AI 服务", "YouTube", "打开时生成概览", "速读和精读", "播放页", "外观", "稍后再看速览", "学习资料", "关于"]);
  // 测试构建里 YouTube 开关打开；没给过授权，这一节只有启用按钮。
  await page.waitFor("YouTube 的启用按钮", `[...document.querySelectorAll("#youtube button")].map((node) => node.textContent.trim()).join() === "在 YouTube 上启用"`);
  assert.equal(await page.overflowsX(), false);
});

test("设置页：宽屏目录和窄屏跳转指向同一组设置，操作后焦点落在选中的一节", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await page.setWidth(1140, 760);
  const sections = await page.evaluate('[...document.querySelectorAll(".page > .card[id]")].map(card => [card.id, card.querySelector("h2").textContent])');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".settings-index a")].map(a => [a.hash.slice(1), a.textContent])'), sections);
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".settings-index option:enabled")].map(o => [o.value, o.textContent])'), sections);
  for (const id of ["appearance", "learning-data", "about", "ai-service"]) {
    await page.click(`.settings-index a[href="#${id}"]`);
    await page.waitFor(`导航到 ${id}`, `document.activeElement?.id === "${id}" && document.querySelector(".settings-index [aria-current]")?.hash === "#${id}"`);
    assert.ok(await page.evaluate('document.activeElement.getBoundingClientRect().top >= 0 && document.activeElement.getBoundingClientRect().top < innerHeight'));
  }
  await page.click('.settings-index a[href="#about"]');
  await page.evaluate('document.querySelector("#learning-data button:last-of-type").focus(),true');
  await page.waitFor("焦点回到学习资料时同步目录", 'document.querySelector(".settings-index [aria-current]")?.hash === "#learning-data"');
  await page.setWidth(320, 480);
  await page.setAppearance({ accentTheme: "marker", themeMode: "dark", uiFontScale: 125 });
  await fill(page, ".settings-index select", "appearance");
  await page.waitFor("选中外观后焦点转到外观", 'document.activeElement.id === "appearance"');
  assert.equal(await page.overflowsX(), false);
  assert.ok(await page.evaluate(`[...document.querySelectorAll("#preset,#themeMode,#language,#uiFontScale")].every(node => {
    const box = node.getBoundingClientRect();
    return box.right <= node.parentElement.getBoundingClientRect().right + 1 && box.left >= 0;
  })`));
});

test("设置页：「关于」一节显示清单里的版本号和这次构建的标识，更新记录、源码、隐私政策和反馈问题在新标签页打开", async ({ open, extensionDir }) => {
  const page = await freshOptions(open);
  const manifest = JSON.parse(readFileSync(join(extensionDir, "manifest.json"), "utf8"));
  const build = readFileSync(join(extensionDir, BUILD_ID_FILE), "utf8").trim();
  const about = await page.evaluate(`(() => {
    const link = (id) => {
      const node = document.getElementById(id);
      return { text: node.textContent, href: node.getAttribute("href"), target: node.getAttribute("target"), rel: node.getAttribute("rel") };
    };
    return {
      version: document.getElementById("aboutVersion").textContent,
      build: document.getElementById("aboutBuild").textContent,
      selectable: getComputedStyle(document.getElementById("aboutBuild")).userSelect,
      releases: link("aboutReleases"),
      source: link("aboutSource"),
      privacy: link("aboutPrivacy"),
      issues: link("aboutIssues"),
      order: [...document.querySelectorAll(".about-links a")].map((node) => node.id),
    };
  })()`);
  assert.equal(about.version, manifest.version);
  assert.equal(about.version, PACKAGE_VERSION);
  assert.match(build, /^[0-9a-f]{16}$/);
  assert.equal(about.build, build);
  assert.notEqual(about.selectable, "none");
  const rel = "noopener noreferrer";
  assert.deepEqual(about.releases, { text: "更新记录", href: RELEASES_URL, target: "_blank", rel });
  assert.deepEqual(about.source, { text: "源码", href: SOURCE_URL, target: "_blank", rel });
  assert.deepEqual(about.order, ["aboutReleases", "aboutSource", "aboutPrivacy", "aboutIssues"]);
  assert.deepEqual(about.privacy, { text: "隐私政策", href: PRIVACY_POLICY_URL, target: "_blank", rel });
  assert.deepEqual(about.issues, { text: "反馈问题", href: ISSUES_URL, target: "_blank", rel });
  assert.equal(PRIVACY_POLICY_URL, "https://github.com/TIAN-TOM/jianmu/blob/main/PRIVACY.md");
  assert.equal(ISSUES_URL, "https://github.com/TIAN-TOM/jianmu/issues/new/choose");
  assert.equal(RELEASES_URL, "https://github.com/TIAN-TOM/jianmu/releases");
  assert.equal(SOURCE_URL, "https://github.com/TIAN-TOM/jianmu");
  // 只核对写入的参数，不碰运行测试这台电脑上的剪贴板。
  await page.evaluate(`(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text) => { window.copied.push(text); if (window.denyCopy) throw new Error("拒绝访问"); },
    } });
    return true;
  })()`);
  const copy = "#about .icon-button";
  assert.equal(await page.evaluate(`document.querySelector("${copy}")?.getAttribute("aria-label")`), "复制版本和构建号");
  await page.click(copy);
  await page.waitFor("复制后有提示", 'document.querySelector("#about [role=status]")?.textContent === "已复制版本和构建号"');
  assert.deepEqual(await page.evaluate("window.copied"), [`${manifest.version} (${build})`]);
  assert.equal(manifest.permissions.some((name) => name.startsWith("clipboard")), false);
  await page.evaluate("(window.denyCopy=true,true)");
  await page.click(copy);
  await page.waitFor("没有剪贴板权限时仍能手动选择", 'document.querySelector("#about [role=status]")?.textContent.includes("手动")');
  assert.equal(await page.evaluate('getSelection().toString().replace(/\\s+/g,"")'), manifest.version + build);
  assert.ok(await page.evaluate(`[...document.querySelectorAll("#about a, #about button")].every((el) => {
    const box = el.getBoundingClientRect();
    return Math.min(box.width, box.height) >= 24;
  })`));
  assert.equal(await page.overflowsX(), false);
  assert.equal(await page.overflowsX(), false);
});

test("设置页：勾选同意后保留全文，重新打开才收起，查看不改同意，撤回立即生效", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const t = OPTIONS_ZH.consent;
  const box = "#dataConsentBox";
  const text = () => page.evaluate('document.getElementById("dataConsentBox").innerText');
  const stored = `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}].dataConsentVersion)`;
  const before = await text();
  assert.ok(before.includes(t.title) && before.includes(t.agree));
  assert.equal(await page.evaluate('document.getElementById("dataConsent").checked'), false);
  await page.click("#dataConsent");
  await page.waitFor("同意已存", `${stored}.then(v => v > 0)`);
  assert.equal(await text(), before);

  await page.reload();
  await page.waitFor("已同意时有查看按钮", 'document.querySelector("#dataConsentBox [aria-expanded=false]") !== null');
  const short = await text();
  assert.ok(short.includes(t.current) && short.includes(t.full) && short.includes(t.withdraw));
  assert.ok(!short.includes(t.title));
  await clickButton(page, t.full, box);
  const details = await text();
  for (const heading of Object.values(t.headings)) assert.ok(details.includes(heading));
  assert.ok(details.includes(t.agreeHint));
  await clickButton(page, t.collapse, box);
  assert.equal(await text(), short);
  assert.ok((await page.evaluate(stored)) > 0);
  await page.setWidth(320);
  assert.equal(await page.overflowsX(), false);

  await clickButton(page, t.withdraw, box);
  await page.waitFor("撤回后恢复全文和未勾选的同意框", 'document.getElementById("dataConsent")?.checked === false');
  assert.equal(await page.evaluate(stored), 0);
  assert.ok((await text()).includes(t.withdrawn));
  await page.click("#dataConsent");
  await page.waitFor("重新同意后仍展开", `document.getElementById("dataConsent")?.checked && !document.querySelector("#dataConsentBox [role=status]")`);
  assert.equal(await text(), before);
});

test("设置页：旧版同意不能收起新增条目或代替再次勾选", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const [first] = versionStamps(DATA_CONSENT_TABLE);
  await page.call(`async (key, stamp) => {
    const settings = (await chrome.storage.local.get(key))[key];
    await chrome.storage.local.set({ [key]: { ...settings, dataConsentVersion: stamp.version, dataConsentFingerprint: stamp.fingerprint } });
  }`, SETTINGS_STORAGE_KEY, first);
  await page.reload();
  await page.waitFor("列出新增内容", 'document.querySelector("#dataConsentBox details") !== null');
  const notice = await page.evaluate('document.getElementById("dataConsentBox").innerText');
  assert.ok(notice.includes(OPTIONS_ZH.consent.updated) && notice.includes("热评"));
  assert.equal(await page.evaluate('document.getElementById("dataConsent").checked'), false);
});

test("设置页：画面解释的检测按钮和模型框留有间距，窄屏时按钮整体换行", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await fill(page, "#preset", ANTHROPIC.presetId);
  await fill(page, "#aiApiKey", ANTHROPIC.key);
  await fill(page, "#aiModel", "sample-vision");
  await page.click("#dataConsent");
  await page.waitFor("已同意", 'document.getElementById("dataConsent").checked');
  await clickButton(page, "保存并获取模型列表");
  await statusStarts(page, "ai-service", "已保存，找到");
  await page.evaluate('document.querySelector("#featureModels").open = true');
  await clickButton(page, "测试识图能力", "#featureModels");
  await page.waitFor("检测结果显示在按钮下", 'document.querySelector("[data-status-at=probe]")?.dataset.tone === "ok"');
  const measure = () => page.evaluate(`(() => {
    const probe = document.querySelector("[data-status-at=probe]");
    const hint = probe.parentElement.querySelector(".field-hint").getBoundingClientRect();
    const button = probe.parentElement.querySelector("button").getBoundingClientRect();
    const input = document.querySelector("#featureModel-frame").getBoundingClientRect();
    return {
      above: Math.min(button.top, hint.top) - input.bottom,
      below: probe.getBoundingClientRect().top - button.bottom,
      gap: button.left - hint.right,
      wrap: button.top - hint.bottom,
    };
  })()`);
  for (const width of [900, 320]) {
    await page.setWidth(width);
    const layout = await measure();
    assert.ok(layout.above >= 8 && layout.below >= 8, JSON.stringify(layout));
    // 同一窗口宽度下，各平台字体能排下的字数不同。窄屏能放在一行时也要留足间距。
    assert.ok(layout.gap >= 8 || (width === 320 && layout.wrap >= 8), JSON.stringify(layout));
    assert.equal(await page.overflowsX(), false);
  }
  // 只给检测行留一个按钮的宽度，确保覆盖换行后的间距。
  await page.evaluate(`(() => {
    const row = document.querySelector("#featureModels .image-probe");
    row.style.maxWidth = row.querySelector("button").offsetWidth + "px";
  })()`);
  assert.ok((await measure()).wrap >= 8, "换行后说明和按钮不挤在一起");
});

/** 密钥框下面那行说明。 */
const KEY_HINT = `document.getElementById("aiApiKey").closest(".field").querySelector(":scope > .field-hint")?.textContent ?? ""`;

test("设置页：选服务商、填密钥、勾同意后保存，拉模型列表和测试连接对着模拟服务走通，密钥只进会话", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await fill(page, "#preset", ANTHROPIC.presetId);
  await fill(page, "#aiApiKey", ANTHROPIC.key);
  // 云端服务一定要密钥：密钥下面不提「可以留空」。
  assert.doesNotMatch(await page.evaluate(KEY_HINT), /可以留空/);
  // 没勾同意先保存：提示还差同意。勾上以后这句话跟着变，不留着「请勾选」。
  await clickButton(page, "保存");
  assert.match(await statusStarts(page, "ai-service", "已保存，但 AI 功能暂时无法使用"), /我已了解/);
  assert.equal(await page.evaluate('document.querySelector("#rememberAsk") === null'),true);
  assert.equal(await page.evaluate('document.querySelector("#aiApiKey") === null'),true);
  await page.click("#dataConsent");
  await page.waitFor("同意记下了", `document.getElementById("dataConsent").checked`);
  await page.waitFor("那句还差同意的提示换掉了", `${statusText("ai-service")} === "已保存。"`);

  // 状态行跟着点的那个控件走：拉取的结果紧挨在模型框下面，不用滚到这一节最底下找。
  // 拉取先保存过，状态行说出来；框里预填的型号不在拉到的列表里，多提醒一句。
  const prefilled = await page.evaluate(`document.getElementById("aiModel").value`);
  await clickButton(page, "保存并获取模型列表");
  assert.equal(
    await statusStarts(page, "ai-service", "已保存，找到"),
    `已保存，找到 1 个模型。列表中没有「${prefilled}」。请核对模型名称。有些服务也接受列表外的别名。`,
  );
  const fetched = await placedStatus(page, "#aiModel");
  assert.deepEqual({ at: fetched.at, inView: fetched.inView, shown: fetched.shown }, { at: "model", inView: true, shown: 1 });
  assert.ok(fetched.gap >= 0 && fetched.gap <= 16, `离模型框 ${fetched.gap} 像素`);
  // 框里预填的型号不在拉到的列表里：框右边多一个箭头，在框的边框里面；点开照样列出拉到的全部，贴在框下面、和框一样宽。
  const toggle = `button[data-model-pick="aiModel"]`;
  const modelBox = () =>
    page.evaluate(`(() => {
      const field = document.getElementById("aiModel");
      const a = field.getBoundingClientRect();
      const b = document.querySelector(${JSON.stringify(toggle)}).getBoundingClientRect();
      const list = field.parentElement.querySelector("[role=listbox]");
      const c = list?.getBoundingClientRect();
      const options = [...(list?.querySelectorAll("[role=option]") ?? [])];
      return {
        value: field.value,
        role: field.getAttribute("role"),
        expanded: field.getAttribute("aria-expanded"),
        focused: document.activeElement === field,
        toggleInside: b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom,
        toggleWidth: b.width,
        options: options.map((node) => node.textContent),
        selected: options.filter((node) => node.getAttribute("aria-selected") === "true").map((node) => node.textContent),
        active: options.find((node) => node.id === field.getAttribute("aria-activedescendant"))?.textContent ?? null,
        placed: c ? { below: c.top >= a.bottom && c.top - a.bottom <= 8, sameWidth: Math.abs(c.left - a.left) <= 1 && Math.abs(c.right - a.right) <= 1 } : null,
        oldControls: document.querySelectorAll("datalist, select.model-pick").length,
        featureToggles: document.querySelectorAll("#featureModels button[data-model-pick]").length,
        featureInputs: document.querySelectorAll("#featureModels input[data-feature]").length,
      };
    })()`);
  const closed = await modelBox();
  assert.notEqual(closed.value, ANTHROPIC.model);
  assert.deepEqual(
    { role: closed.role, expanded: closed.expanded, options: closed.options, toggleInside: closed.toggleInside, oldControls: closed.oldControls },
    { role: "combobox", expanded: "false", options: [], toggleInside: true, oldControls: 0 },
  );
  assert.ok(closed.toggleWidth > 0 && closed.toggleWidth <= 40, `下拉箭头宽 ${closed.toggleWidth} 像素`);
  assert.ok(closed.featureToggles > 0 && closed.featureToggles === closed.featureInputs, `按功能选模型的 ${closed.featureInputs} 个框里有 ${closed.featureToggles} 个带箭头`);
  await page.click(toggle);
  await page.waitFor("点箭头列出拉到的模型", `document.getElementById("aiModel").getAttribute("aria-expanded") === "true"`);
  const opened = await modelBox();
  assert.deepEqual(
    { options: opened.options, selected: opened.selected, active: opened.active, focused: opened.focused, placed: opened.placed },
    { options: [ANTHROPIC.model], selected: [], active: null, focused: true, placed: { below: true, sameWidth: true } },
  );
  assert.equal(await page.overflowsX(), false);
  // 焦点留在框里，方向键移到候选上，回车填进框里并收起。
  await page.press("ArrowDown");
  await page.waitFor("方向键停在第一个候选上", `document.getElementById("aiModel").hasAttribute("aria-activedescendant")`);
  assert.equal((await modelBox()).active, ANTHROPIC.model);
  await page.press("Enter");
  await page.waitFor("选的型号填进模型框", `document.getElementById("aiModel").value === ${JSON.stringify(ANTHROPIC.model)}`);
  assert.deepEqual((({ expanded, options }) => ({ expanded, options }))(await modelBox()), { expanded: "false", options: [] });
  // 点框也能打开，框里的型号在列表里标成已选。
  await page.click("#aiModel");
  await page.waitFor("点框打开候选", `document.getElementById("aiModel").getAttribute("aria-expanded") === "true"`);
  assert.deepEqual((await modelBox()).selected, [ANTHROPIC.model]);
  // 打的字列表里没有：候选收起，照填的名称用。
  await fill(page, "#aiModel", "sample-unlisted-model");
  await page.waitFor("没有匹配的候选时收起", `document.getElementById("aiModel").getAttribute("aria-expanded") === "false"`);
  await fill(page, "#aiModel", ANTHROPIC.model.slice(0, 4).toUpperCase());
  await page.waitFor("打字按框里的字筛，不分大小写", `document.querySelectorAll("#ai-service [role=option] mark").length === 1`);
  await page.click("#ai-service [role=option]");
  await page.waitFor("点候选填进模型框", `document.getElementById("aiModel").value === ${JSON.stringify(ANTHROPIC.model)}`);
  assert.equal(await page.overflowsX(), false);

  if(await page.evaluate('!!document.querySelector("#rememberApiKey")')){
    await page.click("#rememberApiKey");
    assert.equal(await page.evaluate('document.querySelector("#rememberApiKey").checked'),true);
    await page.click("#rememberApiKey");
  }
  await clickButton(page, "保存");
  assert.equal(await statusStarts(page, "ai-service", "已保存"), "已保存。");
  assert.equal(await page.evaluate(`document.getElementById("rememberAsk") === null`), true, "答过不用，不再问");
  assert.equal((await placedStatus(page, "#aiModel")).at, "actions");
  await clickButton(page, "保存并测试连接");
  assert.equal(await statusStarts(page, "ai-service", "默认模型"), `默认模型（${ANTHROPIC.model}）连接正常。`);
  assert.deepEqual((({ at, shown }) => ({ at, shown }))(await placedStatus(page, "#aiModel")), { at: "actions", shown: 1 });
  // 框里换成列表里有的型号以后再拉，不再提醒。
  await clickButton(page, "保存并获取模型列表");
  await page.waitFor("再拉一次只说已保存和拉到几个", `${statusText("ai-service")} === "已保存，找到 1 个模型。"`);

  const stored = await page.evaluate(`Promise.all([chrome.storage.local.get(null), chrome.storage.session.get(${JSON.stringify(API_KEY_SESSION_KEY)})])`);
  const [local, session] = stored;
  assert.equal(local[SETTINGS_STORAGE_KEY].presetId, ANTHROPIC.presetId);
  assert.equal(local[SETTINGS_STORAGE_KEY].aiModel, ANTHROPIC.model);
  assert.equal(JSON.stringify(local).includes(ANTHROPIC.key), false, "没选记住，密钥不进本机存储");
  assert.equal(session[API_KEY_SESSION_KEY]?.key, ANTHROPIC.key);

  // 重新打开设置页，表单按存着的设置填回来。
  const reopened = await open(PAGE_PATHS.options, { width: WIDTH });
  await reopened.waitFor("重新打开后表单填回来", `document.getElementById("aiModel")?.value === ${JSON.stringify(ANTHROPIC.model)}`);
  assert.equal(await reopened.evaluate(`document.getElementById("aiApiKey")`), null);
  assert.equal(await statusOf(reopened, "ai-service"), "", "密钥还在，不提示");

  // 浏览器重启以后会话里的密钥没了：再打开设置页，密钥框下面直接说要重新填，也不再摆「先选一类服务」。
  await reopened.evaluate(`chrome.storage.session.remove(${JSON.stringify(API_KEY_SESSION_KEY)}).then(() => true)`);
  const restarted = await open(PAGE_PATHS.options, { width: WIDTH });
  await restarted.waitFor("密钥框下面说要重新填", `${statusText("ai-service")}.startsWith("请填写 API 密钥。")`);
  const missing = await placedStatus(restarted, "#aiApiKey");
  assert.deepEqual({ at: missing.at, shown: missing.shown }, { at: "key", shown: 1 });
  assert.ok(missing.gap >= 0 && missing.gap <= 16, `离密钥框 ${missing.gap} 像素`);
  assert.equal(await restarted.evaluate(`[...document.querySelectorAll("#ai-service button")].some((node) => node.textContent.trim() === "国内服务")`), false);
  await fill(restarted, "#aiApiKey", ANTHROPIC.key);
  await restarted.waitFor("开始填密钥，那句话收起", `${statusText("ai-service")} === ""`);
  // 重启以后重新填好保存：答过不用，照旧不问。
  await clickButton(restarted, "保存");
  assert.equal(await statusStarts(restarted, "ai-service", "已保存"), "已保存。");
  assert.equal(await restarted.evaluate(`document.getElementById("rememberAsk") === null`), true);
});

test("设置页：只在保存前选择加密，默认不打扰，保存后不回填明文", async ({open})=>{
  const page=await freshOptions(open);
  await enable(page);
  await fill(page,"#preset",ANTHROPIC.presetId);
  await fill(page,"#aiApiKey",ANTHROPIC.key);
  assert.equal(await page.evaluate('!!document.querySelector("#rememberApiKey")?.checked'),false);
  const keyCopy = () => page.evaluate('document.querySelector("#ai-service").innerText');
  assert.match(await keyCopy(), /控制台/);
  assert.doesNotMatch(await keyCopy(), /凭据提供方/);
  await page.click("#rememberApiKey");
  assert.match(await keyCopy(), /凭据提供方.*不会删除通行密钥/);
  assert.match(await keyCopy(), /勾选并保存后/);
  assert.doesNotMatch(await keyCopy(), /点击「保存」后生效/);
  assert.equal(await page.evaluate('document.querySelector("#triage-entry .hint") === null && !!document.querySelector("#openTriage")'), true);
  await page.click("#rememberApiKey");
  assert.doesNotMatch(await keyCopy(), /凭据提供方/);
  await page.click("#dataConsent");
  await clickButton(page,"保存");
  await statusStarts(page,"ai-service","已保存");
  assert.equal(await page.evaluate('!!document.querySelector("#rememberAsk, #aiApiKey")'),false);
  assert.equal(await page.evaluate('JSON.stringify(document.body.innerText).includes('+JSON.stringify(ANTHROPIC.key)+')'),false);
  const data=await page.evaluate("chrome.storage.local.get(null)");
  assert.equal(data[API_KEY_LOCAL_KEY],undefined);
  assert.equal(JSON.stringify(data).includes(ANTHROPIC.key),false);
  assert.doesNotMatch(await keyCopy(), /控制台|找不到服务商/);
  assert.match(await keyCopy(), /重启浏览器或重新加载简幕后需重填/);
  assert.match(await keyCopy(), /密钥只发往所选服务地址/);
  await clickButton(page,"更换 API 密钥");
  await page.waitFor("输入新密钥", 'document.querySelector("#aiApiKey")?.value===""');
  assert.match(await keyCopy(), /控制台/);
});

test("设置页：阅读模式按需解释，只有关闭卡片才提示入口，费用和备份风险始终可见", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const text = (id) => page.call("(id) => document.getElementById(id).innerText", id);
  assert.doesNotMatch(await text("modes"), /播放满 1 分钟/);
  await page.click("#modes .hint-toggle");
  assert.match(await text("modes"), /播放满 1 分钟.*回到速读/);
  await page.click("#modes .hint-toggle");
  assert.doesNotMatch(await text("modes"), /播放满 1 分钟/);
  assert.doesNotMatch(await text("playback"), /工具栏/);
  await page.click("#inPageCard");
  await page.waitFor("卡片关闭后提示侧边栏入口", 'document.querySelector("#playback").innerText.includes("工具栏")');
  await page.click("#inPageCard");
  await page.waitFor("重新打开后收起提示", '!document.querySelector("#playback").innerText.includes("工具栏")');
  assert.match(await text("ai-service"), /每个待测模型.*费用/);
  assert.match(await text("learning-data"), /导出文件未加密.*备份不含评分/);
  assert.match(await text("learning-data"), /清除缓存会保留学习资料、评分和设置/);
  for (const lang of ["en", "zh-Hant", "zh"]) {
    await fill(page, "#language", lang);
    await page.waitFor("语言切换", `document.documentElement.lang === "${lang === "zh" ? "zh-CN" : lang}"`);
    await page.setWidth(320);
    assert.equal(await page.overflowsX(), false, lang);
  }
});

/** 本机的 OpenAI 兼容服务，只开 http、不要密钥。记下每个请求的地址和认证头。models 是它列出的模型。 */
async function startLocalService(models = ["local-model"], { rejectOrigin = false } = {}) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ path: req.url ?? "", authorization: req.headers.authorization ?? null, apiKey: req.headers["x-api-key"] ?? null });
    req.resume();
    req.on("end", () => {
      // 不接受浏览器扩展这个来源的本机服务：一律空着回 403。
      if (rejectOrigin) {
        res.writeHead(403);
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
      if (req.url?.endsWith("/models")) res.end(JSON.stringify({ object: "list", data: models.map((id) => ({ id, object: "model" })) }));
      else res.end(JSON.stringify({ id: "local", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: "可用" }, finish_reason: "stop" }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return {
    base: `http://127.0.0.1:${port}/v1`,
    seen,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve(undefined));
    }),
  };
}

// 自造的模型名：够多，列表要滚；有一个很长，一行放不下。按名字排好，设置页也是这个顺序。
const LONG_MODEL = "sample-vendor-with-a-long-name/sample-model-with-a-very-long-identifier-preview-extended-context";
const MANY_MODELS = [
  ...["large", "medium", "small", "tiny"].flatMap((size) => [`sample-${size}-2`, `sample-${size}-2-fast`, `sample-${size}-1`]),
  "sample-vision-2",
  "sample-reason-1",
  "other-chat-3",
  LONG_MODEL,
].sort();

test("设置页：拉到很多模型时，候选列表自己滚、长名字折行不撑出框，打字按字筛并标出命中，框靠近窗口底边时列表开在上面", async ({ open }) => {
  const local = await startLocalService(MANY_MODELS);
  try {
    const page = await freshOptions(open);
    await enable(page);
    await fill(page, "#preset", "custom");
    await page.waitFor("出现地址框", `document.getElementById("aiBaseUrl") !== null`);
    await fill(page, "#protocol", "openai");
    await fill(page, "#aiBaseUrl", local.base);
    await page.click("#dataConsent");
    await page.waitFor("同意记下了", `document.getElementById("dataConsent").checked`);
    await clickButton(page, "保存并获取模型列表");
    await statusStarts(page, "ai-service", `已保存，找到 ${MANY_MODELS.length} 个模型`);

    const list = () =>
      page.evaluate(`(() => {
        const field = document.getElementById("aiModel");
        const menu = field.parentElement.querySelector("[role=listbox]");
        if (!menu) return null;
        const a = field.getBoundingClientRect();
        const b = menu.getBoundingClientRect();
        const options = [...menu.querySelectorAll("[role=option]")];
        const active = document.getElementById(field.getAttribute("aria-activedescendant") ?? "");
        const c = active?.getBoundingClientRect();
        return {
          options: options.map((node) => node.textContent),
          marks: options.map((node) => [...node.querySelectorAll("mark")].map((mark) => mark.textContent).join("|")),
          scrolls: menu.scrollHeight > menu.clientHeight,
          insideList: options.every((node) => { const r = node.getBoundingClientRect(); return r.left >= b.left && r.right <= b.right && node.scrollWidth <= node.clientWidth; }),
          sameWidth: Math.abs(b.left - a.left) <= 1 && Math.abs(b.right - a.right) <= 1,
          side: b.top >= a.bottom ? "bottom" : b.bottom <= a.top ? "top" : "over",
          inView: b.top >= 0 && b.bottom <= innerHeight,
          active: active?.textContent ?? null,
          activeInView: c ? c.top >= b.top - 1 && c.bottom <= b.bottom + 1 : null,
        };
      })()`);
    const expanded = (wanted) => `document.getElementById("aiModel").getAttribute("aria-expanded") === "${wanted}"`;

    // 点箭头：全部列出来，列表比框高不了多少、自己滚；最长的那个名字折行，不撑出列表，页面也不出横向滚动条。
    await page.click(`button[data-model-pick="aiModel"]`);
    await page.waitFor("列出全部模型", expanded(true));
    const all = await list();
    assert.deepEqual(all.options, MANY_MODELS);
    assert.deepEqual({ scrolls: all.scrolls, insideList: all.insideList, sameWidth: all.sameWidth, side: all.side }, { scrolls: true, insideList: true, sameWidth: true, side: "bottom" });
    assert.equal(await page.overflowsX(), false);
    // 向上方向键从最后一个起，列表跟着滚到它。
    await page.press("ArrowUp");
    await page.waitFor("停在最后一个候选", `document.getElementById("aiModel").hasAttribute("aria-activedescendant")`);
    assert.deepEqual((({ active, activeInView }) => ({ active, activeInView }))(await list()), { active: MANY_MODELS.at(-1), activeInView: true });
    // 再点一次箭头收起，焦点还在框里。
    await page.click(`button[data-model-pick="aiModel"]`);
    await page.waitFor("再点箭头收起", expanded(false));
    assert.equal((await page.focused()).id, "aiModel");
    await page.press("ArrowDown");
    await page.waitFor("键盘重新打开长列表", expanded(true));
    await page.press("Tab");
    await page.waitFor("离开模型框后关闭列表，焦点不落到滚动容器", expanded(false));
    assert.equal((await page.focused()).text, "保存并获取模型列表");

    // 打字：按空白隔开的每一段筛，不分大小写，命中的字标出来；不替人选第一个，回车只收起，框里还是打的字。
    await fill(page, "#aiModel", "FAST small");
    await page.waitFor("按字筛出候选", expanded(true));
    const filtered = await list();
    assert.deepEqual({ options: filtered.options, marks: filtered.marks, active: filtered.active }, { options: ["sample-small-2-fast"], marks: ["small|fast"], active: null });
    await page.press("Enter");
    await page.waitFor("回车收起", expanded(false));
    assert.equal(await page.evaluate(`document.getElementById("aiModel").value`), "FAST small");
    // 向下方向键打开全部，停在第一个；再按一下到第二个，回车填进框里。
    await page.press("ArrowDown");
    await page.waitFor("方向键打开候选", expanded(true));
    assert.deepEqual((({ options, active }) => ({ count: options.length, active }))(await list()), { count: MANY_MODELS.length, active: MANY_MODELS[0] });
    await page.press("ArrowDown");
    await page.press("Enter");
    await page.waitFor("回车填进模型框", `document.getElementById("aiModel").value === ${JSON.stringify(MANY_MODELS[1])}`);

    // 框贴近窗口底边：列表开在上面，整个露在窗口里。
    // 这里按坐标点：page.click 会先把元素滚到窗口中间。
    const low = await page.evaluate(`(() => {
      scrollBy(0, document.getElementById("aiModel").getBoundingClientRect().bottom - innerHeight + 24);
      const r = document.querySelector('button[data-model-pick="aiModel"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await page.clickAt(low.x, low.y);
    await page.waitFor("列表开在上面", `document.getElementById("aiModel").parentElement.dataset.side === "top" && ${expanded(true)}`);
    const above = await list();
    assert.deepEqual({ side: above.side, inView: above.inView, active: above.active, activeInView: above.activeInView }, { side: "top", inView: true, active: MANY_MODELS[1], activeInView: true });
    // 点到别的控件上，列表收起。列表这时开在上面，会盖住模型框上方的控件，所以点下方的。
    await page.click("#featureModels > summary");
    await page.waitFor("焦点离开后收起", expanded(false));

    // 按功能选模型的每个框也一样带候选；标签点得到框。
    await page.evaluate(`document.querySelector("#featureModels").open = true`);
    const slot = FEATURE_MODEL_SLOTS[0].id;
    await page.click(`#featureModels button[data-model-pick="${slot}"]`);
    await page.waitFor("功能模型的候选", `document.querySelectorAll("#featureModels [role=option]").length === ${MANY_MODELS.length}`);
    assert.equal(await page.overflowsX(), false);
    await page.click(`#featureModels [role=option]:nth-child(3)`);
    await page.waitFor("选的型号填进功能模型框", `document.querySelector('[data-feature="${slot}"]').value === ${JSON.stringify(MANY_MODELS[2])}`);
    assert.equal(await page.evaluate(`document.querySelectorAll("[role=listbox]").length`), 0);
    assert.equal(await page.evaluate(`document.querySelector('label[for="featureModel-${slot}"]').textContent`), OPTIONS_ZH.ai.slots.analysis);
  } finally {
    await local.close();
  }
});

test("设置页：自定义填本机 http 地址、密钥留空，保存、拉模型列表和测试连接都发到本机，请求不带密钥", async ({ open }) => {
  const local = await startLocalService();
  try {
    const page = await freshOptions(open);
    await enable(page);
    await fill(page, "#preset", "custom");
    await page.waitFor("出现地址框", `document.getElementById("aiBaseUrl") !== null`);
    // 自定义可能是本机的服务：密钥下面说可以留空。
    assert.match(await page.evaluate(KEY_HINT), /本机的服务不需要密钥时可以留空/);
    await fill(page, "#protocol", "openai");
    await fill(page, "#aiBaseUrl", local.base);
    await page.click("#dataConsent");
    await page.waitFor("同意记下了", `document.getElementById("dataConsent").checked`);

    // 模型还没填，先保存拿到授权；提示只说缺模型，不要密钥。
    await clickButton(page, "保存");
    assert.equal(await statusStarts(page, "ai-service", "已保存"), "已保存，但 AI 功能暂时无法使用：请填写模型名称，或点击「保存并获取模型列表」后从列表中选择。");
    await clickButton(page, "保存并获取模型列表");
    assert.equal(await statusStarts(page, "ai-service", "已保存，找到"), "已保存，找到 1 个模型。请在模型框中选择一个，再点击「保存」。");
    await fill(page, "#aiModel", "local-model");
    await clickButton(page, "保存");
    await page.waitFor("模型存下", `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}]?.aiModel === "local-model")`);
    await clickButton(page, "保存并测试连接");
    assert.equal(await statusStarts(page, "ai-service", "默认模型"), "默认模型（local-model）连接正常。");

    const stored = await page.evaluate(`chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}])`);
    assert.equal(stored.aiBaseUrl, undefined);
    assert.ok(stored.protectedEndpoint?.data?.length);
    assert.ok(!JSON.stringify(stored).includes(local.base));
    await page.reload();
    await page.waitFor("地址解密回填", `document.querySelector("#aiBaseUrl")?.value===${JSON.stringify(local.base)}`);
    assert.deepEqual(local.seen.map(({ path }) => path), ["/v1/models", "/v1/chat/completions"]);
    for (const request of local.seen) assert.deepEqual([request.authorization, request.apiKey], [null, null], request.path);
  } finally {
    await local.close();
  }
});

test("设置页：选 Ollama 预设，地址和协议跟着预设走、不显示地址框，密钥留空也能保存", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await page.waitFor("服务商里有 Ollama", `document.querySelector('#preset option[value="ollama"]')?.textContent === ${JSON.stringify(OPTIONS_ZH.ai.presets.ollama)}`);
  await fill(page, "#preset", "ollama");
  await page.waitFor("选上 Ollama", `document.getElementById("preset").value === "ollama"`);
  assert.equal(await page.evaluate(`document.getElementById("aiBaseUrl") === null && document.getElementById("protocol") === null`), true);
  assert.equal(await page.evaluate(`document.getElementById("aiApiKey").value`), "");
  await page.click("#dataConsent");
  await page.waitFor("同意记下了", `document.getElementById("dataConsent").checked`);

  // 只保存、不拉模型列表也不测试连接：保存不访问本机服务。提示只说缺模型，不要密钥。
  await clickButton(page, "保存");
  assert.equal(await statusStarts(page, "ai-service", "已保存"), "已保存，但 AI 功能暂时无法使用：请填写模型名称，或点击「保存并获取模型列表」后从列表中选择。");
  const stored = await page.evaluate(`chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}])`);
  assert.deepEqual([stored.presetId, stored.protocol, stored.aiBaseUrl], ["ollama", "openai", "http://localhost:11434/v1"]);
  const session = await page.evaluate(`chrome.storage.session.get(${JSON.stringify(API_KEY_SESSION_KEY)}).then((items) => items[${JSON.stringify(API_KEY_SESSION_KEY)}]?.key ?? "")`);
  assert.equal(session, "");
});

test("设置页：本机服务回 403 时，拉模型列表和测试连接都说是来源被拒、多半不是密钥的问题", async ({ open }) => {
  const local = await startLocalService(["local-model"], { rejectOrigin: true });
  try {
    const page = await freshOptions(open);
    await enable(page);
    await fill(page, "#preset", "custom");
    await page.waitFor("出现地址框", `document.getElementById("aiBaseUrl") !== null`);
    await fill(page, "#protocol", "openai");
    await fill(page, "#aiBaseUrl", local.base);
    await fill(page, "#aiModel", "local-model");
    await page.click("#dataConsent");
    await page.waitFor("同意记下了", `document.getElementById("dataConsent").checked`);

    await clickButton(page, "保存并获取模型列表");
    await page.waitFor("拉列表报来源被拒", `${statusText("ai-service")}.includes("OLLAMA_ORIGINS")`);
    assert.match(await statusOf(page, "ai-service"), /多半不是密钥的问题/);
    await clickButton(page, "保存并测试连接");
    await page.waitFor("测试连接的提示换了一次", `${statusText("ai-service")}.startsWith("默认模型")`);
    const tested = await statusOf(page, "ai-service");
    assert.match(tested, /多半不是密钥的问题.*OLLAMA_ORIGINS/);
    assert.doesNotMatch(tested, /检查密钥/);
    assert.deepEqual(local.seen.map(({ path }) => path), ["/v1/models", "/v1/chat/completions"]);
  } finally {
    await local.close();
  }
});

test("设置页：打开时生成概览默认关；没同意时勾开关先列出说明，同意并开启后才开；停着时开关下面写明原因、点「恢复」接着做；关掉、改时长不用同意；时长写明范围，填的数被改了就地说一句", async ({ open }) => {
  const { AUTO_OVERVIEW_MINUTES } = await import("../../src/shared/settings-schema.ts");
  const page = await freshOptions(open);
  await enable(page);
  const stored = () => page.evaluate(`chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}] ?? {})`);
  assert.equal(await page.evaluate(`document.getElementById("autoOverview").checked`), false);
  assert.equal(await page.evaluate(`document.getElementById("autoOverviewMinutes").value`), "10");
  const sectionText = await page.evaluate(`document.getElementById("auto-overview").innerText`);
  assert.match(sectionText, /开关和时长设置立即生效/);
  assert.match(sectionText, /已打开.*后台标签页.*字幕.*视频信息.*首批热评.*费用/);
  assert.doesNotMatch(sectionText, /40 个/);
  await page.click("#auto-overview .hint-toggle");
  assert.match(await page.evaluate('document.getElementById("auto-overview").innerText'), /2 个视频.*10 分钟.*40 个.*不会自动翻译/);
  await page.click("#auto-overview .hint-toggle");
  assert.equal(await page.evaluate('document.getElementById("autoOverview").checked'), false);
  assert.ok(sectionText.includes(`${AUTO_OVERVIEW_MINUTES.min} 到 ${AUTO_OVERVIEW_MINUTES.max} 的整数`), "写明时长的范围");

  await page.click("#autoOverview");
  await page.waitFor("列出数据说明", `document.querySelector("#auto-overview .consent-lines") !== null`);
  const listed = await page.evaluate(`document.querySelector("#auto-overview .consent-lines").textContent`);
  const consent = await page.evaluate(`document.getElementById("dataConsentBox").innerText`);
  for (const line of [listed, consent]) {
    assert.match(line, /21 条字幕/);
    assert.match(line, /后台.*已打开.*费用/);
  }
  assert.equal(await page.evaluate(`document.getElementById("autoOverview").checked`), false, "同意之前不打开");
  assert.equal((await stored()).autoOverview, false);

  await clickButton(page, "同意并开启", "#auto-overview");
  await page.waitFor("开关打开", `document.getElementById("autoOverview").checked && document.getElementById("dataConsent").checked`);
  const on = await stored();
  assert.equal(on.autoOverview, true);
  assert.ok(on.dataConsentVersion > 0, "同意一起存下");

  // 额度用完停着：重新打开设置页，开关下面写明原因，旁边是「恢复」；点了后台恢复，这一行消失。
  const paused = { tried: [], sent: [], paused: { reason: "quota", at: Date.now() } };
  await page.evaluate(`chrome.storage.session.set(${JSON.stringify({ [AUTO_LEDGER_KEY]: paused })}).then(() => true)`);
  await page.reload();
  await page.waitFor("停着的那一行", `document.querySelector("#auto-overview .auto-paused .status")?.textContent === "API 额度用完了，「打开时生成概览」已暂停"`);
  await clickButton(page, "恢复", "#auto-overview");
  await page.waitFor("恢复以后这一行消失", `!document.querySelector("#auto-overview .auto-paused")`);
  assert.equal((await page.evaluate(`chrome.storage.session.get(${JSON.stringify(AUTO_LEDGER_KEY)})`))[AUTO_LEDGER_KEY]?.paused, undefined);

  const max = AUTO_OVERVIEW_MINUTES.max;
  const minutesNote = `document.querySelector("#auto-overview .status[role=status]").textContent`;
  await fill(page, "#autoOverviewMinutes", "99999");
  await page.waitFor("超上限存成上限", `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}]?.autoOverviewMinutes === ${max})`);
  assert.equal(await page.evaluate(`document.getElementById("autoOverviewMinutes").value`), String(max), "输入框显示存下的数");
  await page.waitFor("就地说改成了多少", `${minutesNote} === ${JSON.stringify(`最多 ${max} 分钟，已改成 ${max}。`)}`);

  await fill(page, "#autoOverviewMinutes", "25");
  await page.waitFor("时长存下", `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}]?.autoOverviewMinutes === 25)`);
  await page.waitFor("正常改一次，提示消失", `${minutesNote} === ""`);
  await page.click("#autoOverview");
  await page.waitFor("开关关掉", `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}]?.autoOverview === false)`);
  assert.equal(await page.evaluate(`document.querySelector("#auto-overview .consent-lines") === null`), true, "关掉不用同意");
  assert.equal(await page.overflowsX(), false);
});

/** 记下设置页存成文件的内容：导出时页面交给浏览器下载的那份。 */
const keepDownloads = (page) =>
  page.evaluate(`(() => {
    const original = URL.createObjectURL.bind(URL);
    window.__downloads = [];
    URL.createObjectURL = (blob) => {
      window.__downloads.push(blob);
      return original(blob);
    };
    return true;
  })()`);

/** 把一份文件交给「恢复备份」：expression 在页面里算出一个 Blob。 */
const chooseBackup = (page, expression) =>
  page.evaluate(`(async () => {
    const blob = await (${expression});
    const input = document.getElementById("backupImportInput");
    const files = new DataTransfer();
    files.items.add(new File([blob], "backup.json", { type: "application/json" }));
    input.files = files.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);

async function clearAllAndEnable(page) {
  await clickButton(page, "清除全部数据");
  await clickButton(page, "全部清除");
  await page.waitFor("清除完成，回到没启用", `document.querySelector("#learning-data .status").textContent.startsWith("已清除") && document.querySelector(".activation") !== null`);
  assert.deepEqual((await send(page, "notes.list", {})).code, "NOT_ENABLED");
  await enable(page);
}

test("设置页：删除全部笔记需要确认，取消保留笔记，确认后仍可恢复备份", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await keepDownloads(page);
  assert.ok((await send(page, "notes.save", { video: VIDEO, atSec: 31, text: "要备份的笔记" })).ok);
  const clickDataButton = async (label) => {
    await page.waitFor(label, `[...document.querySelectorAll("#learning-data button")].some(button => !button.disabled && button.textContent.trim() === ${JSON.stringify(label)})`);
    await clickButton(page, label, "#learning-data");
  };
  await clickDataButton("导出备份");
  await statusStarts(page, "learning-data", "已导出 1 条笔记");
  await clickDataButton("删除全部笔记");
  await clickDataButton("取消");
  assert.equal((await send(page, "notes.list", {})).value.notes.length, 1);

  await clickDataButton("删除全部笔记");
  await clickDataButton("确认删除");
  await statusStarts(page, "learning-data", "已删除全部笔记");
  assert.deepEqual((await send(page, "notes.list", {})).value.notes, []);
  await chooseBackup(page, `window.__downloads.at(-1)`);
  assert.match(await statusStarts(page, "learning-data", "合并完成"), /笔记新增 1 条/);
  assert.deepEqual((await send(page, "notes.list", {})).value.notes.map((note) => note.text), ["要备份的笔记"]);
});

test("设置页：清除数据的确认框同一时间只开一个；开着删除笔记再去清缓存，笔记的收回成按钮，在原处连点两下清缓存的确认也删不到笔记", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  assert.ok((await send(page, "notes.save", { video: VIDEO, atSec: 12, text: "连点也不该删掉的笔记" })).ok);
  const clickDataButton = async (label) => {
    await page.waitFor(label, `[...document.querySelectorAll("#learning-data button")].some(button => !button.disabled && button.textContent.trim() === ${JSON.stringify(label)})`);
    await clickButton(page, label, "#learning-data");
  };
  const confirmBoxes = () =>
    page.evaluate(`[...document.querySelectorAll("#learning-data .confirm")].map((node) => node.getAttribute("aria-label"))`);

  await clickDataButton("删除全部笔记");
  await page.waitFor("删除笔记的确认框", `document.querySelector('#learning-data .confirm[aria-label="删除全部笔记"]') !== null`);
  await clickDataButton("清除缓存");
  await page.waitFor("清缓存的确认框", `document.querySelector('#learning-data .confirm[aria-label="清除缓存"]') !== null`);
  assert.deepEqual(await confirmBoxes(), ["清除缓存"], "只开着一个确认框");
  const buttons = await page.evaluate(`[...document.querySelectorAll("#learning-data button")].map((button) => button.textContent.trim())`);
  assert.ok(buttons.includes("删除全部笔记"), "删除笔记的确认框收回成按钮");
  assert.ok(!buttons.includes("确认删除"), "页面上没有删除笔记的确认按钮");

  // 清缓存的确认按钮和取消按钮都叫得出来，按位置找确认那一个，在同一点连点两下。
  const box = await page.evaluate(`(() => {
    const node = document.querySelector('#learning-data .confirm[aria-label="清除缓存"] button');
    node.scrollIntoView({ block: "center" });
    const rect = node.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await page.clickAt(box.x, box.y);
  await page.clickAt(box.x, box.y);
  await statusStarts(page, "learning-data", "已清除缓存");
  await page.waitFor("清除结束，按钮可点", `[...document.querySelectorAll("#learning-data button")].every((button) => !button.disabled)`);
  assert.deepEqual((await send(page, "notes.list", {})).value.notes.map((note) => note.text), ["连点也不该删掉的笔记"]);
});

test("设置页：导出的备份清除全部数据后能再导回来", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await keepDownloads(page);
  const saved = await send(page, "notes.save", { video: VIDEO, atSec: 30, text: "页面测试写的笔记" });
  assert.equal(saved.ok, true, JSON.stringify(saved));

  await clickButton(page, "导出备份");
  await statusStarts(page, "learning-data", "已导出 1 条笔记");
  const exported = JSON.parse(await page.evaluate(`window.__downloads.at(-1).text()`));
  assert.equal(exported.kind, "jianmu-backup");
  assert.equal(exported.notes.length, 1);
  assert.equal(exported.fileCheck.counts.notes,1);
  exported.notes[0].text="不应覆盖本机";
  exported.notes[0].updatedAt+=100;
  await chooseBackup(page,JSON.stringify(JSON.stringify(exported)));
  await statusStarts(page,"learning-data","恢复失败");
  assert.equal((await send(page,"notes.list",{})).value.notes[0].text,"页面测试写的笔记");
  await clearAllAndEnable(page);
  await chooseBackup(page, `window.__downloads.at(-1)`);
  assert.match(await statusStarts(page, "learning-data", "合并完成"), /笔记新增 1 条/);
  const notes = await send(page, "notes.list", {});
  assert.deepEqual(
    notes.value.notes.map((note) => note.text),
    ["页面测试写的笔记"],
  );
});

test(
  "设置页：超过单条消息上限的备份分段传，导入、导出、清除后再导回来条数都对得上",
  async ({ open }) => {
    const page = await freshOptions(open);
    await enable(page);
    await keepDownloads(page);
    // 自己造一份九十多 MB 的备份：五十份译文，每份六百段、每段一千来字；再加两百条笔记。
    await page.call(
      `(video) => {
        const line = "这一段是页面测试造的译文，只用来把备份撑大。".repeat(48);
        const translations = Array.from({ length: 50 }, (_, index) => {
          const transcript = { video, kind: "auto", lang: "zh-CN", fingerprint: "fp-page-" + index };
          return {
            id: video + "|" + transcript.fingerprint + "|en",
            video,
            transcript,
            target: "en",
            segments: Object.fromEntries(Array.from({ length: 600 }, (_, segment) => [(segment + 1).toString(16).padStart(8, "f"), segment + " " + line])),
            derived: { basis: { source: "transcript", transcript }, gen: { feature: "rewrite", promptVersion: "1", model: "sample-model", effort: "off" } },
            updatedAt: 100,
          };
        });
        const notes = Array.from({ length: 200 }, (_, index) => ({
          id: "note_page-" + index,
          kind: "note",
          origin: "user",
          video,
          snapshot: { title: "页面测试", author: "样例" },
          atSec: index,
          text: "第 " + index + " 条笔记",
          createdAt: 1,
          updatedAt: 2,
        }));
        window.__big = new Blob([JSON.stringify({ kind: "jianmu-backup", version: 2, exportedAt: "2026-11-19T00:00:00.000Z", notes, overviews: [], qa: [], translations })]);
        return true;
      }`,
      VIDEO,
    );
    const MESSAGE_LIMIT = 64 * 1024 * 1024;
    assert.ok((await page.evaluate(`window.__big.size`)) > MESSAGE_LIMIT * 1.2, "备份要明显超过单条消息的上限");
    // 前提核对：整份放进一条消息，浏览器发不出去。
    assert.match(
      await page.evaluate(`window.__big.text().then((text) => chrome.runtime.sendMessage({ type: "build.id", req: text })).then(() => "发出去了", (error) => String(error))`),
      /exceeded maximum allowed (?:size of 64MiB|length\.)/,
    );

    await chooseBackup(page, `window.__big`);
    const first = await statusStarts(page, "learning-data", "合并完成", 120_000);
    assert.match(first, /笔记新增 200 条、更新 0 条/);
    assert.match(first, /译文和整理过的字幕新增 50 份、补上 0 份/);
    assert.doesNotMatch(first, /跳过/);

    await clickButton(page, "导出备份");
    assert.match(await statusStarts(page, "learning-data", "已导出", 120_000), /已导出 200 条笔记、0 份概览、0 条问答、50 份译文/);
    assert.ok((await page.evaluate(`window.__downloads.at(-1).size`)) > MESSAGE_LIMIT, "导出的文件也超过单条消息的上限");

    await clearAllAndEnable(page);
    await chooseBackup(page, `window.__downloads.at(-1)`);
    const restored = await statusStarts(page, "learning-data", "合并完成", 120_000);
    assert.match(restored, /笔记新增 200 条、更新 0 条/);
    assert.match(restored, /译文和整理过的字幕新增 50 份、补上 0 份/);
    const restoredNotes = new Map();
    let after;
    do {
      const reply = await send(page, "notes.list", after ? { after } : {});
      assert.equal(reply.ok, true);
      assert.equal(reply.value.notes.length, 50);
      for (const note of reply.value.notes) restoredNotes.set(note.id, note.atSec);
      after = reply.value.after;
    } while (after);
    assert.equal(restoredNotes.size, 200);
    for (let i=0; i<200; i++) assert.equal(restoredNotes.get("note_page-" + i), i);

    // 再导一次：什么都不新增。
    await chooseBackup(page, `window.__downloads.at(-1)`);
    await page.waitFor("第二次导入合并完", `(document.querySelector("#learning-data .status")?.textContent ?? "").includes("笔记新增 0 条")`, 120_000);
    assert.equal(await statusOf(page, "learning-data"), "合并完成：笔记新增 0 条、更新 0 条，概览新增 0 份、更新 0 份，问答新增 0 条。");
  },
  { timeoutMs: 300_000 },
);

test("设置页：外观一节的语言即改即存，四项是跟随浏览器、简体中文、繁體中文、English，默认跟随浏览器", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const options = await page.evaluate(`[...document.querySelectorAll("#language option")].map((node) => [node.value, node.textContent])`);
  assert.deepEqual(options, [["auto", "跟随浏览器"], ["zh", "简体中文"], ["zh-Hant", "繁體中文"], ["en", "English"]]);
  assert.equal(await page.evaluate(`document.getElementById("language").value`), "auto");
  await fill(page, "#language", "en");
  const stored = `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}].language)`;
  await page.waitFor("语言不用点保存就存下", `${stored}.then((language) => language === "en")`);
  const reopened = await open(PAGE_PATHS.options, { width: WIDTH });
  await reopened.waitFor("重新打开后填回来", `document.querySelector("#language")?.value === "en"`);
  // 繁体：存下的是 zh-Hant，<html lang> 跟着换，重新打开第一屏就按它定。
  await fill(page, "#language", "zh-Hant");
  await page.waitFor("存下繁体", `${stored}.then((language) => language === "zh-Hant")`);
  await page.waitFor("<html lang> 是 zh-Hant", `document.documentElement.lang === "zh-Hant"`);
  const again = await open(PAGE_PATHS.options, { width: WIDTH });
  await again.waitFor("重新打开后是繁体", `document.documentElement.lang === "zh-Hant" && document.querySelector("#language")?.value === "zh-Hant"`);
});

test("设置页：语言选 English 以后，标题、各节标题和按钮马上换成英文，<html lang> 是 en，重新打开第一屏就是英文；切回中文又全是中文", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const view = `({
    lang: document.documentElement.lang,
    title: document.title,
    heading: document.querySelector("h1")?.textContent,
    sections: [...document.querySelectorAll(".card > h2")].map((node) => node.textContent),
    buttons: [...document.querySelectorAll("#ai-service .actions button, #learning-data .actions button")].map((node) => node.textContent.trim()),
    languages: [...document.querySelectorAll("#language option")].map((node) => node.textContent),
  })`;
  const english = {
    lang: "en",
    title: "Jianmu settings",
    heading: "Jianmu settings",
    sections: ["AI service", "YouTube", "Summarise on open", "Skim and Study", "Video page", "Appearance", "Watch Later overview", "Saved data", "About"],
    buttons: ["Save", "Save and test connection", "Export backup", "Restore backup", "Clear cache", "Delete all notes", "Clear all data"],
    languages: ["Match browser", "简体中文", "繁體中文", "English"],
  };
  const chinese = {
    lang: "zh-CN",
    title: "简幕设置",
    heading: "简幕设置",
    sections: ["AI 服务", "YouTube", "打开时生成概览", "速读和精读", "播放页", "外观", "稍后再看速览", "学习资料", "关于"],
    buttons: ["保存", "保存并测试连接", "导出备份", "恢复备份", "清除缓存", "删除全部笔记", "清除全部数据"],
    languages: ["跟随浏览器", "简体中文", "繁體中文", "English"],
  };
  assert.deepEqual(await page.evaluate(view), chinese);

  await fill(page, "#language", "en");
  await page.waitFor("界面换成英文", `document.documentElement.lang === "en"`);
  assert.deepEqual(await page.evaluate(view), english);

  // 首帧缓存记下了英文：重新打开时一出内容就是英文，不先画一遍中文。
  const reopened = await open(PAGE_PATHS.options, { width: WIDTH });
  await reopened.waitFor("重新打开后出现标题", `document.querySelector("h1") !== null`);
  assert.equal(await reopened.evaluate(`document.querySelector("h1").textContent`), "Jianmu settings");
  await reopened.waitFor("重新打开后各节都在", `document.getElementById("preset") !== null`);
  assert.deepEqual(await reopened.evaluate(view), english);

  await fill(page, "#language", "zh");
  await page.waitFor("界面换回中文", `document.documentElement.lang === "zh-CN"`);
  assert.deepEqual(await page.evaluate(view), chinese);
  await reopened.waitFor("别的设置页跟着换回中文", `document.documentElement.lang === "zh-CN"`);
  assert.deepEqual(await reopened.evaluate(view), chinese);
});

test("设置页：语言选「繁體中文」以后，标题、各节标题和按钮马上换成繁体，<html lang> 是 zh-Hant、字体换成繁体那组，重新打开第一屏就是繁体；切回简体又全是简体", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const view = `({
    lang: document.documentElement.lang,
    title: document.title,
    heading: document.querySelector("h1")?.textContent,
    sections: [...document.querySelectorAll(".card > h2")].map((node) => node.textContent),
    buttons: [...document.querySelectorAll("#ai-service .actions button, #learning-data .actions button")].map((node) => node.textContent.trim()),
    languages: [...document.querySelectorAll("#language option")].map((node) => node.textContent),
  })`;
  const traditional = {
    lang: "zh-Hant",
    title: "簡幕設定",
    heading: "簡幕設定",
    sections: ["AI 服務", "YouTube", "開啟時產生概覽", "速讀和精讀", "播放頁", "外觀", "稍後再看速覽", "學習資料", "關於"],
    buttons: ["儲存", "儲存並測試連線", "匯出備份", "還原備份", "清除快取", "刪除全部筆記", "清除全部資料"],
    languages: ["跟隨瀏覽器", "简体中文", "繁體中文", "English"],
  };
  const chinese = {
    lang: "zh-CN",
    title: "简幕设置",
    heading: "简幕设置",
    sections: ["AI 服务", "YouTube", "打开时生成概览", "速读和精读", "播放页", "外观", "稍后再看速览", "学习资料", "关于"],
    buttons: ["保存", "保存并测试连接", "导出备份", "恢复备份", "清除缓存", "删除全部笔记", "清除全部数据"],
    languages: ["跟随浏览器", "简体中文", "繁體中文", "English"],
  };
  const fontSans = `getComputedStyle(document.documentElement).getPropertyValue("--font-sans")`;
  assert.deepEqual(await page.evaluate(view), chinese);
  assert.match(await page.evaluate(fontSans), /PingFang SC/);

  await fill(page, "#language", "zh-Hant");
  await page.waitFor("界面换成繁体", `document.documentElement.lang === "zh-Hant"`);
  assert.deepEqual(await page.evaluate(view), traditional);
  const sans = await page.evaluate(fontSans);
  assert.match(sans, /PingFang TC/);
  assert.doesNotMatch(sans, /PingFang SC/);

  // 首帧缓存记下了繁体：重新打开时一出内容就是繁体，不先画一遍简体。
  const reopened = await open(PAGE_PATHS.options, { width: WIDTH });
  await reopened.waitFor("重新打开后出现标题", `document.querySelector("h1") !== null`);
  assert.equal(await reopened.evaluate(`document.querySelector("h1").textContent`), traditional.heading);
  await reopened.waitFor("重新打开后各节都在", `document.getElementById("preset") !== null`);
  assert.deepEqual(await reopened.evaluate(view), traditional);

  await fill(page, "#language", "zh");
  await page.waitFor("界面换回简体", `document.documentElement.lang === "zh-CN"`);
  assert.deepEqual(await page.evaluate(view), chinese);
  await reopened.waitFor("别的设置页跟着换回简体", `document.documentElement.lang === "zh-CN"`);
  assert.deepEqual(await reopened.evaluate(view), chinese);
});

test("设置页：繁体下数据说明的条目、勾选框、校验提示和测试连接的结果都是繁体，打开时生成概览列出的说明也是繁体；整页可见文字里没有简体专用字，语言下拉里的「简体中文」除外", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await fill(page, "#language", "zh-Hant");
  await page.waitFor("界面换成繁体", `document.documentElement.lang === "zh-Hant"`);
  const simplified = (text) => charsIn(text.replaceAll("简体中文", ""), SIMPLIFIED_ONLY);

  const consent = await page.evaluate(`document.getElementById("dataConsentBox").innerText`);
  assert.deepEqual(simplified(consent), [], consent);
  assert.ok(consent.includes(DATA_CONSENT_HANT_FIRST), consent);
  assert.ok(consent.includes(OPTIONS_HANT.consent.agree), consent);

  await fill(page, "#preset", "custom");
  await page.waitFor("出现地址框", `document.getElementById("aiBaseUrl") !== null`);
  await fill(page, "#aiBaseUrl", "http://service.example/v1");
  await clickButton(page, "儲存");
  const badAddress = await statusStarts(page, "ai-service", "API 網址");
  assert.deepEqual(simplified(badAddress), [], badAddress);
  await fill(page, "#preset", ANTHROPIC.presetId);
  await fill(page, "#aiApiKey", ANTHROPIC.key);
  await clickButton(page, "儲存");
  const notReady = await statusStarts(page, "ai-service", "已儲存，但");
  assert.ok(notReady.includes(dataConsentErrorText("zh-Hant")), notReady);

  await page.click("#autoOverview");
  await page.waitFor("列出数据说明", `document.querySelector("#auto-overview .consent-lines") !== null`);
  const listed = await page.evaluate(`document.querySelector("#auto-overview .consent-lines").innerText`);
  assert.deepEqual(simplified(listed), [], listed);
  assert.ok(listed.includes(DATA_CONSENT_HANT_FIRST), listed);
  for (const line of [listed, consent]) {
    for (const word of ["21 條字幕", "背景", "已開啟", "費用"]) assert.ok(line.includes(word), word);
  }

  // 测试连接（放在整页检查之前，状态行也算在整页里）：状态行用繁体，不重复显示测试用的回覆。
  await page.click("#dataConsent");
  await clickButton(page, "儲存");
  assert.equal(await statusStarts(page, "ai-service", OPTIONS_HANT.status.saved), OPTIONS_HANT.status.saved);
  await clickButton(page, OPTIONS_HANT.ai.test);
  // 这里没选型号，用的是服务商预设的默认型号。
  const connected = await statusStarts(page, "ai-service", OPTIONS_HANT.ai.defaultModel);
  assert.match(connected, /^預設模型（[^）]+）連線正常。$/);
  assert.deepEqual(simplified(connected), [], connected);

  const visible = await page.evaluate(`document.body.innerText`);
  const leftover = visible.split("\n").filter((line) => simplified(line).length > 0);
  assert.deepEqual(leftover, []);
});

test("设置页：三套主题用相同的章节样张，窄窗口单列显示，点预览也能切换", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await page.setReducedMotion(true);
  for (const language of ["zh", "zh-Hant", "en"]) {
    await fill(page, "#language", language);
    await page.waitFor("界面换了语言", `document.documentElement.lang.startsWith(${JSON.stringify(language)})`);
    for (const width of [WIDTH, 600, 320]) {
      await page.setWidth(width);
      const cards = await page.evaluate(`[...document.querySelectorAll(".theme-option")].map((card) => {
        const { width, height, top } = card.getBoundingClientRect();
        const thumbnail = card.querySelector(".theme-swatch");
        const text = card.querySelector(".theme-text").getBoundingClientRect();
        const sample = thumbnail.getBoundingClientRect();
        return { top, height, hidden: thumbnail.getAttribute("aria-hidden"), labels: [...thumbnail.querySelectorAll("span")].map(s => s.textContent),
          fits: card.scrollWidth <= width && text.width > 0 && sample.width > 0 && (text.left >= sample.right || text.top >= sample.bottom) };
      })`);
      assert.equal(cards.length, 3);
      assert.equal(new Set(cards.map((card) => card.top)).size, width <= 600 ? 3 : 1);
      if (width > 600) assert.equal(new Set(cards.map((card) => card.height)).size, 1);
      for (const card of cards) {
        assert.deepEqual(card.labels, ["0:00", "1:30"]);
        assert.equal(card.hidden, "true");
        assert.ok(card.fits, `${language} ${width}：${JSON.stringify(cards)}`);
      }
    }
  }
  for (const id of ["timecode", "band", "marker"]) {
    await page.click(`[data-theme="${id}"] .theme-swatch`);
    await page.waitFor("整页切换到所选主题", `document.documentElement.dataset.accentTheme === "${id}" && document.querySelector('[name="accentTheme"]:checked')?.value === "${id}"`);
  }
  await fill(page, "#language", "zh");
  await page.waitFor("恢复中文", `document.documentElement.lang === "zh-CN"`);
});

test("设置页：English 下数据说明的条目、勾选框和校验提示都是英文，打开时生成概览列出的说明也是英文；整页可见文字里没有汉字，语言下拉里的「简体中文」「繁體中文」除外", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  await fill(page, "#language", "en");
  await page.waitFor("界面换成英文", `document.documentElement.lang === "en"`);
  const han = /[㐀-鿿！-～「」、。]/;

  // 数据说明：标题、条目和勾选框。
  const consent = await page.evaluate(`document.getElementById("dataConsentBox").innerText`);
  assert.doesNotMatch(consent, han, consent);
  assert.ok(consent.includes(DATA_CONSENT_EN_FIRST), consent);
  assert.ok(consent.includes(OPTIONS_EN.consent.agree), consent);

  // 校验提示：地址不对时保存不了，没同意时存好了也说还差同意。
  await fill(page, "#preset", "custom");
  await page.waitFor("出现地址框", `document.getElementById("aiBaseUrl") !== null`);
  await fill(page, "#aiBaseUrl", "http://service.example/v1");
  await clickButton(page, "Save");
  assert.equal(await statusStarts(page, "ai-service", "The API address"), "The API address must start with https://. Only local addresses (localhost, 127.0.0.1) can use http://.");
  await fill(page, "#preset", ANTHROPIC.presetId);
  await fill(page, "#aiApiKey", ANTHROPIC.key);
  await clickButton(page, "Save");
  const notReady = await statusStarts(page, "ai-service", "Saved, but");
  assert.ok(notReady.includes(dataConsentErrorText("en")), notReady);

  // 打开时生成概览：没同意时勾开关，就地列出的说明是英文。
  await page.click("#autoOverview");
  await page.waitFor("列出数据说明", `document.querySelector("#auto-overview .consent-lines") !== null`);
  const listed = await page.evaluate(`document.querySelector("#auto-overview .consent-lines").innerText`);
  assert.doesNotMatch(listed, han, listed);
  assert.ok(listed.includes(DATA_CONSENT_EN_FIRST), listed);
  for (const line of [listed, consent]) {
    for (const word of ["21 subtitle", "Background", "already open", "charges"]) assert.ok(line.includes(word), word);
  }

  // 测试连接（放在整页检查之前，状态行也算在整页里）：状态行用英文，不重复显示测试用的回复。
  await page.click("#dataConsent");
  await clickButton(page, "Save");
  assert.equal(await statusStarts(page, "ai-service", "Saved"), "Saved.");
  await clickButton(page, "Save and test connection");
  // 这里没选型号，用的是服务商预设的默认型号。
  assert.match(await statusStarts(page, "ai-service", "Default model"), /^Default model \([^)]+\) is connected\.$/);

  // 整页：语言下拉里「简体中文」「繁體中文」两项用自己的语言写，别处不该有汉字。
  const visible = await page.evaluate(`document.body.innerText`);
  const leftover = visible.replaceAll("简体中文", "").replaceAll("繁體中文", "").split("\n").filter((line) => han.test(line));
  assert.deepEqual(leftover, []);
});

test("设置页：简体下测试连接的结果是简体；整页可见文字里没有繁体专用字，也没有整行英文，语言下拉里的「繁體中文」「English」、YouTube 和服务商的名字除外", async ({ open, extensionDir }) => {
  const page = await freshOptions(open);
  await enable(page);
  await fill(page, "#language", "zh");
  await page.waitFor("界面是简体", `document.documentElement.lang === "zh-CN"`);

  await fill(page, "#preset", ANTHROPIC.presetId);
  await fill(page, "#aiApiKey", ANTHROPIC.key);
  await page.click("#dataConsent");
  await page.waitFor("同意记下了", `document.getElementById("dataConsent").checked`);
  await clickButton(page, "保存");
  assert.equal(await statusStarts(page, "ai-service", OPTIONS_ZH.status.saved), OPTIONS_ZH.status.saved);
  await clickButton(page, OPTIONS_ZH.ai.test);
  // 这里没选型号，用的是服务商预设的默认型号。
  assert.match(await statusStarts(page, "ai-service", OPTIONS_ZH.ai.defaultModel), /^默认模型（[^）]+）连接正常。$/);

  const visible = await page.evaluate(`document.body.innerText`);
  const lines = visible.split("\n").map((line) => line.trim()).filter(Boolean);
  assert.deepEqual(lines.filter((line) => line !== "繁體中文" && charsIn(line, TRADITIONAL_ONLY).length > 0), []);
  // 整行都是英文的只许是专名：语言下拉里的 English、YouTube 一节的标题、服务商的名字。
  // 「关于」一节的构建标识是十六进制，里面碰巧连着两个字母也不算英文：它随源码变，不排除的话这条时过时不过。
  const build = readFileSync(join(extensionDir, BUILD_ID_FILE), "utf8").trim();
  const names = new Set(["English", "YouTube", build, ...Object.values(OPTIONS_ZH.ai.presets)]);
  assert.deepEqual(lines.filter((line) => /[A-Za-z]{2,}/.test(line) && !/\p{Script=Han}/u.test(line) && !names.has(line)), []);
});

// 只看几何关系，不看字体：2 倍及以上的屏上框高是整像素时，文字行上下留的空也是整像素，文字才跟边框一起对齐到像素；
// 别的情况行高照旧。页面测试的浏览器是 1 倍屏，在那里核对的是行高没变。
test("设置页：三档字号下输入框和下拉框都是 2rem 高；2 倍屏上 2rem 是整像素时文字行上下留的空是整像素，别的情况行高照旧", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  // 推理强度和概览分块默认收着：展开了，里面的下拉也一起量。
  await page.evaluate(`document.getElementById("advanced").open = true`);
  const problems = [];
  for (const uiFontScale of UI_FONT_SCALES) {
    await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale });
    const boxes = await page.evaluate(`(() => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const rounds = CSS.supports("line-height", "round(1px, 1px)") && CSS.supports("line-height", "rem(1px, 1px)") && matchMedia("(min-resolution: 2dppx)").matches;
      return [...document.querySelectorAll("select.input, input.input")].filter((node) => node.getClientRects().length > 0 && !node.closest("details:not([open])")).map((node) => {
        const style = getComputedStyle(node);
        const height = node.getBoundingClientRect().height;
        const inner = height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth);
        // 旧版的原生下拉框即使明确写入行高也只回 normal。用同一浏览器的空白下拉框核实后，单独检查可用的文字空间。
        if (node instanceof HTMLSelectElement && style.lineHeight === "normal") {
          const probe = document.createElement("select");
          probe.style.cssText = "position:fixed;visibility:hidden;line-height:24px";
          document.body.append(probe);
          const native = getComputedStyle(probe).lineHeight;
          probe.remove();
          return { id: node.id, height, rem, native, inner, snug: parseFloat(style.fontSize) * 1.5 };
        }
        const lineHeight = parseFloat(style.lineHeight);
        return { id: node.id, height, rem, rounds, lineHeight, snug: parseFloat(style.fontSize) * 1.5, gap: (inner - lineHeight) / 2 };
      });
    })()`);
    assert.ok(boxes.length >= 10, `${uiFontScale}%：只找到 ${boxes.length} 个输入框和下拉框`);
    for (const box of boxes) {
      const label = `${uiFontScale}% ${JSON.stringify(box)}`;
      // 布局按 1/64 像素取整，留一点余量。
      if (Math.abs(box.height - 2 * box.rem) > 0.02) problems.push(`${label}：高度不是 2rem`);
      const snaps = box.rounds && Math.abs(2 * box.rem - Math.round(2 * box.rem)) < 0.001;
      if (box.native !== undefined) {
        if (box.native !== "normal" || box.inner < box.snug) problems.push(`${label}：原生下拉框行高异常或文字空间不足`);
        continue;
      }
      if (snaps && Math.abs(box.gap - Math.round(box.gap)) > 0.02) problems.push(`${label}：文字行上下留的空不是整像素`);
      if (!snaps && Math.abs(box.lineHeight - box.snug) > 0.02) problems.push(`${label}：行高变了`);
    }
  }
  assert.deepEqual(problems, []);
});

test("设置页：推理强度新安装全关；每项功能单独选，改了不用点保存就存下，实际档位和选的不一样时旁边标出，重新打开照旧；概览分块也是改了就存", async ({ open }) => {
  const page = await freshOptions(open);
  await enable(page);
  const efforts = () => page.evaluate(`Object.fromEntries([...document.querySelectorAll("[data-effort]")].map((node) => [node.dataset.effort, node.value]))`);
  const noteOf = (feature) => page.evaluate(`document.querySelector('[data-effort-note="${feature}"]')?.textContent ?? ""`);
  const initial = await efforts();
  assert.deepEqual(Object.keys(initial), FEATURE_MODEL_SLOTS.map(({ id }) => id), "每项用到模型的功能一行");
  assert.ok(Object.values(initial).every((value) => value === "off"), JSON.stringify(initial));
  assert.match(await page.evaluate(`document.getElementById("featureEfforts").textContent`), /耗时和费用可能越高/);
  // 两项收在一个折叠里：都是默认值时收着，标题写明里面是什么。
  assert.deepEqual(
    await page.evaluate(`(() => { const fold = document.getElementById("advanced"); return [fold.open, fold.querySelector("summary").textContent, fold.contains(document.getElementById("featureEfforts")), fold.contains(document.getElementById("analysisChunkMode"))]; })()`),
    [false, "高级（推理强度、概览分块）", true, true],
  );
  // 推理强度和概览分块不归「保存」管，排在那个按钮后面。
  const afterSave = await page.evaluate(`(() => {
    const save = [...document.querySelectorAll("#ai-service button")].find((node) => node.textContent.trim() === "保存");
    const follows = (id) => Boolean(save.compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_FOLLOWING);
    return [follows("featureEfforts"), follows("analysisChunkMode"), follows("dataConsent")];
  })()`);
  assert.deepEqual(afterSave, [true, true, false]);

  await fill(page, "#preset", ANTHROPIC.presetId);
  await fill(page, "#aiApiKey", ANTHROPIC.key);
  await fill(page, "#aiModel", "claude-sonnet-5-5");
  await page.evaluate(`document.querySelector("#featureModels").open = true`);
  await fill(page, '[data-feature="notes"]', "claude-haiku-4-5");
  await page.waitFor("改了模型还没保存时先不标", `document.getElementById("featureEfforts").textContent.includes("保存后才会标出实际档位")`);
  await clickButton(page, "保存");
  await statusStarts(page, "ai-service", "已保存");

  // 连着改两项，都不点「保存」：改了就存下，后改的不把先改的盖掉。
  await fill(page, '[data-effort="qa"]', "high");
  await fill(page, '[data-effort="notes"]', "high");
  const stored = (field) => `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => items[${JSON.stringify(SETTINGS_STORAGE_KEY)}].${field})`;
  await page.waitFor("档位不用点保存就存下", `${stored("featureEfforts")}.then((efforts) => efforts.qa === "high" && efforts.notes === "high")`);
  assert.deepEqual(await page.evaluate(stored("featureEfforts")), { ...initial, qa: "high", notes: "high" });
  await page.waitFor("笔记润色标出实际档位", `document.querySelector('[data-effort-note="notes"]') !== null`);
  assert.equal(await noteOf("notes"), "这个模型不支持调整推理强度，将使用「关」");
  assert.equal(await noteOf("qa"), "", "做得到的档位不标");
  assert.match(await page.evaluate(`document.getElementById("featureEfforts").textContent`), /更改立即生效/);

  await fill(page, "#analysisChunkMode", "short");
  await page.waitFor("概览分块不用点保存就存下", `${stored("analysisChunkMode")}.then((mode) => mode === "short")`);

  const reopened = await open(PAGE_PATHS.options, { width: WIDTH });
  await reopened.waitFor(
    "重新打开后档位和分块填回来、照样标出",
    `document.querySelector('[data-effort="qa"]')?.value === "high" && document.querySelector('[data-effort-note="notes"]') !== null && document.querySelector("#analysisChunkMode")?.value === "short"`,
  );
  assert.equal(await reopened.evaluate(`document.getElementById("advanced").open`), true, "有一项不是默认值，重新打开时展开着");
  assert.equal(await reopened.overflowsX(), false);
});

test("设置页：49,999 段加两段时，保留已存内容并明确报告最后一段没有恢复",async({open})=>{
  const page=await freshOptions(open);
  await enable(page);
  await keepDownloads(page);
  await page.call(`video=>{
    const transcript={video,kind:"human",lang:"en",fingerprint:"limit-test"};
    window.limitFile=segments=>new Blob([JSON.stringify({kind:"jianmu-backup",version:2,translations:[{
      id:video+"|limit-test|en",target:"en",video,transcript,segments,updatedAt:1,derived:{basis:{source:"legacy-unknown"}}
    }]})]);
    return true;
  }`,VIDEO);
  await chooseBackup(page,'limitFile(Object.fromEntries(Array.from({length:49999},(_,i)=>[i.toString(16).padStart(16,"0"),"original"])))');
  await page.waitFor("首份恢复完成",`${statusText("learning-data")}.includes("字幕新增 1 份")`,60000);
  await chooseBackup(page,'limitFile({aaaaaaaa:"first",bbbbbbbb:"second"})');
  await page.waitFor("提示未合入一段",`${statusText("learning-data")}.includes("有 1 段译文")`,60000);
  await clickButton(page,"导出备份");
  await statusStarts(page,"learning-data","已导出",60000);
  assert.deepEqual(await page.evaluate(`window.__downloads.at(-1).text().then(text=>{
    const s=JSON.parse(text).translations[0].segments;
    return [Object.keys(s).length,s["0000000000000000"],s.aaaaaaaa,Object.hasOwn(s,"bbbbbbbb")];
  })`),[50000,"original","first",false]);
},{timeoutMs:120000});
