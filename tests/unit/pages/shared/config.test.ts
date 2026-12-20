// 页面的配置检查：启用以后才问；设置、会话里的密钥、记住的密钥变了，去抖后只问一次，只换密钥不用刷新；
// 存储变化只看键名、不读新旧值；途中又变了旧回答作废；回到没启用就清空；停止以后不再问。
import assert from "node:assert/strict";
import { test } from "node:test";
import { signal } from "@preact/signals";
import { createPageApi } from "../../../../src/pages/shared/api.ts";
import { CONFIG_DEBOUNCE_MS, CONFIG_KEYS, cardSetupHint, createConfigWatch, needsSetup, setupAction, setupNotice, setupReason, touchesConfig, type ConfigState } from "../../../../src/pages/shared/config.ts";
import { VAULT_KEY, KEY_EPOCH, API_KEY_LOCAL_KEY, API_KEY_SESSION_KEY, SETTINGS_STORAGE_KEY, TRIAGE_STORAGE_KEY, WATCH_SESSIONS_KEY } from "../../../../src/shared/names.ts";
import { deferred, nextTurn } from "../../../helpers/deferred.ts";
import { fakeRuntime } from "../../../helpers/fake-runtime.ts";
import { manualTimers } from "../../../helpers/manual-timers.ts";
import { until } from "../../../helpers/wait-until.ts";

type StorageListener = (changes: object, area: string) => void;

const READY = { ok: true, value: { ready: true, errors: [] } };
const MISSING_KEY = { ok: true, value: { ready: false, errors: ["还没填 API 密钥。"] } };

function setup({ enabled = true } = {}) {
  const fake = fakeRuntime();
  const api = createPageApi({ runtime: fake.runtime, sleep: async () => {}, reportError: (error) => assert.fail(String(error)) });
  const listeners = new Set<StorageListener>();
  const timers = manualTimers();
  const on = signal(enabled);
  fake.reply("config.check", { value: READY });
  const watch = createConfigWatch({
    api,
    enabled: on,
    storageChanged: { addListener: (listener) => void listeners.add(listener), removeListener: (listener) => void listeners.delete(listener) },
    timers,
  });
  const change = (keys: readonly string[], area = "local"): void => {
    const changes = Object.fromEntries(keys.map((key) => [key, { newValue: "新", oldValue: "旧" }]));
    for (const listener of [...listeners]) listener(changes, area);
  };
  return { fake, watch, on, timers, change, listeners };
}

test("启用以后才问配置；没启用时存储怎么变都不发请求，回到没启用就清空", async () => {
  const { fake, watch, on, timers, change } = setup({ enabled: false });
  change([API_KEY_SESSION_KEY]);
  await watch.check();
  assert.equal(timers.pending(), 0);
  assert.equal(fake.attempts("config.check"), 0, "没启用时后台本来也不放行，页面就不发");
  assert.deepEqual(watch.state.value, { state: "unknown" });

  on.value = true;
  assert.ok(await until(() => watch.state.value.state === "checked"));
  assert.equal(fake.attempts("config.check"), 1);
  assert.deepEqual(watch.state.value, { state: "checked", view: READY.value });

  on.value = false;
  assert.deepEqual(watch.state.value, { state: "unknown" });
  change([SETTINGS_STORAGE_KEY]);
  assert.equal(timers.pending(), 0);
});

test("只换密钥不用刷新：设置、会话里的密钥、记住的密钥变了，去抖后只问一次；别的键变了不问", async () => {
  const { fake, watch, timers, change } = setup();
  assert.ok(await until(() => watch.state.value.state === "checked"));
  assert.equal(fake.attempts("config.check"), 1);

  change([WATCH_SESSIONS_KEY, TRIAGE_STORAGE_KEY]);
  assert.equal(timers.pending(), 0, "和配置无关的键不理");

  fake.reply("config.check", { value: MISSING_KEY });
  change([API_KEY_SESSION_KEY], "session");
  change([SETTINGS_STORAGE_KEY]);
  change([API_KEY_LOCAL_KEY]);
  assert.equal(timers.pending(), 1, "接连几次变化只排一次");
  assert.equal(fake.attempts("config.check"), 1, "去抖期间不问");
  timers.advance(CONFIG_DEBOUNCE_MS);
  assert.ok(await until(() => fake.attempts("config.check") === 2));
  assert.ok(await until(() => watch.state.value.state === "checked" && !watch.state.value.view.ready));
  assert.deepEqual([...CONFIG_KEYS].sort(), [API_KEY_LOCAL_KEY, API_KEY_SESSION_KEY, SETTINGS_STORAGE_KEY, VAULT_KEY, KEY_EPOCH].sort());
});

test("存储变化只看键名，不读新旧值：密钥不经过页面", async () => {
  const { watch, timers, listeners } = setup();
  assert.ok(await until(() => watch.state.value.state === "checked"));
  const reads: string[] = [];
  const watched = (key: string) => ({
    get newValue() {
      reads.push(`${key} 新值`);
      return "自造的新密钥";
    },
    get oldValue() {
      reads.push(`${key} 旧值`);
      return "自造的旧密钥";
    },
  });
  const changes = Object.fromEntries([API_KEY_SESSION_KEY, API_KEY_LOCAL_KEY, SETTINGS_STORAGE_KEY, WATCH_SESSIONS_KEY].map((key) => [key, watched(key)]));
  assert.equal(touchesConfig(changes), true);
  for (const listener of [...listeners]) listener(changes, "session");
  assert.equal(timers.pending(), 1);
  assert.deepEqual(reads, [], "一个值都没读");
  assert.equal(touchesConfig({ [WATCH_SESSIONS_KEY]: watched(WATCH_SESSIONS_KEY) }), false);
  assert.deepEqual(reads, []);
});

test("问的途中又变了：先发的那次回答作废，以后问的为准", async () => {
  const { fake, watch, timers, change } = setup();
  assert.ok(await until(() => watch.state.value.state === "checked"));
  const slow = deferred();
  fake.reply("config.check", async (_req, attempt) => {
    if (attempt === 2) {
      await slow.promise;
      return READY;
    }
    return MISSING_KEY;
  });
  change([API_KEY_SESSION_KEY], "session");
  timers.advance(CONFIG_DEBOUNCE_MS);
  assert.ok(await until(() => fake.attempts("config.check") === 2));
  await watch.check();
  assert.equal(fake.attempts("config.check"), 3);
  slow.resolve();
  await nextTurn();
  assert.deepEqual(watch.state.value, { state: "checked", view: MISSING_KEY.value }, "慢的那次不盖回去");
});

test("问配置失败：记下失败的原因", async () => {
  const { fake, watch } = setup();
  assert.ok(await until(() => watch.state.value.state === "checked"));
  fake.reply("config.check", { value: { ok: false, code: "BACKGROUND_FAILED" } });
  await watch.check();
  assert.deepEqual(watch.state.value, { state: "failed", failure: { ok: false, code: "BACKGROUND_FAILED" } });
});

test("停止以后不再问：撤掉存储监听，排着的那次也取消", async () => {
  const { fake, watch, timers, change, listeners, on } = setup();
  assert.ok(await until(() => watch.state.value.state === "checked"));
  change([SETTINGS_STORAGE_KEY]);
  assert.equal(timers.pending(), 1);
  watch.stop();
  assert.equal(timers.pending(), 0);
  assert.equal(listeners.size, 0);
  on.value = false;
  on.value = true;
  await watch.check();
  await nextTurn();
  assert.equal(fake.attempts("config.check"), 1);
});

test("设置提示区分未配置服务、未同意数据说明和密钥已清空。已就绪的本机服务不受影响", () => {
  const checked = (view: { ready: boolean; errors: string[]; missing?: "key" | "consent" }): ConfigState => ({ state: "checked", view });
  const keyGone = checked({ ready: false, errors: ["请填写 API 密钥"], missing: "key" });
  const fresh = checked({ ready: false, errors: ["请填写 API 密钥", "请勾选数据说明"] });
  const consent = checked({ ready: false, errors: ["请勾选数据说明"], missing: "consent" });
  const local = checked({ ready: true, errors: [] });

  // 提示说明字幕可直接读，区分概览和问答还缺哪一步。
  assert.equal(setupNotice(fresh, "zh"), "可以直接查看字幕。要使用概览和问答，请先设置 AI 服务。");
  assert.equal(setupNotice(fresh, "zh-Hant"), "可以直接查看字幕。若要使用概覽和問答，請先設定 AI 服務。");
  assert.equal(setupNotice(fresh, "en"), "Subtitles don’t need AI. Set it up for overviews and Q&A.");
  assert.equal(setupNotice(consent, "zh"), "可以直接查看字幕。要使用概览和问答，请先同意数据说明。");
  assert.equal(setupNotice(consent, "zh-Hant"), "可以直接查看字幕。若要使用概覽和問答，請先同意資料說明。");
  assert.equal(setupNotice(consent, "en"), "Read subtitles now. Accept the data notice for overviews and Q&A.");
  assert.match(setupNotice(keyGone, "zh"), /API 密钥.*清空.*重新填/);
  assert.match(setupNotice(keyGone, "zh"), /「使用通行密钥加密保存」/);

  // 按钮下面的原因。
  assert.equal(setupReason(fresh, "zh"), "请先设置 AI 服务");
  assert.equal(setupReason({ state: "unknown" }, "zh"), "请先设置 AI 服务");
  assert.equal(setupReason(keyGone, "zh"), "请先在设置页重新填写 API 密钥");
  assert.equal(setupReason(consent, "zh"), "先在设置页同意数据说明");
  assert.equal(setupReason(local, "zh"), undefined);

  // 卡片：原来并在一句里的三种原因各说各的。
  assert.equal(cardSetupHint(fresh, "zh"), "要生成概览，请先设置 AI 服务。");
  assert.match(cardSetupHint(keyGone, "zh"), /API 密钥.*清空.*重新填/);
  assert.match(cardSetupHint(keyGone, "zh"), /「使用通行密钥加密保存」/);
  assert.match(cardSetupHint(consent, "zh"), /同意数据说明/);
  for (const hint of [cardSetupHint(fresh, "zh"), cardSetupHint(keyGone, "zh"), cardSetupHint(consent, "zh")]) assert.doesNotMatch(hint, /（或/);

  // 侧边栏摆在「生成概览」位置上的按钮：缺什么写什么。还没问到、问失败了都不算没设置好，不换按钮。
  assert.equal(setupAction(fresh, "zh"), "设置 AI 服务");
  assert.equal(setupAction(keyGone, "zh"), "重新填写密钥");
  assert.equal(setupAction(consent, "zh"), "查看数据说明");
  assert.equal(setupAction(keyGone, "en"), "Re-enter API key");
  assert.deepEqual([fresh, keyGone, consent, local, { state: "unknown" } as ConfigState].map(needsSetup), [true, true, true, false, false]);
  assert.equal(needsSetup({ state: "failed", failure: { ok: false, code: "BACKGROUND_FAILED" } }), false);
});
