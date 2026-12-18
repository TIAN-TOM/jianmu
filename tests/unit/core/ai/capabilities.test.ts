// 模型能力：读取和翻页、按地址缓存、后台查询，以及带密钥的 GET 的共同约定。
import {cacheAddress} from "../../../../src/core/ai/cache-address.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import * as CAPS from "../../../../src/core/ai/capabilities.ts";
import type { JsonFetchInit, JsonResponse } from "../../../../src/core/ai/capabilities.ts";
import { PROTOCOLS } from "../../../../src/core/ai/provider/endpoint.ts";
import type { AiSettings, ModelsRequest, ProviderError } from "../../../../src/core/ai/provider/index.ts";
import { normalize } from "../../../../src/shared/settings-schema.ts";
import { deferred } from "../../../helpers/deferred.ts";
import { memoryStorage } from "../../../helpers/memory-storage.ts";

const anthropicSettings = normalize({
  presetId: "anthropic",
  aiApiKey: "sk-ant-test",
  aiModel: "claude-opus-5-5",
});
const openaiSettings = normalize({
  presetId: "openai",
  aiApiKey: "sk-openai",
  aiModel: "gpt-6-astra",
});

const KEY = "FAKE-KEY-FOR-OFFLINE-TESTS-0001";

// 能力查询只收核对过同意的 GET。用这个的用例不看同意，核对总是通过。
const consented = (send: CAPS.ModelsSend): CAPS.ConsentGuardedSend =>
  CAPS.createConsentGuardedGetter({
    getSettings: async () => ({ dataConsentVersion: 1, dataConsentFingerprint: "指纹" }),
    settingsRules: { dataConsentVersion: 1, dataConsentFingerprint: "指纹", dataConsentError: "没有确认" },
    send,
  });

// 浏览器里 redirect: "manual" 拿到的响应：类型是 opaqueredirect，状态码 0，读不到 Location。
const opaqueRedirect = (): JsonResponse => ({
  type: "opaqueredirect",
  status: 0,
  ok: false,
  body: null,
  json: async () => ({}),
});

function gatewaySettings(aiBaseUrl: string): AiSettings {
  return normalize({
    presetId: "custom",
    protocol: PROTOCOLS.ANTHROPIC,
    aiBaseUrl,
    aiApiKey: KEY,
    aiModel: "claude-test",
  });
}

interface ModelInfoOptions {
  readonly disabled?: boolean;
  readonly betweenTools?: boolean;
  readonly efforts?: readonly string[];
  readonly structured?: boolean;
  readonly maxTokens?: number;
  readonly xhigh?: boolean;
}

/**
 * ModelInfo 的字段和嵌套照模型列表参考文档的示例响应写。
 * 示例里的取值是占位（max_tokens 为 0、各项全为 true），这里换成和
 * 思考对照表一致的值：Opus 5.5 关不掉思考，Sonnet 5.5 最低到 between_tools。
 */
function modelInfo(
  id: string,
  { disabled = true, betweenTools = true, efforts = ["low", "medium", "high", "max"], structured = true, maxTokens = 64000, xhigh = false }: ModelInfoOptions = {},
) {
  const flag = (supported: boolean) => ({ supported });
  return {
    id,
    capabilities: {
      batch: flag(true),
      citations: flag(true),
      code_execution: flag(true),
      context_management: {
        clear_thinking_20251015: flag(true),
        clear_tool_uses_20250919: flag(true),
        compact_20260112: flag(true),
        supported: true,
      },
      effort: {
        high: flag(efforts.includes("high")),
        low: flag(efforts.includes("low")),
        max: flag(efforts.includes("max")),
        medium: flag(efforts.includes("medium")),
        supported: efforts.length > 0,
        xhigh: flag(xhigh || efforts.includes("xhigh")),
      },
      image_input: flag(true),
      pdf_input: flag(true),
      server_tools: { code_execution: flag(true), supported: true, web_search: flag(true) },
      structured_outputs: flag(structured),
      thinking: {
        supported: true,
        types: {
          adaptive: flag(true),
          between_tools: flag(betweenTools),
          disabled: flag(disabled),
          enabled: flag(!disabled),
        },
      },
    },
    created_at: "2026-09-21T00:00:00Z",
    deprecated_at: null,
    display_name: id,
    lifecycle: "active",
    line: id.split("-")[1] || null,
    max_input_tokens: 1000000,
    max_tokens: maxTokens,
    retires_at: null,
    type: "model",
  };
}

function page(items: readonly { readonly id: string }[], { hasMore = false }: { hasMore?: boolean } = {}) {
  return {
    data: items,
    first_id: items[0]?.id ?? null,
    has_more: hasMore,
    last_id: items.at(-1)?.id ?? null,
  };
}

test("从 ModelInfo 读出 thinking 类型、effort 档位、结构化输出和 max_tokens", () => {
  const opus = CAPS.parseModelCapabilities(
    modelInfo("claude-opus-5-5", { disabled: false, betweenTools: false, xhigh: true, maxTokens: 128000 }),
  );
  assert.deepEqual(opus, {
    maxTokens: 128000,
    thinking: { disabled: false, betweenTools: false, adaptive: true },
    efforts: ["low", "medium", "high", "xhigh", "max"],
    structuredOutputs: true,
  });

  const noEffort = CAPS.parseModelCapabilities(modelInfo("claude-haiku-4-5-20251001", { efforts: [] }));
  assert.deepEqual(noEffort?.efforts, []);

  const placeholder = CAPS.parseModelCapabilities(modelInfo("claude-x", { maxTokens: 0 }));
  assert.equal(placeholder?.maxTokens, 0, "0 当作不知道上限");
});

test("不支持思考的模型算作能关掉思考；capabilities 为 null 时返回 null", () => {
  const info = modelInfo("claude-3-haiku-20240307", { disabled: false, betweenTools: false });
  const item = { ...info, capabilities: { ...info.capabilities, thinking: { supported: false, types: {} } } };
  assert.equal(CAPS.parseModelCapabilities(item)?.thinking?.disabled, true);
  assert.equal(CAPS.parseModelCapabilities({ id: "x", capabilities: null }), null);
  assert.equal(CAPS.parseModelCapabilities(null), null);
});

test("Anthropic 模型列表按 has_more 和 last_id 翻页读完", async () => {
  const requests: ModelsRequest[] = [];
  const pages = [
    page([modelInfo("claude-opus-5-5"), modelInfo("claude-sonnet-5-5")], { hasMore: true }),
    page([modelInfo("claude-haiku-4-5-20251001", { efforts: [] })]),
  ];
  const result = await CAPS.listModels({
    settings: anthropicSettings,
    send: consented(async (request) => {
      requests.push(request);
      return pages[requests.length - 1];
    }),
  });

  assert.deepEqual(
    requests.map((request) => request.url),
    [
      "https://api.anthropic.com/v1/models?limit=1000",
      "https://api.anthropic.com/v1/models?limit=1000&after_id=claude-sonnet-5-5",
    ],
  );
  assert.equal(requests[0]?.headers["anthropic-version"], "2026-10-21");
  assert.deepEqual(result.ids, ["claude-haiku-4-5-20251001", "claude-opus-5-5", "claude-sonnet-5-5"]);
  assert.deepEqual(Object.keys(result.capabilities).sort(), result.ids);
});

test("游标原地打转或页数太多时停下，不会无限翻页", async () => {
  let calls = 0;
  await CAPS.listModels({
    settings: anthropicSettings,
    send: consented(async () => {
      calls += 1;
      return page([modelInfo("claude-opus-5-5")], { hasMore: true });
    }),
  });
  assert.equal(calls, 2, "第二页的 last_id 和上一页一样就停");

  calls = 0;
  await CAPS.listModels({
    settings: anthropicSettings,
    send: consented(async () => {
      calls += 1;
      return page([modelInfo(`claude-m-${calls}`)], { hasMore: true });
    }),
  });
  assert.equal(calls, 10);
});

test("OpenAI 的 /models 只发一次，不带翻页参数，也没有能力数据", async () => {
  const requests: ModelsRequest[] = [];
  const result = await CAPS.listModels({
    settings: openaiSettings,
    send: consented(async (request) => {
      requests.push(request);
      return { object: "list", data: [{ id: "gpt-6-astra", object: "model" }, { id: "gpt-5.5", object: "model" }] };
    }),
  });
  assert.deepEqual(requests.map((r) => r.url), ["https://api.openai.com/v1/models"]);
  assert.deepEqual(result, { ids: ["gpt-5.5", "gpt-6-astra"], capabilities: {} });
});

test("拉到的模型列表滤掉向量、重排、审核、语音、图像和视频这些不能对话的，顺序照旧", () => {
  const ids = [
    "gpt-5.5",
    "text-embedding-3-small",
    "models/gemini-embedding-001",
    "BAAI/bge-reranker-v2-m3",
    "omni-moderation-latest",
    "tts-1-hd",
    "gpt-4o-mini-tts",
    "whisper-1",
    "gpt-4o-transcribe",
    "gpt-realtime",
    "dall-e-3",
    "gpt-image-1",
    "models/imagen-4.0-generate-001",
    "black-forest-labs/FLUX.1-schnell",
    "models/veo-3.0-generate-001",
    "sora-2",
    "models/gemini-3.5-flash",
    "deepseek-chat",
  ];
  assert.deepEqual(CAPS.chatModelIds(ids), ["gpt-5.5", "models/gemini-3.5-flash", "deepseek-chat"]);
});

test("认不准的型号留着：名字里只是碰巧带着这些字母的不滤", () => {
  const ids = ["gpt-4o-audio-preview", "gpt-4o-search-preview", "qwen-max", "glm-flash", "video-chat-1", "uttsu-model", "my-veon-model"];
  assert.deepEqual(CAPS.chatModelIds(ids), ids);
});

test("滤完一个不剩就原样给回整份，不给空列表", () => {
  const ids = ["text-embedding-3-large", "whisper-1"];
  const kept = CAPS.chatModelIds(ids);
  assert.deepEqual(kept, ids);
  assert.notEqual(kept, ids, "给回的是新数组");
  assert.deepEqual(CAPS.chatModelIds([]), []);
});

test("拉列表滤掉不能对话的型号，Anthropic 的能力照列表里的全部记", async () => {
  const openai = await CAPS.listModels({
    settings: openaiSettings,
    send: consented(async () => ({ object: "list", data: [{ id: "gpt-6-astra" }, { id: "text-embedding-3-small" }, { id: "whisper-1" }] })),
  });
  assert.deepEqual(openai.ids, ["gpt-6-astra"]);
  const anthropic = await CAPS.listModels({
    settings: anthropicSettings,
    send: consented(async () => page([modelInfo("claude-opus-5-5"), modelInfo("claude-embed-1")])),
  });
  assert.deepEqual(anthropic.ids, ["claude-opus-5-5"]);
  assert.deepEqual(Object.keys(anthropic.capabilities).sort(), ["claude-embed-1", "claude-opus-5-5"]);
});

test("能力缓存按 API 地址存，过期后要求重新拉取", async () => {
  let clock = 1_000_000;
  const storage = memoryStorage();
  const cache = CAPS.createCapabilityCache({ storage, now: () => clock });
  const capabilities = { "claude-opus-5-5": { maxTokens: 128000, thinking: {}, efforts: ["low"], structuredOutputs: true } };

  assert.deepEqual(await cache.lookup(anthropicSettings), { fresh: false, model: null });
  await cache.save(anthropicSettings, capabilities);
  assert.deepEqual(await cache.lookup(anthropicSettings), { fresh: true, model: capabilities["claude-opus-5-5"] });
  assert.deepEqual(
    await cache.lookup({ ...anthropicSettings, aiModel: "claude-unlisted" }),
    { fresh: true, model: null },
    "列表里没有的模型不用重新拉",
  );
  assert.deepEqual(
    await cache.lookup({ ...anthropicSettings, aiBaseUrl: "https://gateway.example.com" }),
    { fresh: false, model: null },
    "换了地址不沿用",
  );

  clock += CAPS.TTL_MS + 1;
  assert.equal((await cache.lookup(anthropicSettings)).fresh, false);
});

test("拉取失败的记录只保留一小时；只留最近的几个地址；存储出错不抛", async () => {
  let clock = 0;
  const storage = memoryStorage();
  const cache = CAPS.createCapabilityCache({ storage, now: () => clock });
  await cache.save(anthropicSettings, {}, { failed: true });
  assert.equal((await cache.lookup(anthropicSettings)).fresh, true);
  clock += CAPS.FAILURE_TTL_MS + 1;
  assert.equal((await cache.lookup(anthropicSettings)).fresh, false);

  for (let i = 0; i < 12; i += 1) {
    clock += 1;
    await cache.save({ ...anthropicSettings, aiBaseUrl: `https://gw${i}.example.com` }, {});
  }
  const stored = storage.data[CAPS.CAPABILITY_STORAGE_KEY] as Record<string, unknown>;
  assert.equal(Object.keys(stored).length, 8);
  assert.ok(stored[await cacheAddress("https://gw11.example.com")], "最新的留着");
  assert.equal(stored[await cacheAddress("https://gw0.example.com")], undefined, "最旧的淘汰");

  const broken = CAPS.createCapabilityCache({
    storage: {
      get: async () => {
        throw new Error("No SW");
      },
      set: async () => {
        throw new Error("No SW");
      },
    },
  });
  assert.deepEqual(await broken.lookup(anthropicSettings), { fresh: false, model: null });
  await assert.doesNotReject(() => broken.save(anthropicSettings, {}));
});

test("后台的能力查询：缓存命中不拉，并发请求只拉一次，非 Anthropic 不拉", async () => {
  const storage = memoryStorage();
  let lists = 0;
  const { promise: gate, resolve: release } = deferred();
  const resolve = CAPS.createCapabilityResolver({
    storage,
    send: consented(async () => {
      lists += 1;
      await gate;
      return page([modelInfo("claude-opus-5-5", { disabled: false, betweenTools: false })]);
    }),
  });

  assert.equal(await resolve(openaiSettings), null);
  assert.equal(lists, 0);

  const pending = [resolve(anthropicSettings), resolve(anthropicSettings), resolve(anthropicSettings)];
  release();
  const results = await Promise.all(pending);
  assert.equal(lists, 1, "几个分块同时请求只拉一次列表");
  for (const result of results) assert.equal(result?.thinking?.disabled, false);

  await resolve(anthropicSettings);
  assert.equal(lists, 1, "缓存还新鲜，不再拉");
  assert.equal(await resolve({ ...anthropicSettings, aiModel: "claude-unlisted" }), null);
  assert.equal(lists, 1);
});

test("核对同意的 GET：版本对得上才发，对不上报 NO_DATA_CONSENT，不发", async () => {
  const sent: unknown[][] = [];
  let version: unknown = 2;
  const get = CAPS.createConsentGuardedGetter({
    getSettings: async () => ({ dataConsentVersion: version, dataConsentFingerprint: "指纹" }),
    settingsRules: { dataConsentVersion: 2, dataConsentFingerprint: "指纹", dataConsentError: "请先确认数据说明" },
    send: async (...args) => {
      sent.push(args);
      return "回复";
    },
  });
  const request: ModelsRequest = { url: "https://api.example.com/models", headers: {} };

  assert.equal(await get(request, anthropicSettings), "回复");
  assert.deepEqual(sent, [[request, anthropicSettings]]);

  for (version of [0, 1, 3, undefined]) {
    await assert.rejects(() => get(request, anthropicSettings), { code: "NO_DATA_CONSENT", message: "请先确认数据说明" });
  }
  assert.equal(sent.length, 1);
});

test("能力查询只收核对过同意的 GET，裸的 GET 过不了类型检查", () => {
  const rawGetterRefused: CAPS.ModelsSend extends CAPS.CapabilityResolverDeps["send"] ? false : true = true;
  assert.equal(rawGetterRefused, true);
});

test("后台的能力查询：拉取失败返回 null，一小时内不再重试", async () => {
  let clock = 0;
  let lists = 0;
  const logs: unknown[][] = [];
  const resolve = CAPS.createCapabilityResolver({
    storage: memoryStorage(),
    now: () => clock,
    log: (...args) => logs.push(args),
    send: consented(async () => {
      lists += 1;
      throw Object.assign(new Error("not found"), { status: 404 });
    }),
  });
  assert.equal(await resolve(anthropicSettings), null);
  assert.equal(await resolve(anthropicSettings), null);
  assert.equal(lists, 1);
  assert.equal(logs.length, 1);
  clock += CAPS.FAILURE_TTL_MS + 1;
  await resolve(anthropicSettings);
  assert.equal(lists, 2);
});

test("后台的 GET 带鉴权头，非 2xx 抛出带 status 的错误", async () => {
  const seen: { url: string; init: JsonFetchInit }[] = [];
  const get = CAPS.createJsonGetter(async (url, init) => {
    seen.push({ url, init });
    return url.includes("bad")
      ? { ok: false, status: 401, json: async () => ({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }) }
      : { ok: true, status: 200, json: async () => ({ data: [] }) };
  });
  assert.deepEqual(await get({ url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": "k" } }), { data: [] });
  assert.equal(seen[0]?.init.headers["x-api-key"], "k");
  assert.ok(seen[0]?.init.signal, "带超时信号");
  await assert.rejects(
    () => get({ url: "https://bad.example.com/v1/models", headers: {} }),
    (error: ProviderError) => error.status === 401 && error.message === "invalid x-api-key",
  );
});

test("后台读取模型能力同样不跟随重定向", async () => {
  const inits: JsonFetchInit[] = [];
  const settings = gatewaySettings("https://relay.example.com");
  const send = CAPS.createJsonGetter(async (_url, init) => {
    inits.push(init);
    return opaqueRedirect();
  });
  await assert.rejects(
    CAPS.listModels({ settings, send: consented(send) }),
    (error: ProviderError) => error.code === "AI_REDIRECT_BLOCKED",
  );
  assert.deepEqual(inits.map((init) => init.redirect), ["manual"]);
});

test("拉模型列表：本机地址回空的 403 算来源被拒；带说明的 403（JSON 或纯文本）仍按密钥错误，和模型请求的判断一致", async () => {
  const local: AiSettings = { protocol: PROTOCOLS.OPENAI, aiBaseUrl: "http://localhost:11434/v1", aiApiKey: "", aiModel: "local-model" };
  const request = { url: "http://localhost:11434/v1/models", headers: {} };
  const failed = (body: string) =>
    CAPS.createJsonGetter(async () => ({ ok: false, status: 403, json: async () => JSON.parse(body), text: async () => body }))(request, local).then(
      () => assert.fail("应当报错"),
      (error: ProviderError) => error,
    );
  assert.equal((await failed("")).code, "AI_LOCAL_ORIGIN_REJECTED");
  assert.equal((await failed("<html>403</html>")).code, "AI_LOCAL_ORIGIN_REJECTED");
  const plain = await failed("this key cannot use the model");
  assert.equal(plain.code, undefined);
  assert.equal(plain.message, "this key cannot use the model");
  assert.equal((await failed(JSON.stringify({ error: { message: "no access" } }))).code, undefined);
});

test("模型能力的报错同样脱敏", async () => {
  const settings = gatewaySettings("https://relay.example.com");
  const send = CAPS.createJsonGetter(async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { message: `invalid x-api-key ${KEY}` } }),
  }));
  const error = (await CAPS.listModels({ settings, send: consented(send) }).catch((caught: unknown) => caught)) as ProviderError;
  assert.equal(error.status, 401);
  assert.equal(error.message, "invalid x-api-key [已隐藏的密钥]");
});

test("2xx 的响应体读失败时抛出，不当成空列表", async () => {
  const send = CAPS.createJsonGetter(async () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("响应体不完整");
    },
  }));
  await assert.rejects(() => send({ url: "https://api.example.com/v1/models", headers: {} }, undefined), SyntaxError);
});

test("统一能力形状：Anthropic 有模型列表的能力时按能力，没有时按型号名；关不掉、能调的档位、结构化输出和输出上限", () => {
  const claude = {
    maxTokens: 64000,
    thinking: { disabled: false, betweenTools: true, adaptive: true },
    efforts: ["low", "medium", "high", "xhigh", "max"],
    structuredOutputs: true,
  };
  const official = { protocol: PROTOCOLS.ANTHROPIC, host: "api.anthropic.com" } as const;
  assert.deepEqual(CAPS.resolveCapabilities({ ...official, model: "claude-sonnet-5-5", claude }), {
    canDisableThinking: true,
    efforts: ["off", "low", "medium", "high"],
    imageInput: true,
    jsonSchema: true,
    maxOutput: 64000,
  });
  assert.deepEqual(CAPS.resolveCapabilities({ ...official, model: "claude-opus-5-5" }), {
    canDisableThinking: false,
    efforts: ["low", "medium", "high"],
    imageInput: true,
    jsonSchema: true,
  });
  // 兼容地址不按型号名开结构化输出；认不出的型号什么都不知道。
  const relay = { protocol: PROTOCOLS.ANTHROPIC, host: "gateway.example.com" } as const;
  assert.equal(CAPS.resolveCapabilities({ ...relay, model: "claude-opus-5-5" }).jsonSchema, false);
  assert.deepEqual(CAPS.resolveCapabilities({ ...relay, model: "relay-x" }), {
    canDisableThinking: "unknown",
    efforts: [],
    imageInput: "unknown",
    jsonSchema: false,
  });
});

test("统一能力形状：放宽记忆和探测结果算进去，关思考被拒过的算关不掉，结构化输出被拒过的不再算", () => {
  const input = { protocol: PROTOCOLS.ANTHROPIC, host: "api.anthropic.com", model: "claude-sonnet-5" } as const;
  const relaxed = CAPS.resolveCapabilities({ ...input, relax: { thinking: true, format: true } });
  assert.equal(relaxed.canDisableThinking, false);
  assert.deepEqual(relaxed.efforts, ["low", "medium", "high"]);
  assert.equal(relaxed.jsonSchema, false);
  assert.equal(CAPS.resolveCapabilities({ ...input, probed: { imageInput: false } }).imageInput, false);

  const responses = { protocol: PROTOCOLS.RESPONSES, host: "api.openai.com" } as const;
  assert.deepEqual(CAPS.resolveCapabilities({ ...responses, model: "gpt-5.5" }), {
    canDisableThinking: true,
    efforts: ["off", "low", "medium", "high"],
    imageInput: true,
    jsonSchema: true,
  });
  assert.deepEqual(CAPS.resolveCapabilities({ ...responses, model: "gpt-5.5", relax: { effort: true } }).efforts, [], "档位参数被拒过");
});

test("统一能力形状：兼容协议按域名和型号，DeepSeek 只有低高两档，Google 的新型号关不掉，别的服务不知道", () => {
  const chat = (host: string, model: string) => CAPS.resolveCapabilities({ protocol: PROTOCOLS.OPENAI, host, model });
  assert.deepEqual(chat("api.deepseek.com", "deepseek-flash"), {
    canDisableThinking: true,
    efforts: ["off", "low", "high"],
    imageInput: "unknown",
    jsonSchema: false,
  });
  const google = "generativelanguage.googleapis.com";
  assert.deepEqual(chat(google, "gemini-3.8-flash"), {
    canDisableThinking: false,
    efforts: ["low", "medium", "high"],
    imageInput: true,
    jsonSchema: false,
  });
  assert.deepEqual(chat(google, "gemini-2.5-flash").efforts, ["off", "low", "medium", "high"]);
  assert.deepEqual(chat("notdeepseek.com", "deepseek-flash").efforts, [], "形近的域名不算");
  assert.deepEqual(chat("gateway.example.com", "gemini-3.8-flash"), {
    canDisableThinking: "unknown",
    efforts: [],
    imageInput: "unknown",
    jsonSchema: false,
  });
});

test("并发读取不同模型时，晚返回的旧缓存不能让同一地址再拉一次列表", async () => {
  const local = memoryStorage();
  const slow = deferred();
  let reads = 0;
  let lists = 0;
  const resolve = CAPS.createCapabilityResolver({
    storage: {
      ...local,
      async get(key) {
        const snapshot = local.get(key);
        if (lists === 0 && ++reads === 2) await slow.promise;
        return snapshot;
      },
    },
    send: consented(async () => {
      lists += 1;
      return page([modelInfo(anthropicSettings.aiModel, { disabled: false, betweenTools: false })]);
    }),
  });
  const first = resolve(anthropicSettings);
  const other = resolve({ ...anthropicSettings, aiModel: "claude-unlisted" });
  assert.equal((await first)?.thinking?.disabled, false);
  slow.resolve();
  assert.equal(await other, null);
  assert.equal(lists, 1);
});
