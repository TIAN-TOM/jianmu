// 模型服务的接线：传输层按设置规则建，主机权限只查不申请，参数放宽记在会话存储里，模型能力只经核对过同意的 GET 读，
// 写缓存都过清除闸门。路由和服务只拿到这里给的几个入口，拿不到不核对同意的发送。
import {
  createCapabilityCache,
  createCapabilityResolver,
  createConsentGuardedGetter,
  createJsonGetter,
  listModels as listModelPages,
  resolveCapabilities,
  type JsonFetch,
  type JsonFetchInit,
  type JsonResponse,
  type ModelCapabilities,
} from "../core/ai/capabilities.ts";
import {
  PROTOCOLS,
  createRelaxMemory,
  isLocalBaseUrl,
  hostOf,
  planEffort,
  type AiSettings,
  type ClaudeCapabilities,
  type EffortPlan,
  type ProviderError,
  type TokenUsage,
  withEnglish,
} from "../core/ai/provider/index.ts";
import {
  aiErrorResponse,
  createAiTransport,
  serviceSaid,
  type AiFetchInit,
  type AiTransport,
  type AiTransportDeps,
  type CompletionRequest,
  type CompletionResult,
  type TransportResponse,
  type TransportSettingsRules,
} from "../core/ai/transport/index.ts";
import { WIRING_HANT } from "./ai-hant.ts";
import type { ClearGuard } from "../core/clear-guard.ts";
import { fail, ok, type Failure, type Result } from "../core/errors.ts";
import { AI_ERROR_TEXT, type AiErrorCode } from "../core/errors/ai.ts";
import { dataConsentGiven } from "../core/consent.ts";
import type { Effort } from "../core/ai/effort-level.ts";
import { inLang, outputLangOf, resolveOutputLang, type OutputLang } from "../core/output-lang.ts";
import { sha256Hex } from "../core/task-keys.ts";
import { budgetEffort, type FrozenGen } from "../core/tasks.ts";
import { keepAliveBudget } from "../platform/keepalive.ts";
import type { Permissions } from "../platform/permissions.ts";
import { FRAME_PROMPT_FILE } from "../shared/frame-slot.ts";
import type { LoadedSettings, SettingsStore } from "../platform/settings-store.ts";
import type { ExtensionStorage } from "../platform/storage.ts";
import type {
  ConfigCheckView,
  EffortPreviewItem,
  EffortPreviewView,
  ModelListView,
  TestConnectionView,
} from "../shared/messages/ai.ts";
import {
  EFFORT_TIMEOUT_SECONDS,
  effortForFeature,
  FEATURE_MODEL_SLOTS,
  modelForFeature,
  originOf,
  settingsRules as SETTINGS_RULES,
  validateForSave,
  type FeatureSlotId,
} from "../shared/settings-schema.ts";
import { createUsageLog } from "./usage.ts";

/** 模型请求和模型列表共用的 fetch：浏览器的 fetch 两种都满足。 */
export type ModelServiceFetch = (url: string, init: AiFetchInit | JsonFetchInit) => Promise<TransportResponse & JsonResponse>;

/** 构建时内联的提示词全文，按文件名取。 */
export type PromptTable = Readonly<Record<string, string>>;

export interface AiWiringDeps {
  readonly settings: Pick<SettingsStore, "load">;
  readonly storage: Pick<ExtensionStorage, "local" | "session">;
  readonly permissions: Pick<Permissions, "contains">;
  readonly fetch: ModelServiceFetch;
  readonly clearGuard: ClearGuard;
  readonly prompts: PromptTable;
  /** 默认是设置模块的那一份；超时、同意版本都按它来。 */
  readonly settingsRules?: TransportSettingsRules;
  readonly now?: () => number;
  /** 浏览器的界面语言，语言设置是跟随浏览器时用。 */
  readonly uiLanguage: () => string;
}

/** 服务发模型请求的入口：一个任务一份，按任务创建时取定的配置发；不给 lang 时用任务取定的语言。 */
export interface TaskAi {
  readonly requestAiCompletion: (request: Omit<CompletionRequest, "feature" | "lang"> & { readonly lang?: OutputLang }) => Promise<CompletionResult>;
}

export interface AiWiring {
  /** 配置够不够发起一次请求。只回能不能用和给用户看的提示，不带设置和密钥。 */
  readonly abortRequests?: () => void;
  readonly configCheck: () => Promise<ConfigCheckView>;
  /** 按当前设置发一次模型请求，功能另选了模型就用那个；推理强度按请求里给的，不给就是关。 */
  readonly requestAiCompletion: (request: CompletionRequest) => Promise<CompletionResult>;
  /** 建任务时取定这项功能的生成配置：服务地址、实际要用的模型、实际生效的推理档位、提示词版本、写内容用的语言。档位按发请求时同一份模型能力算。 */
  readonly freeze: (feature: FeatureSlotId, options?: { readonly localOnly?: boolean }) => Promise<FrozenGen>;
  /** 给一个任务的入口：地址、模型、推理档位按冻结的那份，跑到一半改设置不跟着变。 */
  readonly forTask: (frozen: FrozenGen) => TaskAi;
  /**
   * 每项功能实际生效的推理档位，设置页显示用。只用本机的映射表、已缓存的模型能力和放宽记忆算，
   * 不发任何请求。requested 是表单上还没保存的选择，没给的功能按已保存的设置。
   */
  readonly effortPreview: (requested?: Readonly<Partial<Record<FeatureSlotId, Effort>>>) => Promise<EffortPreviewView>;
  /** 按已保存的设置拉模型列表，顺带把模型能力存起来。 */
  readonly listModels: () => Promise<Result<ModelListView>>;
  /** 发一个很小的请求看模型能不能回话。只发一次，不加码重试，参数被拒时照样放宽。 */
  readonly testConnection: (feature?: FeatureSlotId) => Promise<Result<TestConnectionView>>;
  /** 现在设置的语言加上浏览器界面语言，解析出模型写内容用的语言。 */
  readonly outputLang: () => Promise<OutputLang>;
  /** 服务要用的提示词。读不到就报错，不发空提示词。 */
  readonly prompt: (file: string) => string;
  /** 冻结的这份配置下模型的能力，只用本机缓存、型号表和放宽记忆，不发请求。看图那一项另有探测结果时以探测为准，见 image-support.ts。 */
  readonly capabilities: (frozen: FrozenGen) => Promise<ModelCapabilities>;
}

// 关不掉思考的模型，思考也算在预算里，给少了可能还没写出正文就用完了。上限本身不收费，按实际生成计费。
const TEST_MAX_TOKENS = 1024;
const TEST_REPLY_CHARS = 30;

const AI_CODES: ReadonlySet<string> = new Set(Object.keys(AI_ERROR_TEXT));

// 每项功能用哪份提示词；提示词的版本就是它全文的指纹，改了提示词，旧任务的结果不算等价。
// 画面分析那一项只在构建开关打开时有，开关关着的构建里没有这个功能槽。
const FEATURE_PROMPTS = {
  analysis: "skim/chapters.md",
  verdict: "skim/verdict.md",
  rewrite: "study/translation.md",
  tidy: "study/tidy.md",
  qa: "common/qa.md",
  notes: "study/note-polish.md",
  explain: "study/explain.md",
  ...(FEATURE_FRAME_EXPLAIN ? { frame: FRAME_PROMPT_FILE } : {}),
} as Readonly<Record<FeatureSlotId, string>>;

// 后台自己写的说明，简体、英文各一份，繁体那份放 ai-hant.ts。英文、繁体挂在错误的 messageEn、messageHant 上，到 aiFailure 按语言挑。
// 测试连接发的那句话也按语言写：模型照着回的那个词原样显示在设置页上。
const WIRING_TEXT = {
  zh: {
    addressChanged: "任务开始后，API 地址或密钥状态发生了变化。请检查设置后重试。",
    badAddress: "API 地址无效，请到设置页检查。",
    noPermission: (origin: string) => `简幕还没有访问 ${origin} 的权限。请在设置页点击「保存」，按提示授权。`,
    noKey: "请先在设置页填写 API 密钥。",
    testPrompt: "回复两个字：可用",
  },
  en: {
    addressChanged: "The API address or key status changed during this task. Check your settings and try again.",
    badAddress: "The API address isn't valid. Check it in settings.",
    noPermission: (origin: string) => `Jianmu doesn’t have permission to access ${origin}. Select “Save” in settings, then allow access when prompted.`,
    noKey: "Enter your API key in settings first.",
    testPrompt: "Reply with one word: OK",
  },
};

export type WiringText = (typeof WIRING_TEXT)["zh"];

const wiringText = (lang: OutputLang): WiringText => inLang<WiringText>(lang, WIRING_TEXT.zh, WIRING_TEXT.en, WIRING_HANT);

function codedError(code: AiErrorCode, pick: (text: WiringText) => string): ProviderError {
  return withEnglish(Object.assign(new Error(pick(wiringText("zh"))), { code }), pick(wiringText("en")), pick(wiringText("zh-Hant")));
}

/**
 * 传输层的错误换成结果。说明来自传输层，带密钥的地方已经脱敏；认不出的错误只回码，不带说明。
 * 模型服务的限流单独一个码，和视频网站的限流分开。说明按 lang 写；lang 必传，说明会原样显示在界面上，漏传就会在英文、繁体界面里露出简体。
 */
export function aiFailure(error: unknown, lang: OutputLang): Failure {
  const { error: raw, message } = aiErrorResponse(error, lang);
  const code = raw === "RATE_LIMITED" ? "AI_RATE_LIMITED" : raw;
  const failure = AI_CODES.has(code) && code !== "AI_REQUEST_FAILED" ? fail(code as AiErrorCode, message) : fail("AI_REQUEST_FAILED");
  // 服务的原话另放一项，界面在三段式下面显示；认不出的错误也带，它往往正是说明。
  const said = serviceSaid(error, lang);
  return said ? { ...failure, said } : failure;
}

type BudgetGen = Pick<FrozenGen, "effort" | "requestedEffort">;

/** 任务每次模型请求的硬超时：按选的和实际的两档中高的那档查档位表。 */
function hardTimeoutMs(gen: BudgetGen): number {
  return EFFORT_TIMEOUT_SECONDS[budgetEffort(gen)] * 1000;
}

/** 一个任务的保活预算，由它的硬超时推出来；任务运行器和笔记润色都用这一个。 */
export function taskKeepAliveMs(gen: BudgetGen): number {
  return keepAliveBudget(hardTimeoutMs(gen));
}

// 传给传输层的硬超时：中档以上按档位放宽，关和低档不传，用设置规则里的默认值。
function taskTimeoutMs(gen: BudgetGen): number | undefined {
  return EFFORT_TIMEOUT_SECONDS[budgetEffort(gen)] > EFFORT_TIMEOUT_SECONDS.off ? hardTimeoutMs(gen) : undefined;
}

// 冻结的地址和现在的对不上：密钥属于现在的地址，按冻结的地址取不到，按配置错误收尾。
// 直接报错，不靠清空密钥让校验去拦：本机地址可以不填密钥，清空了照样能发，会把任务发到新地址。
function frozenSettings(current: LoadedSettings, frozen: FrozenGen): LoadedSettings {
  if (current.aiBaseUrl !== frozen.baseUrl || current.keyLocked || (frozen.keyEpoch !== undefined && frozen.keyEpoch !== (current.keyEpoch ?? ""))) {
    throw codedError("NO_AI_CONFIG", (text) => text.addressChanged);
  }
  return { ...current, aiModel: frozen.model, featureModels: {} };
}

export function createAiWiring(deps: AiWiringDeps): AiWiring {
  const { settings, storage, permissions, clearGuard, prompts, now } = deps;
  const uiLanguage = deps.uiLanguage;
  const rules = deps.settingsRules ?? SETTINGS_RULES;
  const load = settings.load;

  // 只查不申请：申请权限要用户手势，只能在设置页里点。
  async function ensureHostPermission(baseUrl: string): Promise<void> {
    const origin = originOf(baseUrl);
    if (!origin) throw codedError("INVALID_BASE_URL", (text) => text.badAddress);
    if (!(await permissions.contains(origin))) {
      throw codedError("NEED_HOST_PERMISSION", (text) => text.noPermission(origin));
    }
  }

  let network = new AbortController();
  const guardedFetch: ModelServiceFetch = (url,init) => deps.fetch(url,{...init,signal:AbortSignal.any([init.signal,network.signal])});
  const jsonFetch: JsonFetch = guardedFetch;
  const consentedGet = createConsentGuardedGetter({ getSettings: load, settingsRules: rules, send: createJsonGetter(jsonFetch) });
  const capabilityCache = createCapabilityCache({ storage: storage.local, clearGuard, now });
  const shared = {
    ensureHostPermission,
    settingsRules: rules,
    fetch: guardedFetch,
    // 后台被回收后醒来不必重新挨一次参数被拒；关掉浏览器才清空。
    relaxMemory: createRelaxMemory({ storage: storage.session, clearGuard }),
    getModelCapabilities: createCapabilityResolver({ storage: storage.local, send: consentedGet, clearGuard, now }),
  };
  const build = (getSettings: () => Promise<AiSettings>, timeoutMs?: number, onUsage?: AiTransportDeps["onUsage"]): AiTransport =>
    createAiTransport({ ...shared, getSettings, timeoutMs, onUsage });
  // 测试连接和不按任务发的请求不记用量，只记任务里真正干活的那些。
  const transport = build(load);
  const usageLog = createUsageLog({ storage: storage.session, clearGuard });

  // 本机缓存里的模型能力，过期或没有就是 null，按型号名判断。
  async function cachedCapabilities(settings: LoadedSettings): Promise<ClaudeCapabilities | null> {
    return settings.protocol === PROTOCOLS.ANTHROPIC ? (await capabilityCache.lookup(settings)).model : null;
  }

  // 设置页预览只读本机，不像发请求前那样去拉列表。
  const localPlan = (current: LoadedSettings, model: string, requested: Effort): Promise<EffortPlan> =>
    planWith(current, model, requested, cachedCapabilities({ ...current, aiModel: model }));

  // 建任务时和发请求用同一个能力查询：缓存新鲜就用缓存，不新鲜时像发请求前那样拉一次（只有 Anthropic 协议会拉），
  // 拉回来进缓存，紧接着的请求直接命中，所以记下的档位就是请求实际用的档位。没有主机权限（只查不申请）、
  // 没同意数据说明、拉不到时按缓存或型号名算。
  const sendPlan = (current: LoadedSettings, model: string, requested: Effort): Promise<EffortPlan> => {
    const settings = { ...current, aiModel: model };
    const claude = Promise.resolve()
      .then(() => ensureHostPermission(settings.aiBaseUrl))
      .then(() => shared.getModelCapabilities(settings))
      .catch(() => cachedCapabilities(settings));
    return planWith(current, model, requested, claude);
  };

  async function planWith(
    current: LoadedSettings,
    model: string,
    requested: Effort,
    capabilities: Promise<ClaudeCapabilities | null>,
  ): Promise<EffortPlan> {
    const settings = { ...current, aiModel: model };
    const claude = await capabilities;
    await shared.relaxMemory.ready();
    const host = hostOf(current.aiBaseUrl);
    const relax = shared.relaxMemory.recall(settings, requested);
    const caps = resolveCapabilities({ protocol: current.protocol, host, model, claude, relax });
    return planEffort({ protocol: current.protocol, host, model, requested, caps });
  }

  // 设置页上显示的说明用哪种语言：和模型写的内容同一个设置。读不出设置时按简体。
  const shownLang = (): Promise<OutputLang> => load().then((current) => resolveOutputLang(current.language, uiLanguage()), () => "zh" as const);

  async function listModels(): Promise<Result<ModelListView>> {
    try {
      const current = await load();
      const base = validateForSave(current, "zh");
      if (!base.ok) {
        const english = validateForSave(current, "en").errors.join(" ");
        const hant = validateForSave(current, "zh-Hant").errors.join(" ");
        throw withEnglish(Object.assign(new Error(base.errors.join(" ")), { code: "INVALID_BASE_URL" }), english, hant);
      }
      if (current.keyLocked || (!current.aiApiKey && !isLocalBaseUrl(current.aiBaseUrl))) throw codedError("NO_AI_CONFIG", (text) => text.noKey);
      await ensureHostPermission(current.aiBaseUrl);
      // 拉列表要等网络，这期间清除了缓存就不把能力写回去。
      const since = clearGuard.epoch();
      const { ids, capabilities } = await listModelPages({ settings: current, send: consentedGet });
      if (current.protocol === PROTOCOLS.ANTHROPIC) await capabilityCache.save(current, capabilities, { since });
      return ok({ ids });
    } catch (error) {
      return aiFailure(error, await shownLang());
    }
  }

  async function testConnection(feature?: FeatureSlotId): Promise<Result<TestConnectionView>> {
    const lang = await shownLang();
    try {
      const result = await transport.requestAiCompletion({
        feature,
        messages: [{ role: "user", content: wiringText(lang).testPrompt }],
        maxTokens: TEST_MAX_TOKENS,
        selfRetry: false,
        lang,
      });
      const reply = result.text.trim().slice(0, TEST_REPLY_CHARS);
      return ok({ model: result.settings.aiModel, reply, ...(result.truncated ? { truncated: true as const } : {}) });
    } catch (error) {
      return aiFailure(error, lang);
    }
  }

  const promptVersions = new Map<string, Promise<string>>();
  const promptVersion = (file: string): Promise<string> => {
    let version = promptVersions.get(file);
    if (!version) {
      version = sha256Hex(prompt(file)).then((hex) => hex.slice(0, 16));
      promptVersions.set(file, version);
    }
    return version;
  };

  function prompt(file: string): string {
    if (!Object.hasOwn(prompts, file)) throw new Error(`没有这份提示词：${file}`);
    return prompts[file] ?? "";
  }

  return {
    abortRequests() {
      network.abort();
      network = new AbortController();
    },
    async configCheck() {
      const settings = await load();
      // 提示按界面语言写；缺的是什么直接看设置，不认提示的文字。
      const { ok: ready, errors } = rules.validate(settings, resolveOutputLang(settings.language, uiLanguage()));
      if (ready) return { ready, errors: [...errors] };
      const needsConsent = !dataConsentGiven(rules.normalize(settings), rules);
      // 只缺密钥：补上一个密钥就够了，说明服务商、模型和同意都在，是以前配好过的。本机服务不要密钥，不会落到这里。
      // 只缺同意：没同意，而且提示只有这一条。
      const missing = settings.keyLocked ? "locked" : rules.validate({ ...settings, aiApiKey: "-" }, "zh").ok ? "key" : needsConsent && errors.length === 1 ? "consent" : null;
      return { ready, errors: [...errors], ...(missing ? { missing } : {}), ...(needsConsent ? { needsConsent } : {}) };
    },
    requestAiCompletion: (request) => transport.requestAiCompletion(request),
    async freeze(feature, { localOnly = false } = {}) {
      const current = await load();
      const model = modelForFeature(current, feature);
      const requested = effortForFeature(current, feature);
      // 卡片翻译尚未登记和限频时只看本机能力，不能为准备一项可能被拒绝的任务联网。
      const { effective } = await (localOnly ? localPlan : sendPlan)(current, model, requested);
      return {
        feature,
        ...(current.keyEpoch ? {keyEpoch:current.keyEpoch} : {}),
        baseUrl: current.aiBaseUrl,
        model,
        effort: effective,
        ...(effective === requested ? {} : { requestedEffort: requested }),
        promptVersion: await promptVersion(FEATURE_PROMPTS[feature]),
        outputLang: resolveOutputLang(current.language, uiLanguage()),
      };
    },
    forTask(frozen) {
      const effort = frozen.requestedEffort ?? frozen.effort;
      const since = clearGuard.epoch();
      const onUsage = (usage: TokenUsage, sent: Pick<EffortPlan, "effective" | "note">): void =>
        void usageLog.record(frozen.feature, { model: frozen.model, effort: sent.effective, ...(sent.note ? { note: sent.note } : {}), usage }, since);
      const bound = build(async () => frozenSettings(await load(), frozen), taskTimeoutMs(frozen), onUsage);
      // 重试时的进度和报错默认按冻结的语言写，服务没传 lang 也不会在英文、繁体界面里露出简体。
      return { requestAiCompletion: (request) => bound.requestAiCompletion({ lang: outputLangOf(frozen), ...request, feature: frozen.feature, effort }) };
    },
    async effortPreview(requested = {}) {
      const current = await load();
      const used = await usageLog.read();
      const items: EffortPreviewItem[] = [];
      for (const { id } of FEATURE_MODEL_SLOTS) {
        const model = modelForFeature(current, id);
        const plan = await localPlan(current, model, requested[id] ?? effortForFeature(current, id));
        const lastUsage = used[id];
        items.push({
          feature: id,
          model,
          requested: plan.requested,
          effective: plan.effective,
          ...(plan.note ? { note: plan.note } : {}),
          ...(lastUsage ? { lastUsage } : {}),
        });
      }
      return { items };
    },
    listModels,
    testConnection,
    outputLang: async () => resolveOutputLang((await load()).language, uiLanguage()),
    prompt,
    async capabilities(frozen) {
      const current = await load();
      const settings = { ...current, aiBaseUrl: frozen.baseUrl, aiModel: frozen.model };
      const claude = await cachedCapabilities(settings);
      await shared.relaxMemory.ready();
      const relax = shared.relaxMemory.recall(settings, frozen.requestedEffort ?? frozen.effort);
      return resolveCapabilities({ protocol: current.protocol, host: hostOf(frozen.baseUrl), model: frozen.model, claude, relax });
    },
  };
}
