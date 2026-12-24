// 模型服务的错误码和给用户看的三段话。传输层的回执按这张表归类，具体原因放在结果的 detail 里。
import type { ErrorCopy } from "./copy.ts";

export type AiErrorCode =
  | "NO_AI_CONFIG"
  | "NO_DATA_CONSENT"
  | "NEED_HOST_PERMISSION"
  | "INVALID_BASE_URL"
  | "INVALID_AI_KEY"
  | "AI_LOCAL_ORIGIN_REJECTED"
  | "MODEL_OR_ENDPOINT_NOT_FOUND"
  | "AI_RATE_LIMITED"
  | "AI_SERVICE_BUSY"
  | "AI_SERVICE_ERROR"
  | "AI_NETWORK_ERROR"
  | "AI_REDIRECT_BLOCKED"
  | "ANTHROPIC_WORKSPACE_REQUIRED"
  | "AI_HARD_TIMEOUT"
  | "AI_IDLE_TIMEOUT"
  | "AI_REFUSED"
  | "EMPTY_AI_RESPONSE"
  | "AI_RESPONSE_TOO_LARGE"
  | "AI_RESPONSE_TRUNCATED"
  | "AI_THINKING_EXHAUSTED"
  | "AI_THINKING_EXHAUSTED_LOCKED"
  | "TASK_CANCELED"
  | "AI_REQUEST_FAILED";

const NOT_SENT = "这次没有发送请求，也没有使用 API 额度。";
const NO_RESULT = "这次未能获取结果，已保存的内容不受影响。";
const MAYBE_BILLED = "这次未能获取结果，但请求已发出，仍可能产生费用。已保存的内容不受影响。";
const THINKING_EXHAUSTED = "模型在推理时达到了输出上限，未能生成回复。";
const SWITCH_MODEL = "请重试。如果仍有问题，请在设置页更换模型。";

export const AI_ERROR_TEXT: Readonly<Record<AiErrorCode, ErrorCopy>> = {
  NO_AI_CONFIG: { cause: "AI 服务还没设置好。", impact: NOT_SENT, next: "请在设置页选择服务商和模型，按需填写 API 密钥，再点击「保存」。" },
  NO_DATA_CONSENT: { cause: "尚未同意数据说明。", impact: "简幕这次没有向模型服务发送任何内容。", next: "请在设置页阅读数据说明，勾选「我已了解」。" },
  NEED_HOST_PERMISSION: {
    cause: "简幕还没有访问这个 API 地址的权限。",
    impact: NOT_SENT,
    next: "请在设置页点击「保存」，再按浏览器提示允许访问。",
  },
  INVALID_BASE_URL: { cause: "API 地址无效。", impact: NOT_SENT, next: "请在设置页检查 API 地址。" },
  INVALID_AI_KEY: { cause: "AI 服务拒绝了这个 API 密钥。", impact: NO_RESULT, next: "请在设置页核对密钥和 API 地址是否来自同一家服务商。" },
  AI_LOCAL_ORIGIN_REJECTED: {
    cause: "本机的模型服务拒绝了来自浏览器扩展的请求，多半不是密钥的问题。",
    impact: NO_RESULT,
    next: "用的是 Ollama 的话，在启动它的环境里把 OLLAMA_ORIGINS 设成 chrome-extension://*，再重启 Ollama。",
  },
  MODEL_OR_ENDPOINT_NOT_FOUND: {
    cause: "AI 服务找不到这个模型或接口。",
    impact: NO_RESULT,
    next: "请在设置页核对模型名称和 API 地址，也可以点击「保存并获取模型列表」后从列表中选择。",
  },
  AI_RATE_LIMITED: { cause: "AI 服务暂时限制了请求频率，也可能是账户额度已用完。", impact: NO_RESULT, next: "请过几分钟再试。如果仍有问题，请到服务商后台查看剩余额度。" },
  AI_SERVICE_BUSY: { cause: "AI 服务暂时繁忙或出错。", impact: NO_RESULT, next: "稍后再试。" },
  AI_SERVICE_ERROR: { cause: "AI 服务出错。", impact: NO_RESULT, next: "请稍后再试。如果仍有问题，请在设置页点击「保存并测试连接」查看原因。" },
  // 扩展分不出断网和被防火墙拦下，所以两种都提一句，不替用户猜是哪种。
  AI_NETWORK_ERROR: {
    cause: "无法连接 AI 服务。",
    impact: NO_RESULT,
    next: "请检查网络连接，再到设置页核对 API 地址。学校或公司的网络可能限制访问这项服务，可以换个网络再试。",
  },
  AI_REDIRECT_BLOCKED: {
    cause: "服务要求将请求重定向到其他地址。",
    impact: "为了保护 API 密钥，简幕没有把请求转发到新地址，因此未能获取结果。",
    next: "请在设置页改用服务商提供的最终 API 地址。",
  },
  ANTHROPIC_WORKSPACE_REQUIRED: {
    cause: "这个密钥未指定工作区，服务商不接受。",
    impact: NO_RESULT,
    next: "请在服务商后台创建指定工作区的密钥，再填入设置页。",
  },
  AI_HARD_TIMEOUT: { cause: "模型响应超时，简幕已停止这次请求。", impact: MAYBE_BILLED, next: "请稍后再试。如果仍然超时，请在设置页换用响应更快的模型。" },
  AI_IDLE_TIMEOUT: { cause: "模型的回复在传输时中断。", impact: MAYBE_BILLED, next: "再试一次。" },
  AI_REFUSED: { cause: "模型拒绝了这次请求。", impact: MAYBE_BILLED, next: "请在设置页更换模型后再试。原来的模型可能仍会拒绝请求。" },
  EMPTY_AI_RESPONSE: { cause: "模型没有返回内容。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  AI_RESPONSE_TOO_LARGE: { cause: "模型的回复超出大小限制，简幕无法接收。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  AI_RESPONSE_TRUNCATED: { cause: "模型在回复完成前停止了输出。", impact: MAYBE_BILLED, next: SWITCH_MODEL },
  // 思考把输出额度用完了：换模型不是唯一的办法，能调低档位的先让人调；调不了的（服务自己决定想多少、已经在最低档）只给换模型。
  AI_THINKING_EXHAUSTED: {
    cause: THINKING_EXHAUSTED,
    impact: MAYBE_BILLED,
    next: "请在设置页的「推理强度」中调低这项功能的档位，或在「按功能选模型」中更换模型后再试。",
  },
  AI_THINKING_EXHAUSTED_LOCKED: {
    cause: THINKING_EXHAUSTED,
    impact: MAYBE_BILLED,
    next: "目前无法再降低这个模型的推理强度。请在设置页的「按功能选模型」中为这项功能更换模型后再试。",
  },
  TASK_CANCELED: { cause: "已停止。", impact: "已发出的请求仍可能产生费用。" },
  AI_REQUEST_FAILED: { cause: "AI 请求失败。", impact: NO_RESULT, next: "稍后再试。" },
};

const NOT_SENT_EN = "Nothing was sent, so this didn't use any API credit.";
const NO_RESULT_EN = "No result was returned. Your saved content is unchanged.";
const MAYBE_BILLED_EN = "No result was returned, but your provider may still charge for the request. Your saved content is unchanged.";
const THINKING_EXHAUSTED_EN = "The model reached its output limit while reasoning and couldn’t return an answer.";
const SWITCH_MODEL_EN = "Try again. If it keeps happening, choose a different model in settings.";

export const AI_ERROR_TEXT_EN: Readonly<Record<AiErrorCode, ErrorCopy>> = {
  NO_AI_CONFIG: { cause: "The AI service isn't set up yet.", impact: NOT_SENT_EN, next: "In settings, select a provider and model, enter an API key if needed, then select “Save”." },
  NO_DATA_CONSENT: { cause: "You haven't agreed to the data notice yet.", impact: "Nothing was sent to the model service for this request.", next: "Read the data notice in settings and tick the box to agree." },
  NEED_HOST_PERMISSION: {
    cause: "Jianmu doesn’t have permission to access this API address.",
    impact: NOT_SENT_EN,
    next: "Click “Save” in settings and allow access when the browser asks.",
  },
  INVALID_BASE_URL: { cause: "The API address is invalid.", impact: NOT_SENT_EN, next: "Check the API address in settings." },
  INVALID_AI_KEY: { cause: "The AI service didn't accept this key.", impact: NO_RESULT_EN, next: "Check the key in settings and make sure it's from the same provider as the API address." },
  AI_LOCAL_ORIGIN_REJECTED: {
    cause: "The model service on this computer refused the request from the browser extension. The key probably isn't the cause.",
    impact: NO_RESULT_EN,
    next: "If you use Ollama, set OLLAMA_ORIGINS to chrome-extension://* in the environment Ollama starts in, then restart Ollama.",
  },
  MODEL_OR_ENDPOINT_NOT_FOUND: {
    cause: "The AI service couldn't find this model or endpoint.",
    impact: NO_RESULT_EN,
    next: "Check the model name and API address in settings. You can also select “Save and load models” and choose a model.",
  },
  AI_RATE_LIMITED: { cause: "The AI service is limiting requests, or your account has run out of credit.", impact: NO_RESULT_EN, next: "Wait a few minutes and try again. If it keeps happening, check your credit in the provider's console." },
  AI_SERVICE_BUSY: { cause: "The AI service is busy or having problems right now.", impact: NO_RESULT_EN, next: "Try again later." },
  AI_SERVICE_ERROR: { cause: "The AI service ran into an error.", impact: NO_RESULT_EN, next: "Try again later. If it keeps happening, click “Save and test connection” in settings to see why." },
  AI_NETWORK_ERROR: {
    cause: "Jianmu couldn't reach the AI service.",
    impact: NO_RESULT_EN,
    next: "Check your internet connection, then check the API address in settings. School and work networks sometimes block these services, so try another network if you can.",
  },
  AI_REDIRECT_BLOCKED: {
    cause: "The service asked to redirect your request to a different address.",
    impact: "To protect your API key, Jianmu stopped the request instead of forwarding it. No result was returned.",
    next: "In settings, change the API address to the final address your provider gives you.",
  },
  ANTHROPIC_WORKSPACE_REQUIRED: {
    cause: "This key isn't limited to a workspace, so the service won't accept it.",
    impact: NO_RESULT_EN,
    next: "Create a key limited to a workspace in your provider's console and enter it in settings.",
  },
  AI_HARD_TIMEOUT: { cause: "The model took too long to respond, so Jianmu stopped the request.", impact: MAYBE_BILLED_EN, next: "Try again later. If it keeps happening, choose a faster model in settings." },
  AI_IDLE_TIMEOUT: { cause: "The model's reply cut off partway through.", impact: MAYBE_BILLED_EN, next: "Try again." },
  AI_REFUSED: { cause: "The model refused this request.", impact: MAYBE_BILLED_EN, next: "Choose a different model in settings and try again. The same model will most likely refuse again." },
  EMPTY_AI_RESPONSE: { cause: "The model returned no content.", impact: MAYBE_BILLED_EN, next: SWITCH_MODEL_EN },
  AI_RESPONSE_TOO_LARGE: { cause: "The response exceeded the size limit, so Jianmu couldn’t accept it.", impact: MAYBE_BILLED_EN, next: SWITCH_MODEL_EN },
  AI_RESPONSE_TRUNCATED: { cause: "The model stopped before finishing its reply.", impact: MAYBE_BILLED_EN, next: SWITCH_MODEL_EN },
  AI_THINKING_EXHAUSTED: {
    cause: THINKING_EXHAUSTED_EN,
    impact: MAYBE_BILLED_EN,
    next: "In settings, lower this feature's level under “Reasoning effort” and try again. Or choose a different model for it under “Models per feature”.",
  },
  AI_THINKING_EXHAUSTED_LOCKED: {
    cause: THINKING_EXHAUSTED_EN,
    impact: MAYBE_BILLED_EN,
    next: "You can’t lower the reasoning level any further for this model. In settings, choose a different model for this feature under “Models per feature”.",
  },
  TASK_CANCELED: { cause: "Stopped.", impact: "Requests already sent may still be billed." },
  AI_REQUEST_FAILED: { cause: "The AI request failed.", impact: NO_RESULT_EN, next: "Try again later." },
};
