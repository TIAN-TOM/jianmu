// 协议层给用户看的说明：地址校验、重定向、工作区密钥、空响应的诊断。简体那份定形状，英文、繁体那份少一条、多一条或签名不一样，类型检查就报错。
// 错误照旧用简体说明（message），英文、繁体挂在不可枚举的 messageEn、messageHant 上，到要显示的地方按语言挑：错误和诊断会按可枚举字段编码进黄金样本和存储，
// 加别的语言不该改变它们。模块顶层只放字面量和函数。
import { inLang, type OutputLang } from "../../output-lang.ts";
import { HIDDEN_HANT, PROVIDER_HANT } from "./text-hant.ts";

const PROVIDER_ZH = {
  baseUrlMissing: "请填写 API 地址。",
  baseUrlNotUrl: "API 地址不是有效的 URL。",
  baseUrlNotHttps: "API 地址要以 https:// 开头。只有本机地址（localhost、127.0.0.1）可以用 http://。",
  baseUrlIpv6: "简幕不支持直接填写 IPv6 地址，请改用域名。",
  baseUrlBad: "API 地址无效，请到设置页检查。",
  redirected: (baseUrl: string) =>
    `${baseUrl} 要求将请求重定向到其他地址。为保护 API 密钥，简幕没有转发请求。请在设置页改用服务商提供的最终 API 地址。`,
  workspaceRequired:
    "这个 Anthropic 密钥没有限定工作区，每个请求都要另外带上工作区 ID，简幕不支持。"
    + "请在 Claude Console 新建一个密钥，创建时选定一个工作区（例如 Default），再填到设置页。",
  statusOnly: (status: number) => `服务返回 ${status}`,
  streamError: "服务在返回途中报了错。",
  reasoningOnlyLocked: "模型只返回了推理过程，没有回复内容。这个模型无法关闭推理。请重试，或在设置页的「按功能选模型」中为这项功能更换模型。",
  reasoningOnly: "模型只返回了推理过程，没有回复内容。请在设置页换用非推理模型。",
  anthropicGotOpenAi: "响应看起来是 OpenAI 格式，但当前选的是 Anthropic 协议。请到设置页把「API 协议」改成 OpenAI 兼容。",
  openAiGotAnthropic: "响应看起来是 Anthropic 格式，但当前选的是 OpenAI 兼容协议。请到设置页把「API 协议」改成 Anthropic。",
  noChoices: "响应里没有 choices 字段，这个地址可能不是 OpenAI 兼容接口。请到设置页核对 API 地址与协议。",
  thinkingTruncatedLocked:
    "模型在推理时达到了输出长度限制，未能生成回复。这个模型无法关闭推理。请在设置页的「按功能选模型」中为这项功能更换模型。生成概览时，也可以把「概览分块」改为「较短」。",
  thinkingTruncated: "模型在回复前已达到输出长度限制，可能是推理过程用完了可用的 token。请试试非推理模型。",
  truncated: "回复已达到输出长度限制，内容不完整。请试试回复更简短的模型。",
  quotaOnThinkingLocked:
    "模型在推理时用完了所有输出 token，未能生成回复。这个模型无法关闭推理。请在设置页的「按功能选模型」中为这项功能更换模型。生成概览时，也可以把「概览分块」改为「较短」。",
  quotaOnThinking: "模型在推理时用完了所有输出 token，未能生成回复。请试试非推理模型。",
  empty: "模型返回了空内容，请重试。",
  notResponses: "响应不是 Responses 格式，这个地址可能只支持 Chat Completions 或 Anthropic。请到设置页核对「API 协议」。",
  noOutput: "响应里没有 output 字段，这个地址可能不支持 Responses 接口。请到设置页核对 API 地址与协议。",
  quotaOnReasoning: "模型在推理时用完了所有输出 token，未能生成回复。请试试推理用量更少的模型。",
  contentFiltered: "服务商的内容过滤机制拦截了回复，没有返回正文。",
  generationFailed: "模型生成失败，请重试。",
  generationFailedWith: (said: string) => `模型生成失败，服务返回：${said}`,
  reasoningOnlyResponses: "模型只返回了推理过程，没有回复内容。请试试推理用量更少的模型。",
};

export type ProviderText = typeof PROVIDER_ZH;

const PROVIDER_EN: ProviderText = {
  baseUrlMissing: "Enter an API address.",
  baseUrlNotUrl: "The API address isn't a valid URL.",
  baseUrlNotHttps: "The API address must start with https://. Only local addresses (localhost, 127.0.0.1) can use http://.",
  baseUrlIpv6: "Jianmu doesn’t accept IPv6 addresses directly. Use a domain name instead.",
  baseUrlBad: "The API address isn't valid. Check it in settings.",
  redirected: (baseUrl) =>
    `${baseUrl} redirected the request to another address. Jianmu doesn't follow redirects, so your API key isn't passed on. In settings, change the API address to the one the service actually uses.`,
  workspaceRequired:
    "This Anthropic key isn't limited to a workspace, so every request would need a workspace ID, which Jianmu doesn't support. "
    + "Create a new key in the Claude Console and choose a workspace for it (for example Default). Then enter the new key in settings.",
  statusOnly: (status) => `The service returned ${status}`,
  streamError: "The service reported an error partway through its reply.",
  reasoningOnlyLocked: "The model returned reasoning without an answer. You can’t turn off reasoning for this model. Try again or select another model under “Models per feature” in settings.",
  reasoningOnly: "The model returned reasoning without an answer. Try a non-reasoning model in settings.",
  anthropicGotOpenAi: "The response looks like OpenAI format, but the Anthropic protocol is selected. In settings, change “API protocol” to OpenAI compatible.",
  openAiGotAnthropic: "The response looks like Anthropic format, but the OpenAI compatible protocol is selected. In settings, change “API protocol” to Anthropic.",
  noChoices: "The response has no choices field, so this address may not be an OpenAI compatible endpoint. Check the API address and protocol in settings.",
  thinkingTruncatedLocked:
    "The model reached its output limit while reasoning and couldn’t return an answer. You can’t turn off reasoning for this model. Select another model under “Models per feature” in settings. For overviews, you can also set “Overview chunk size” to “Shorter”.",
  thinkingTruncated: "The model reached its output limit before it could answer. Reasoning may have used up all available output tokens. Try a non-reasoning model.",
  truncated: "The reply reached the output limit and was cut short. Try a model that gives shorter answers.",
  quotaOnThinkingLocked:
    "Reasoning used all the model’s output tokens, leaving none for the reply. You can’t turn off reasoning for this model. Select another model under “Models per feature” in settings. For overviews, you can also set “Overview chunk size” to “Shorter”.",
  quotaOnThinking: "Reasoning used all the model’s output tokens, leaving none for the reply. Try a non-reasoning model.",
  empty: "The model returned nothing. Try again.",
  notResponses: "The response isn't in Responses format. This address may only support Chat Completions or Anthropic. Check “API protocol” in settings.",
  noOutput: "The response has no output field, so this address may not support the Responses API. Check the API address and protocol in settings.",
  quotaOnReasoning: "Reasoning used all the model’s output tokens, leaving none for the reply. Try a model that uses fewer tokens for reasoning.",
  contentFiltered: "The service's content filter blocked the output, so there's no reply.",
  generationFailed: "The model couldn't generate a reply. Try again.",
  generationFailedWith: (said) => `The model couldn't generate a reply. The service said: ${said}`,
  reasoningOnlyResponses: "The model returned reasoning without an answer. Try a model that uses fewer tokens for reasoning.",
};

/** 指定语言那份说明。 */
export const providerText = (lang: OutputLang): ProviderText => inLang(lang, PROVIDER_ZH, PROVIDER_EN, PROVIDER_HANT);

/** 一句说明的简体、英文、繁体三种写法。 */
export interface LangMessages {
  readonly message: string;
  readonly messageEn: string;
  readonly messageHant: string;
}

/** 一句说明的几种语言：pick 从说明表里挑出同一句。 */
export function bothLangs(pick: (text: ProviderText) => string): LangMessages {
  return { message: pick(PROVIDER_ZH), messageEn: pick(PROVIDER_EN), messageHant: pick(providerText("zh-Hant")) };
}

/** 带别的语言说明的对象：错误和空响应的诊断。 */
export interface WithEnglish {
  readonly message?: string | undefined;
  readonly messageEn?: string | undefined;
  readonly messageHant?: string | undefined;
}

/** 挂上英文和繁体说明，都不可枚举，见文件开头。返回同一个对象。 */
export function withEnglish<T extends object>(target: T, messageEn: string, messageHant: string): T {
  Object.defineProperty(target, "messageEn", { value: messageEn, enumerable: false, writable: true, configurable: true });
  Object.defineProperty(target, "messageHant", { value: messageHant, enumerable: false, writable: true, configurable: true });
  return target;
}

// 遮掉密钥留下的占位字：密钥本身（按这次发出的密钥遮）和像密钥的片段（服务原话里按形状遮）。
// 错误的可枚举字段里一律是简体，按别的语言显示时换成那种语言的说法。
export const HIDDEN_SECRET = "[已隐藏的密钥]";
export const HIDDEN_WORDS = "[已隐藏]";

const HIDDEN_EN = { secret: "[key hidden]", words: "[hidden]" };

/** 把文字里的占位字换成指定语言的说法，简体原样返回。 */
export function hiddenIn(text: string, lang: OutputLang): string {
  const words = inLang(lang, null, HIDDEN_EN, HIDDEN_HANT);
  if (!words) return text;
  return text.split(HIDDEN_SECRET).join(words.secret).split(HIDDEN_WORDS).join(words.words);
}

const STATUS_ONLY = /^服务返回 (\d+)$/;

/**
 * 按语言挑说明：要英文或繁体、又挂着那种语言的用它；没挂的（服务自己的原话）照原样。
 * 协议层只写了状态码、或者流里报错没带原话时用的那两句简体认得出，也换成那种语言；遮掉密钥的占位字也换。
 */
export function messageIn(source: WithEnglish | null | undefined, lang: OutputLang): string {
  const message = String(source?.message ?? "");
  if (lang === "zh") return message;
  const attached = inLang(lang, undefined, source?.messageEn, source?.messageHant);
  if (attached) return hiddenIn(attached, lang);
  const say = providerText(lang);
  const status = STATUS_ONLY.exec(message.trim());
  if (status) return say.statusOnly(Number(status[1]));
  return message === PROVIDER_ZH.streamError ? say.streamError : hiddenIn(message, lang);
}
