// 用发行包、离线站点和一次性浏览器资料复现存储故障。不要在产品中增加测试消息。
import "../scripts/lib/release-globals.mjs";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { launchChrome, prepareExtension } from "./browser.mjs";
import { startMockServer, watchPage } from "./mock-server.mjs";
import { FIRST_VERSION_STORES } from "../src/platform/idb.ts";
import { ratingSubject } from "../src/core/ratings.ts";
import { storedSettings } from "./settings.mjs";
import { VIDEOS } from "./fixtures.mjs";

const args = process.argv.slice(2);
const damagedSource = args[0] === "--damaged-source";
const previous = args[0] === "--from" ? args[1] : undefined;
if (args.length && !(damagedSource && args.length === 1) && !(previous && args.length === 2)) {
  throw Error("用法：node e2e/study-recovery.mjs [--damaged-source | --from <0.1.0.zip>]");
}
const currentZip = "dist/jianmu-" + JSON.parse(readFileSync("package.json", "utf8")).version + ".zip";
const root = mkdtempSync(join(tmpdir(), "study-recovery-"));
const extensionDir = join(root, "extension");
prepareExtension({ zip: previous || currentZip, dir: extensionDir });
const mock = await startMockServer({ dir: root });
const launch = (extensionDir) => launchChrome({
  executable: process.env.CHROME_PATH,
  profileDir: join(root, "profile"),
  hostRules: mock.hostRules,
  extensionDir,
  loadOnStartup: Boolean(previous),
});
let browser = launch(extensionDir);
const send = (...args) => browser.cdp.send(...args);
async function closeBrowser() {
  const { child } = browser;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const end = once(child, "exit");
  await send("Browser.close").catch(() => child.kill("SIGKILL"));
  await end;
}
const [firstVideo] = Object.keys(VIDEOS);
const video = "bilibili:" + firstVideo + ":p1";
const note = {
  id: "note_1",
  video,
  kind: "note",
  origin: "user",
  text: "private",
  atSec: 6,
  createdAt: 1,
  updatedAt: 1,
  snapshot: { title: "sample", author: "sample" },
};
const targets = async () => (await send("Target.getTargets")).targetInfos;
const attach = async (targetId) => (await send("Target.attachToTarget", { targetId, flatten: true })).sessionId;
const evaluate = async (session, expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, session);
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
async function until(run) {
  for (let i = 0; i < 200; i++) {
    const result = await run();
    if (result) return result;
    await wait(50);
  }
  throw Error("等待后台状态超时");
}

// --damaged-source 在同一批放入坏笔记，并在后续表放入会被截断的旧概览。
// --from <0.1.0.zip> 在旧包写入模拟资料，原位更新，再重启浏览器复验。
async function exercise(installedId, phase = "initial") {
  const id = installedId ?? (await browser.loadExtension()).id;
  if (previous && phase !== "restarted") {
    // 只在临时资料中允许下一次启动加载已安装的扩展。
    const manager = await attach((await send("Target.createTarget", { url: "chrome://extensions/" })).targetId);
    await until(() => evaluate(manager, 'typeof chrome?.developerPrivate?.updateProfileConfiguration === "function"'));
    await evaluate(manager, "new Promise(done => chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true},done)).then(()=>true)");
  }
  const url = "chrome-extension://" + id + "/";
  const page = await attach((await send("Target.createTarget", { url: url + "pages/options.html" })).targetId);
  const run = (fn, ...args) => evaluate(page, typeof fn === "string" ? fn : "(" + fn + ")(..." + JSON.stringify(args) + ")");
  const ask = (type, req = {}) => run((type, req) => chrome.runtime.sendMessage({ type, req }), type, req);
  const worker = async () => (await targets()).find((t) => t.url === url + "background.js" && t.type === "service_worker");
  async function restart() {
    const before = await until(worker);
    await send("Target.closeTarget", { targetId: before.targetId });
    await until(async () => !(await targets()).some((t) => t.targetId === before.targetId));
    await ask("build.id");
    assert.notEqual((await until(worker)).targetId, before.targetId);
  }
  await until(() => run("!!globalThis.chrome?.runtime?.id&&!!document.body"));
  await run(() => {
    globalThis.req = (r) =>
      new Promise((y, n) => {
        r.onsuccess = () => y(r.result);
        r.onerror = () => n(r.error);
      });
    globalThis.table = async (name, fn) => {
      const db = await req(indexedDB.open("jianmu"));
      try {
        const t = db.transaction(name, "readwrite");
        const end = new Promise((y, n) => {
          t.oncomplete = y;
          t.onabort = n;
        });
        const r = await fn(t.objectStore(name));
        await end;
        return r;
      } finally {
        db.close();
      }
    };
    globalThis.backup = (partial, legacy) =>
      new Promise((resolve) => {
        const p = chrome.runtime.connect({ name: "backup.export" });
        const notes = [];
        p.onMessage.addListener((e) => {
          if (e.type === "part" && e.part.kind === "notes") notes.push(...e.part.records);
          if (e.type === "end" || e.type === "port.error") {
            resolve({ notes, end: e });
            p.disconnect();
          }
        });
        p.onDisconnect.addListener(() => resolve({ disconnected: true }));
        p.postMessage(legacy ? { type: "start", partial: true, legacy: true } : { type: "start", partial });
      });
  });
  if (installedId) {
    const build = readFileSync(join(extensionDir, "build-id.txt"), "utf8").trim();
    assert.equal((await ask("build.id")).value.build, build);
  }
  const status = async (retry = true) => (await ask("data.protection", { retry })).value?.phase;
  if (phase === "restarted") {
    await until(async () => (await status(false)) === "ready");
    for (const name of Object.keys(FIRST_VERSION_STORES)) {
      assert.equal(await run((name) => table(name, (s) => req(s.count())), name), 0, name);
    }
    assert.deepEqual(await run('chrome.storage.local.get(["jianmu_ratings","jianmu_triage"])'), {});
    assert.deepEqual((await run("backup(false)")).notes, [note]);
    assert.equal((await ask("ratings.count")).value.count, 2);
    assert.equal(await run('table("studyRows",s=>req(s.count()))'), 4);
    console.log("✓ 浏览器重启复核后旧表和旧键已清理，笔记、评分仍可读取");
    return;
  }
  if (phase === "upgraded") {
    await until(async () => (await status(false)) === "waiting");
    // 后台重启不能提前清理旧副本。
    await restart();
    assert.equal(await status(false), "waiting");
    assert.equal(await run('table("notes",s=>req(s.count()))'), 1);
    await closeBrowser();
    browser = launch();
    return exercise(id, "restarted");
  }
  const { local } = await storedSettings({ presetId: "openai", key: "", model: "sample" });
  const rating = { ...(await ratingSubject(video, null, null)), stars: 5 };
  await run(
    async (shape, note, r, local, damaged) => {
      const open = indexedDB.open("jianmu", 1);
      open.onupgradeneeded = () => {
        for (const [name, { keyPath, indexes }] of Object.entries(shape)) {
          const s = open.result.createObjectStore(name, { keyPath });
          for (const [index, path] of Object.entries(indexes)) s.createIndex(index, path);
        }
      };
      const db = await req(open);
      const tx = db.transaction(["notes", "overviews", "cache"], "readwrite");
      if (damaged) {
        tx.objectStore("notes").put({ id: "bad", text: "incomplete" });
        tx.objectStore("overviews").put({
          videoKey: note.video,
          analysis: { chapters: [{ timestampSeconds: 0, title: "开头", summary: "A".repeat(1501) }] },
          updatedAt: 2,
        });
      }
      tx.objectStore("notes").put(note);
      tx.objectStore("cache").put({ videoKey: note.video, timestamp: Date.now(), info: { title: "private" } });
      await new Promise((y, n) => {
        tx.oncomplete = y;
        tx.onabort = n;
      });
      db.close();
      const path = "https://gateway.example.test/private-service-path";
      await chrome.storage.local.set({
        ...local,
        jianmu_settings: { ...local.jianmu_settings, presetId: "custom", protocol: "openai", aiBaseUrl: path },
        jianmu_triage: { version: 1, list: null, official: {} },
        jianmu_ratings: [r, { ...r, video: "b".repeat(64), stars: 2 }],
        jianmu_model_caps: { [path]: { fetchedAt: 1, models: {} } },
        jianmu_image_probe: { [path + "|sample"]: { at: 1, imageInput: true } },
      });
    },
    FIRST_VERSION_STORES,
    note,
    rating,
    local,
    damagedSource,
  );
  if (previous) {
    assert.equal(await run("chrome.runtime.getManifest().version"), "0.1.0");
    await closeBrowser();
    rmSync(extensionDir, { recursive: true });
    prepareExtension({ zip: currentZip, dir: extensionDir });
    browser = launch(extensionDir);
    // 旧后台发现目录已更新时会自行重载，等待新后台就绪再检查界面语言。
    await wait(1200);
    assert.equal((await browser.loadExtension()).id, id);
    return exercise(id, "upgraded");
  }
  await restart();
  if (damagedSource) {
    const count = () => run('table("studyRows",s=>req(s.count()))');
    await until(async () => (await status(false)) === "damaged" && (await count()) === 4);
    // 笔记、评分、稍后再看和缓存都有加密副本。坏笔记及长摘要的原件不变。
    for (const afterRestart of [false, true]) {
      if (afterRestart) await restart();
      await until(async () => (await status(false)) === "damaged");
      assert.equal(await count(), 4);
      assert.deepEqual(await run('table("notes",s=>req(s.get("bad")))'), { id: "bad", text: "incomplete" });
      assert.equal(await run('table("overviews",async s=>(await req(s.getAll()))[0].analysis.chapters[0].summary.length)'), 1501);
      assert.equal(await run('table("studyState",async s=>(await req(s.get("state"))).phase)'), "copy");
      assert.equal((await run("backup(false)")).end.type, "port.error");
      const partial = await run("backup(true)");
      assert.equal(partial.end.skipped, 2);
      assert.equal(partial.notes[0].text, note.text);
    }
    console.log("✓ 异常记录保留原件，同批和后续健康记录已加密。重启后仍报告损坏，部分导出列出两项跳过");
    return;
  }
  await until(async () => (await status(false)) === "waiting");
  const settings = await run("chrome.storage.local.get(null)");
  assert.doesNotMatch(JSON.stringify(settings), /private-service-path/);
  assert.ok(settings.jianmu_settings.protectedEndpoint);
  console.log("✓ 自定义地址加密，两处旧缓存没有路径明文");

  await run("chrome.tabs.getCurrent().then(t=>chrome.sidePanel.open({windowId:t.windowId})).then(()=>true)");
  const panel = await attach((await until(async () => (await targets()).find((t) => t.url === url + "pages/sidepanel.html"))).targetId);
  const tabId = await run((u) => chrome.tabs.create({ url: u }).then((t) => t.id), watchPage(firstVideo));
  await wait(800);
  const rate = { type: "ratings.set", req: { tabId, video, kind: null, stars: null } };
  await run(
    'table("studyIndex",async s=>{globalThis.pg=(await req(s.getAll())).find(p=>p.id.startsWith("cache."));await req(s.delete(pg.id))})',
  );
  await restart();
  assert.equal(await status(), "damaged");
  assert.deepEqual((await run("backup(true)")).notes, [note]);
  assert.equal((await ask("notes.list")).value.notes.length, 1);
  assert.ok((await evaluate(panel, "chrome.runtime.sendMessage(" + JSON.stringify(rate) + ")")).ok);
  assert.equal((await ask("ratings.count")).value.count, 1);
  assert.deepEqual(await run('chrome.storage.local.get("jianmu_ratings")'), {});
  console.log("✓ 缓存目录损坏时撤销一条也会移除旧评分副本，另一条可用");

  await run('table("studyIndex",s=>req(s.put(pg)))');
  assert.equal(await status(), "waiting");
  console.log("✓ 缓存目录损坏不影响独立核验的笔记");

  await run('table("studyKeys",async s=>{globalThis.keep=await req(s.get("pair"));await req(s.clear())})');
  assert.equal((await ask("notes.update", { id: note.id, text: "blocked" })).ok, false);
  assert.equal(await status(), "protected");
  assert.deepEqual((await run("backup(true)")).notes, [note]);
  await restart();
  assert.equal(await status(), "protected");
  const legacy = await run("backup(true,true)");
  assert.deepEqual(legacy.notes, [note]);
  assert.equal(legacy.end.unknownCount, true);
  await run('table("studyKeys",s=>req(s.put(keep)))');
  assert.equal(await status(), "waiting");
  console.log("✓ 失钥重试保留可读现场，冷启动可单独导出旧副本");

  await run('chrome.storage.local.set({jianmu_study_clear:"all"})');
  await restart();
  assert.equal(await status(), "unconfirmed");
  assert.deepEqual((await run("backup(true)")).notes, [note]);
  await run('chrome.storage.local.remove("jianmu_study_clear")');
  console.log("✓ 旧范围字符串不能触发删除");

  await run('table("studyState",s=>req(s.put({id:"clear",scope:"all",task:"incomplete"})))');
  await restart();
  assert.equal(await status(), "unconfirmed");
  assert.deepEqual((await run("backup(true)")).notes, [note]);
  assert.equal((await ask("notes.update", { id: note.id, text: "do not overwrite" })).ok, false);
  await run('table("studyState",s=>req(s.delete("clear")))');
  await restart();
  assert.equal(await status(), "waiting");
  console.log("✓ 清除意图缺少另一份凭据时只允许恢复，不执行删除");
  async function interrupt(scope, once) {
    const id = await attach((await worker()).targetId);
    await evaluate(
      id,
      `(()=>{
      const original=IDBObjectStore.prototype.clear;
      IDBObjectStore.prototype.clear=function(...args){
        if(this.name===${JSON.stringify(scope)}){
          if(${once})IDBObjectStore.prototype.clear=original;
          this.transaction.abort();
        }
        return original.apply(this,args);
      };
      return true;
    })()`,
    );
    assert.equal((await ask("data.clear", { scope })).ok, false);
    await send("Target.detachFromTarget", { sessionId: id });
  }
  const stuck = await attach((await worker()).targetId);
  await evaluate(
    stuck,
    `(()=>{
    const local=chrome.storage.local;
    const remove=local.remove.bind(local);
    Object.defineProperty(local,"remove",{configurable:true,value:keys=>{
      if(Array.isArray(keys)&&keys.includes("jianmu_triage"))throw Error("external unavailable");
      return remove(keys);
    }});
    return true;
  })()`,
  );
  assert.equal((await ask("data.clear", { scope: "cache" })).ok, false);
  assert.equal(await status(), "rescue");
  assert.deepEqual((await run("backup(true)")).notes, [note]);
  assert.equal((await ask("notes.list")).value.notes.length, 1);
  assert.ok((await run('chrome.storage.local.get("jianmu_triage")')).jianmu_triage);
  await send("Target.detachFromTarget", { sessionId: stuck });
  await restart();
  assert.deepEqual(await run('chrome.storage.local.get("jianmu_triage")'), {});
  console.log("✓ 本机旧键删除失败不妨碍导出健康笔记，后台恢复后续清");
  const sameWorker = (await worker()).targetId;
  await interrupt("cache", true);
  assert.equal((await ask("notes.list")).value.notes.length, 1);
  assert.equal(await run('table("studyState",s=>req(s.get("clear")))'), undefined);
  assert.equal((await worker()).targetId, sameWorker);
  console.log("✓ 清缓存一次失败后，同一后台在下一次业务请求前完成收尾");

  await interrupt("cache", false);
  await run(
    'table("studyIndex",async s=>{const p=(await req(s.getAll())).find(p=>p.id.startsWith("notes."));globalThis.bad=p;await req(s.delete(p.id))})',
  );
  await restart();
  assert.equal(await status(), "rescue");
  assert.equal((await ask("notes.save", { video, atSec: 97, text: "blocked" })).ok, false);
  assert.ok(await run('table("studyState",s=>req(s.get("clear")))'));
  assert.deepEqual((await run("backup(true,true)")).notes, [note]);
  const rescueTarget = await send("Target.createTarget", { url: url + "pages/options.html" });
  const rescuePage = await attach(rescueTarget.targetId);
  await until(() => evaluate(rescuePage, `Boolean(document.querySelector("#learning-data .actions details button"))`));
  await send("Target.closeTarget", { targetId: rescueTarget.targetId });
  console.log("✓ 分项受阻时设置页可单独取回未列入删除范围的旧笔记");
  await run('table("studyIndex",s=>req(s.put(bad)))');
  assert.notEqual(await status(), "rescue");
  assert.deepEqual((await run("backup(true)")).notes, [note]);
  console.log("✓ 分项清除遇目录故障时保留意图，修复目录后可再次核验并续清");

  await interrupt("notes", false);
  await run(
    'table("studyIndex",async s=>{const p=(await req(s.getAll())).find(p=>p.id.startsWith("jianmu_ratings."));await req(s.delete(p.id))})',
  );
  await restart();
  assert.equal(await status(), "rescue");
  assert.equal((await ask("notes.list")).ok, false);
  const partial = await run("backup(true)");
  assert.equal(partial.notes.length, 0);
  assert.equal(partial.end.unknownCount, true);
  assert.ok((await ask("data.clear", { scope: "all" })).ok);
  assert.equal(await run('table("studyRows",s=>req(s.count()))'), 0);
  console.log("✓ 待删笔记不能被抢救导出，只有新确认的全清可以接管受阻任务");
  await ask("activation.confirm");
  // 评分清除仍在收尾时，另一条消息会触发后台就绪检查。收到消息就放行删除，
  // 不等它的回复，否则删除和就绪检查会互等。
  const w = await attach((await worker()).targetId);
  await evaluate(w, `(() => {
    const local = chrome.storage.local;
    const remove = local.remove;
    Object.defineProperty(local, "remove", { configurable: true, value: async keys => {
      if (Array.isArray(keys) && keys.includes("jianmu_ratings")) {
        Object.defineProperty(local, "remove", { configurable: true, value: remove });
        await new Promise(resolve => {
          globalThis.finishingRatings = true;
          chrome.runtime.onMessage.addListener(function received(message) {
            if (message.type !== "build.id") return;
            chrome.runtime.onMessage.removeListener(received);
            setTimeout(resolve, 0);
          });
        });
      }
      return remove.call(local, keys);
    }});
    return true;
  })()`);
  const clearingRatings = ask("ratings.clear");
  await until(() => evaluate(w, "globalThis.finishingRatings"));
  const [cleared, built] = await Promise.all([clearingRatings, ask("build.id")]);
  assert.ok(cleared.ok && built.ok);
  assert.equal(await status(false), "ready", "已完成的评分清除不应被重复续做");
  assert.ok((await ask("notes.save", { video, atSec: 1, text: "recreated" })).ok);
  console.log("✓ 评分清除与后台就绪检查重叠，清除完成后仍能保存笔记");

  await evaluate(
    w,
    'const original=IDBObjectStore.prototype.clear;IDBObjectStore.prototype.clear=function(...args){if(this.name==="studyRows")this.transaction.abort();return original.apply(this,args)};true',
  );
  assert.equal((await ask("data.clear", { scope: "all" })).ok, false);
  await send("Target.detachFromTarget", { sessionId: w });
  await restart();
  assert.equal(await run('table("studyRows",s=>req(s.count()))'), 0);
  assert.equal(await run('table("studyKeys",s=>req(s.count()))'), 0);
  assert.deepEqual(await run('chrome.storage.local.get(["jianmu_settings","jianmu_ratings","jianmu_study_clear"])'), {});
  console.log("✓ 清除事务中断后，单独唤醒后台完成清除");

  await ask("activation.confirm");
  assert.ok((await ask("notes.save", { video, atSec: 9, text: "new" })).ok);
  const quotaWorker = await attach((await worker()).targetId);
  await evaluate(
    quotaWorker,
    `(()=>{
    const put=IDBObjectStore.prototype.put;
    globalThis.mode="all";
    IDBObjectStore.prototype.put=function(record,...args){
      if(this.name==="studyState"&&record.id==="clear"&&(mode==="all"||record.stage==="database"))throw new DOMException("quota","QuotaExceededError");
      return put.call(this,record,...args);
    };
    return true;
  })()`,
  );
  assert.equal((await ask("data.clear", { scope: "all" })).ok, false);
  assert.equal((await ask("notes.list")).value.notes.length, 1);
  await evaluate(quotaWorker, 'globalThis.mode="initial"');
  assert.ok((await ask("data.clear", { scope: "all" })).ok);
  assert.equal(await run('table("studyRows",s=>req(s.count()))'), 0);
  await send("Target.detachFromTarget", { sessionId: quotaWorker });
  await restart();
  await ask("activation.confirm");
  assert.ok((await ask("notes.save", { video, atSec: 9, text: "new" })).ok);
  console.log("✓ 清除意图配额故障走原子收尾，收尾写不进时数据库完整回滚");
  await run(async () => {
    const s = chrome.storage.local;
    await s.set({ fill: "x".repeat(s.QUOTA_BYTES - (await s.getBytesInUse(null)) - 6) });
  });
  assert.ok((await ask("data.clear", { scope: "all" })).ok);
  assert.equal(await run('table("studyRows",s=>req(s.count()))'), 0);
  console.log("✓ 本机键配额耗尽时仍能清除");
  await run('chrome.storage.local.remove("fill")');
  await ask("activation.confirm");
  const control = await attach((await worker()).targetId);
  await evaluate(
    control,
    `(()=>{
    const area=chrome.storage.local;
    const remove=area.remove.bind(area);
    Object.defineProperty(area,"remove",{configurable:true,value:keys=>{
      if(Array.isArray(keys)&&keys.includes("jianmu_settings"))throw Error("test interruption");
      return remove(keys);
    }});
    return true;
  })()`,
  );
  assert.equal((await ask("data.clear", { scope: "all" })).ok, false);
  assert.equal(
    await run('table("studyState",async s=>{globalThis.savedTasks=await req(s.getAll());return savedTasks.find(x=>x.id==="clear").stage})'),
    "external",
  );
  await send("Target.detachFromTarget", { sessionId: control });
  await restart();
  assert.deepEqual(await run('chrome.storage.local.get(["jianmu_settings","jianmu_study_installation"])'), {});
  await ask("activation.confirm");
  await run('chrome.storage.local.set({jianmu_settings_revision:"new-owner",jianmu_key_epoch:"new-epoch"})');
  await run('table("studyState",s=>Promise.all(savedTasks.map(x=>req(s.put(x)))))');
  await restart();
  assert.equal(await status(), "unconfirmed");
  const survived = await run('chrome.storage.local.get(["jianmu_settings","jianmu_settings_revision","jianmu_key_epoch"])');
  assert.equal(survived.jianmu_settings_revision, "new-owner");
  assert.equal(survived.jianmu_key_epoch, "new-epoch");
  assert.ok(survived.jianmu_settings.activationVersion);
  console.log("✓ 外部收尾中断可以续做，完整旧任务回放也不能删除新设置");
}

try {
  await exercise();
} finally {
  await closeBrowser();
  await mock.close();
  rmSync(root, { recursive: true, force: true });
}
