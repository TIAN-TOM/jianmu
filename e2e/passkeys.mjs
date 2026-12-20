// 真实发行 UI + DevTools 虚拟认证器。模拟验证可重复，不能替代系统凭据跨 Chrome 重启的人工验收。
import "../scripts/lib/release-globals.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { launchChrome, prepareExtension } from "./browser.mjs";
import { ANTHROPIC, VIDEOS } from "./fixtures.mjs";
import { startMockServer, watchPage, PROBE } from "./mock-server.mjs";
import { API_KEY_SESSION_KEY, VAULT_KEY, API_KEY_LOCAL_KEY, SETTINGS_STORAGE_KEY } from "../src/shared/names.ts";

const work = mkdtempSync(join(tmpdir(), "jianmu-key-test-"));
const extensionDir = join(work, "extension");
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
prepareExtension({ zip: join("dist", "jianmu-" + version + ".zip"), dir: extensionDir, origins: [ANTHROPIC.origin] });
const mock = await startMockServer({ dir: work });
const browser = launchChrome({ executable: process.env.CHROME_PATH, profileDir: join(work, "profile"), hostRules: mock.hostRules, extensionDir });
const send = browser.cdp.send;
async function until(label, f) {
  const end = Date.now() + 12000;
  do {
    const v = await f();
    if (v) return v;
    await sleep(80);
  } while (Date.now() < end);
  throw new Error(label);
}
const attach = async (targetId) => (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
const open = async (url) => attach((await send("Target.createTarget", { url })).targetId);
async function read(s, expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, s);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description);
  return r.result.value;
}
const click = async (s, name) =>
  until(name, () =>
    read(
      s,
      `(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.innerText.trim()===${JSON.stringify(name)}&&e.offsetWidth&&!e.disabled);if(!b)return false;b.click();return true})()`,
    ),
  );
const has = (s, label) => until(label, () => read(s, `document.body?.innerText.includes(${JSON.stringify(label)})`));
const fill = async (s, id, v) =>
  read(
    s,
    `(()=>{let e=document.getElementById("${id}"); e.value=${JSON.stringify(v)};e.dispatchEvent(new Event("input",{bubbles:true}));e.dispatchEvent(new Event("change",{bubbles:true}))})()`,
  );
let opt, panel;
try {
  const { id } = await browser.loadExtension();
  const base = "chrome-extension://" + id + "/pages/";
  opt = await open(base + "options.html");
  await has(opt, "启用简幕");
  await click(opt, "启用简幕");
  await has(opt, "AI 服务");
  await fill(opt, "preset", ANTHROPIC.presetId);
  await fill(opt, "aiApiKey", ANTHROPIC.key);
  await fill(opt, "aiModel", ANTHROPIC.model);
  await read(opt, 'document.getElementById("dataConsent").click()');
  await until("consent", () => read(opt, `chrome.storage.local.get("${SETTINGS_STORAGE_KEY}").then(r=>r["${SETTINGS_STORAGE_KEY}"].dataConsentVersion>0)`));
  const verifyDisk = async (encrypted) => {
    const local = await read(opt, "chrome.storage.local.get(null)");
    assert.equal(JSON.stringify(local).includes(ANTHROPIC.key), false);
    assert.equal(local[API_KEY_LOCAL_KEY], undefined);
    assert.equal(!!local[VAULT_KEY], encrypted);
  };
  const inSession = () => read(opt, `chrome.storage.session.get("${API_KEY_SESSION_KEY}").then(r=>!!r["${API_KEY_SESSION_KEY}"])`);
  const available = await read(opt, '!!document.getElementById("rememberApiKey")');
  console.log("Chrome", (await send("Browser.getVersion")).product, "encrypted option", available);
  if (!available) {
    await click(opt, "保存");
    await has(opt, "仅本次会话使用");
    await verifyDisk(false);
    assert.ok(await inSession());
    console.log("✓ 访问限制或认证不可用，仍可保存会话密钥");
  } else {
    await send("WebAuthn.enable", { enableUI: false }, opt);
    const create = async (hasPrf) =>
      send(
        "WebAuthn.addVirtualAuthenticator",
        {
          options: {
            protocol: "ctap2",
            ctap2Version: "ctap2_1",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            hasPrf,
            automaticPresenceSimulation: true,
          },
        },
        opt,
      );
    const unsupported = await create(false);
    await read(opt, `(() => {
      const get = navigator.credentials.get.bind(navigator.credentials);
      globalThis.assertionCount = 0;
      navigator.credentials.get = (...args) => { globalThis.assertionCount++; return get(...args); };
    })()`);
    await read(opt, 'document.getElementById("rememberApiKey").click()');
    await click(opt, "保存");
    await has(opt, "未能加密保存");
    assert.equal(await read(opt, "globalThis.assertionCount"), 0, "不支持 PRF 时不能再次请求验证");
    assert.match(await read(opt, "document.body.innerText"), /密码管理器.*Jianmu [a-f0-9]{8}/);
    await verifyDisk(false);
    assert.equal(await inSession(), false);
    console.log("✓ 无 PRF 时拒绝保存，未降级为明文");
    await send("WebAuthn.removeVirtualAuthenticator", unsupported, opt);
    await create(true);
    await click(opt, "保存");
    await has(opt, "立即锁定");
    await verifyDisk(true);
    assert.ok(await inSession());
    assert.equal(await read(opt, '!!document.querySelector("#aiApiKey")'), false);
    console.log("✓ 通过系统接口创建凭据，密文回读，表单没有回填");
    await click(opt, "立即锁定");
    await has(opt, "解锁 API 密钥");
    assert.equal(await inSession(), false);
    const config = () => read(opt, 'chrome.runtime.sendMessage({type:"config.check",req:{}}).then(r=>r.value)');
    assert.equal((await config()).missing, "locked");
    await click(opt, "解锁 API 密钥");
    await has(opt, "立即锁定");
    assert.ok(await inSession());
    assert.equal((await config()).ready, true);
    console.log("✓ 在真实设置页面手动锁定和重新解锁，后台同步恢复");
    await read(opt, "chrome.tabs.getCurrent().then(t=>chrome.sidePanel.open({windowId:t.windowId}))");
    panel = await attach(await until("panel", async () => (await send("Target.getTargets")).targetInfos.find((t) => t.url === base + "sidepanel.html")?.targetId));
    const video = await open(PROBE.login);
    await until("login", () => read(video, 'document.title==="login"'));
    await send("Page.navigate", { url: watchPage(Object.keys(VIDEOS)[0]) }, video);
    await has(panel, "生成概览");
    await click(opt, "立即锁定");
    await has(panel, "解锁并生成概览");
    assert.equal(await inSession(), false);
    // CDP 的虚拟凭据不能在不同页面间复制 PRF 秘密。在同一侧边栏的受信子页面里更换凭据。
    await send("WebAuthn.enable", { enableUI: false }, panel);
    await send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          ctap2Version: "ctap2_1",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          hasPrf: true,
          automaticPresenceSimulation: true,
        },
      },
      panel,
    );
    await send("Page.bringToFront", {}, opt);
    await click(opt, "解锁 API 密钥");
    await has(opt, "立即锁定");
    await send("Page.bringToFront", {}, video);
    await until("enabled", () => read(panel, '[...document.querySelectorAll("button")].some(e=>e.innerText.trim()==="生成概览"&&!e.disabled)'));
    await read(panel, '(()=>{const frame=document.createElement("iframe");frame.id="test-options";frame.src="options.html";document.body.append(frame)})()');
    const optionsInPanel = (expr) => read(panel, '(()=>{const root=document.getElementById("test-options").contentDocument;' + expr + "})()");
    await until("credential actions", () => optionsInPanel('return root?.body?.textContent.includes("更换通行密钥")'));
    const select = (label) =>
      optionsInPanel('const button=[...root.querySelectorAll("button")].find(e=>e.textContent.trim()===' + JSON.stringify(label) + ");button.click()");
    const rev = () => read(panel, 'chrome.storage.local.get("jianmu_settings_revision").then(d=>d.jianmu_settings_revision)');
    const old = await rev();
    await optionsInPanel('root.querySelectorAll("details").forEach(d=>d.open=true)');
    await select("更换通行密钥");
    await until("rotated", async () => (await rev()) !== old);
    await sleep(350);
    await select("立即锁定");
    await has(panel, "解锁并生成概览");
    await read(panel, 'document.getElementById("test-options").remove()');
    await click(panel, "解锁并生成概览");
    await has(panel, "模拟服务写的核心结论");
    assert.ok(await inSession());
    console.log("✓ 更换通行密钥后真实侧边栏直接解锁并生成概览");
    await has(opt, "立即锁定");
    await click(opt, "立即锁定");
    await until("locked notice", () => read(panel, '!!document.querySelector(".notice[data-id=locked]")'));
    assert.equal((await config()).missing, "locked");
    await until("previous actions gone", () => read(panel, '!document.querySelector(".overview-actions")?.innerText.includes("重新生成")'));
    await read(panel, '(()=>{const e=document.querySelector(".ask-entry input"); e.value="这个视频讲了什么";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await until("发送入口", () => read(panel, '!!document.querySelector(".ask-send")'));
    await read(panel, 'document.querySelector(".ask-send").click()');
    await click(panel, "解锁并提问");
    await has(panel, "模拟服务的回答");
    console.log("✓ 侧边栏保留锁定时输入的问题，解锁后提问并显示引用");
    await send("Page.bringToFront", {}, opt);
    await has(opt, "立即锁定");
    await click(opt, "清除密钥");
    await click(opt, "删除密钥");
    await has(opt, "已删除保存的 API 密钥");
    await verifyDisk(false);
    assert.equal(await inSession(), false);
    console.log("✓ 删除后会话和本机均无凭据");
  }
} catch (e) {
  for (const s of [opt, panel].filter(Boolean)) console.log(await read(s, "document.body.innerText.slice(0,550)").catch(() => null));
  throw e;
} finally {
  await send("Browser.close").catch(() => {});
  mock.close();
  if (browser.child.exitCode === null) await Promise.race([new Promise((resolve) => browser.child.once("exit", resolve)), sleep(1500)]);
  if (browser.child.exitCode === null) browser.child.kill();
  rmSync(work, { recursive: true, force: true });
}
