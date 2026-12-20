// 协议层给用户看的说明，繁体这份。形状由简体那份（text.ts）定，少一条、多一条或签名不一样，类型检查就报错。
// 另有遮掉密钥留下的两个占位字的繁体写法。模块顶层只放字面量和函数。
import type { ProviderText } from "./text.ts";

export const PROVIDER_HANT: ProviderText = {
  baseUrlMissing: "請填寫 API 網址。",
  baseUrlNotUrl: "API 網址不是有效的 URL。",
  baseUrlNotHttps: "API 網址要以 https:// 開頭。只有本機網址（localhost、127.0.0.1）可以用 http://。",
  baseUrlIpv6: "簡幕不支援直接填寫 IPv6 位址，請改用網域名稱。",
  baseUrlBad: "API 網址無效，請到設定頁檢查。",
  redirected: (baseUrl) =>
    `${baseUrl} 要求將請求重新導向其他網址。為了保護 API 金鑰，簡幕沒有轉送請求。請到設定頁改用服務商提供的最終 API 網址。`,
  workspaceRequired:
    "這把 Anthropic 金鑰沒有限定工作區，每個請求都要另外帶上工作區 ID，簡幕不支援。"
    + "請在 Claude Console 新增一把金鑰，建立時選定一個工作區（例如 Default），再填到設定頁。",
  statusOnly: (status) => `服務傳回 ${status}`,
  streamError: "服務在傳回途中報了錯。",
  reasoningOnlyLocked: "模型只傳回推理過程，沒有回覆內容。這個模型無法關閉推理。請重試，或到設定頁的「按功能選模型」為這項功能更換模型。",
  reasoningOnly: "模型只傳回推理過程，沒有回覆內容。請在設定頁改用非推理模型。",
  anthropicGotOpenAi: "回應看起來是 OpenAI 格式，但目前選的是 Anthropic 協定。請到設定頁把「API 協定」改成 OpenAI 相容。",
  openAiGotAnthropic: "回應看起來是 Anthropic 格式，但目前選的是 OpenAI 相容協定。請到設定頁把「API 協定」改成 Anthropic。",
  noChoices: "回應裡沒有 choices 欄位，這個網址可能不是 OpenAI 相容端點。請到設定頁核對 API 網址與協定。",
  thinkingTruncatedLocked:
    "模型在推理時達到輸出長度限制，未能產生回覆。這個模型無法關閉推理。請到設定頁的「按功能選模型」為這項功能更換模型。若要生成概覽，也可以將「概覽分塊」改為「較短」。",
  thinkingTruncated: "模型在回覆前已達到輸出長度限制，可能是推理過程用完了可用的 token。請改用非推理模型。",
  truncated: "回覆已達到輸出長度限制，內容不完整。請改用回覆較簡短的模型。",
  quotaOnThinkingLocked:
    "模型在推理時已用完所有輸出 token，未能產生回覆。這個模型無法關閉推理。請到設定頁的「按功能選模型」為這項功能更換模型。若要生成概覽，也可以將「概覽分塊」改為「較短」。",
  quotaOnThinking: "模型在推理時已用完所有輸出 token，未能產生回覆。請改用非推理模型。",
  empty: "模型傳回了空的內容，請重試。",
  notResponses: "回應不是 Responses 格式，這個網址可能只支援 Chat Completions 或 Anthropic。請到設定頁核對「API 協定」。",
  noOutput: "回應裡沒有 output 欄位，這個網址可能不支援 Responses API。請到設定頁核對 API 網址與協定。",
  quotaOnReasoning: "模型在推理時已用完所有輸出 token，未能產生回覆。請改用推理用量較少的模型。",
  contentFiltered: "輸出被服務的內容過濾機制擋下了，沒有正文。",
  generationFailed: "模型生成失敗，請重試。",
  generationFailedWith: (said) => `模型生成失敗，服務傳回：${said}`,
  reasoningOnlyResponses: "模型只傳回推理過程，沒有回覆內容。請改用推理用量較少的模型。",
};

/** 遮掉密钥留下的占位字，繁体的说法：密钥本身和像密钥的片段。 */
export const HIDDEN_HANT = { secret: "[已隱藏的金鑰]", words: "[已隱藏]" };
