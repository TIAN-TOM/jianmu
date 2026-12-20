// 设置页表单的纯逻辑：换服务商时密钥只跟着它所属的来源走，按功能选的模型换了归属就清空；
// 拼出的保存设置写明密钥来源和模型归属，规整以后密钥不会落到别家的地址上；推理强度和概览分块不在表单里，保存时按存着的补全；
// 实际档位和选的不一样时才说。
import assert from "node:assert/strict";
import { test } from "node:test";
import { effortNoteText, formOf, serviceChanged, settingsInput, showsRegionChooser, usageText, withAddress, withPreset } from "../../../../src/pages/options/form.ts";
import { frameText } from "../../../../src/pages/options/frame-text.ts";
import { OPTIONS_HANT } from "../../../../src/pages/options/text-hant.ts";
import { textOf } from "../../../../src/pages/options/text.ts";
import { youtubeText } from "../../../../src/pages/options/youtube-text.ts";
import type { LoadedSettings } from "../../../../src/platform/settings-store.ts";
import { DATA_CONSENT_CONFIRMED, DEFAULTS, featureModelsOwnerOf, normalize } from "../../../../src/shared/settings-schema.ts";

function savedWith(input: Record<string, unknown>): LoadedSettings {
  return { ...normalize({ ...DEFAULTS, ...input }), settingsRevision: "r1" };
}

const DEEPSEEK = savedWith({ presetId: "deepseek", aiApiKey: "sk-deep", featureModels: { qa: "deepseek-reasoner" } });

test("保存的密钥不回填到表单，未输入时由存储层按绑定取用", () => {
  const form = formOf(DEEPSEEK);
  assert.equal(form.aiApiKey, "");
  assert.equal(settingsInput(form, DEEPSEEK).aiApiKey, undefined);
});

test("换到别家服务商：密钥和按功能选的模型清空，换回来也不回填密钥", () => {
  const form = formOf(DEEPSEEK);
  assert.equal(form.aiApiKey, "");
  const moved = withPreset(form, "openai", DEEPSEEK);
  assert.equal(moved.aiApiKey, "");
  assert.deepEqual(moved.featureModels, {});
  assert.equal(moved.aiBaseUrl, "https://api.openai.com/v1");
  const back = withPreset(moved, "deepseek", DEEPSEEK);
  assert.equal(back.aiApiKey, "");
  assert.equal(back.aiModel, DEEPSEEK.aiModel);
});

test("自定义地址换了域名，密钥清空；同一域名换路径不动", () => {
  const custom = savedWith({ presetId: "custom", protocol: "openai", aiBaseUrl: "https://gateway.example.com/v1", aiApiKey: "sk-gw" });
  const form = formOf(custom);
  assert.equal(withAddress(form, { aiBaseUrl: "https://gateway.example.com/v2" }, custom).aiApiKey, "");
  assert.equal(withAddress(form, { aiBaseUrl: "https://other.example.org/v1" }, custom).aiApiKey, "");
});

test("新填的密钥归到表单当前的地址；没动过的密钥按已存的来源，规整后留在原来的服务商", () => {
  const typed = { ...withPreset(formOf(DEEPSEEK), "openai", DEEPSEEK), aiApiKey: "sk-open", keyTyped: true };
  const input = settingsInput(typed, DEEPSEEK);
  assert.equal(input.aiApiKeyOrigin, "https://api.openai.com/");
  assert.equal(normalize(input).aiApiKey, "sk-open");

  const untouched = settingsInput(formOf(DEEPSEEK), DEEPSEEK);
  assert.equal(untouched.aiApiKeyOrigin, "");
  assert.equal(untouched.featureModelsOwner, featureModelsOwnerOf(DEEPSEEK));
  assert.deepEqual(normalize({ ...untouched, aiApiKeyOrigin: DEEPSEEK.aiApiKeyOrigin }).featureModels, { qa: "deepseek-reasoner" });
});

test("快捷选择只给还没填密钥、停在快捷预设上、没另选模型、也没同意过数据说明的人", () => {
  assert.equal(showsRegionChooser(savedWith({})), true);
  // 同意过说明的人配过一轮了：重启以后密钥清空，不再摆「先选一类服务」，免得点一下把服务商换掉。
  assert.equal(showsRegionChooser(savedWith({ ...DATA_CONSENT_CONFIRMED })), false);
  assert.equal(showsRegionChooser(DEEPSEEK), false);
  assert.equal(showsRegionChooser(savedWith({ presetId: "openai" })), false);
  assert.equal(showsRegionChooser(savedWith({ featureModels: { qa: "x" } })), false);
});

test("推理强度和概览分块即改即存，不在表单里：换服务商、改地址以后保存，按存着的写回", () => {
  const saved = savedWith({ ...DEEPSEEK, featureEfforts: { qa: "high", analysis: "low" }, analysisChunkMode: "short" });
  const form = formOf(saved);
  assert.equal(Object.hasOwn(form, "featureEfforts"), false);
  assert.equal(Object.hasOwn(form, "analysisChunkMode"), false);
  const moved = withPreset(form, "openai", saved);
  assert.deepEqual(normalize(settingsInput(moved, saved)).featureEfforts, saved.featureEfforts);
  assert.equal(normalize(settingsInput(moved, saved)).analysisChunkMode, "short");
  const custom = withAddress(withPreset(form, "custom", saved), { aiBaseUrl: "https://gateway.example.com/v1" }, saved);
  assert.deepEqual(normalize(settingsInput(custom, saved)).featureEfforts, saved.featureEfforts);
  // 表单打开以后才存下的档位：保存时拿最新存着的补全，不拿表单打开那一刻的盖回去。
  const later = savedWith({ ...saved, featureEfforts: { ...saved.featureEfforts, verdict: "medium" }, analysisChunkMode: "whole" });
  assert.equal(normalize(settingsInput(moved, later)).featureEfforts.verdict, "medium");
  assert.equal(normalize(settingsInput(moved, later)).analysisChunkMode, "whole");
});

test("推理强度：表单上的服务商、地址、模型和保存的不一样时，先不标实际档位", () => {
  const saved = savedWith({ presetId: "deepseek", aiApiKey: "sk-deep" });
  const form = formOf(saved);
  assert.equal(serviceChanged(form, saved), false);
  assert.equal(serviceChanged({ ...form, aiModel: ` ${saved.aiModel} ` }, saved), false, "前后空格不算改");
  assert.equal(serviceChanged({ ...form, aiModel: "other" }, saved), true);
  assert.equal(serviceChanged({ ...form, featureModels: { qa: "other" } }, saved), true);
  assert.equal(serviceChanged(withPreset(form, "openai", saved), saved), true);
});

test("推理强度旁边那一句：一样时不说；退了一档、关不掉、服务调不了各说一句；选关而服务说不准时不说", () => {
  assert.equal(effortNoteText({ requested: "high", effective: "high" }, "zh"), null);
  assert.equal(effortNoteText({ requested: "medium", effective: "low", note: "fallback" }, "zh"), "这个模型没有「中」档，将改用「低」");
  assert.equal(effortNoteText({ requested: "high", effective: "off", note: "fallback" }, "zh"), "这个模型不支持调整推理强度，将使用「关」");
  assert.equal(effortNoteText({ requested: "off", effective: "low", note: "cannot-disable" }, "zh"), "这个模型无法关闭推理，将使用最低档「低」");
  assert.equal(effortNoteText({ requested: "high", effective: "off", note: "unknown" }, "zh"), "推理强度由服务商决定，无法手动调整");
  assert.equal(effortNoteText({ requested: "off", effective: "off", note: "unknown" }, "zh"), null);
});

test("推理强度旁边那一句和用量那一行选英文时是英文，数字按英文的写法分组", () => {
  assert.equal(effortNoteText({ requested: "medium", effective: "low", note: "fallback" }, "en"), "“Medium” isn’t available for this model. Jianmu uses “Low”.");
  assert.equal(effortNoteText({ requested: "off", effective: "off", note: "unknown" }, "en"), null);
  const item = { model: "m", lastUsage: { model: "old", effort: "high" as const, usage: { input: 12345, output: 2345 } } };
  assert.equal(usageText(item, "en"), "Last request (High, old): input 12,345 · output 2,345 · reasoning not reported separately");
});

test("英文备份的单条和多条记录各用对应的单位", () => {
  const data = textOf("en").data;
  assert.equal(data.partialCount(1, 2), "Exported 1 item. Skipped 2.");
  assert.equal(data.partialCount(2, 1), "Exported 2 items. Skipped 1.");
});

test("选繁体时设置页的文案是繁体那份，数字按台湾的写法分组", () => {
  assert.equal(textOf("zh-Hant"), OPTIONS_HANT);
  assert.equal(frameText("zh-Hant").slot, "畫面解釋");
  assert.equal(youtubeText("zh-Hant").enable, "在 YouTube 上啟用");
  assert.equal(effortNoteText({ requested: "medium", effective: "low", note: "fallback" }, "zh-Hant"), "這個模型沒有「中」等級，會改用「低」");
  const item = { model: "m", lastUsage: { model: "old", effort: "high" as const, usage: { input: 12345, output: 2345 } } };
  assert.equal(usageText(item, "zh-Hant"), "最近一次（高，old）：輸入 12,345 · 輸出 2,345 · 未另列推理用量");
});
