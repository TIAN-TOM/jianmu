// 校验设置时给用户看的提示，简体那份定形状，英文和繁体（settings-text-hant.ts）那份少一条、多一条，类型检查就报错。
// 地址不对的几句在 core/ai/provider/text.ts，没同意数据说明那一句在 core/consent.ts。模块顶层只放字面量和函数。
import { inLang, type OutputLang } from "../core/output-lang.ts";
import { CHECK_HANT } from "./settings-text-hant.ts";

const CHECK_ZH = {
  missingKey: "请填写 API 密钥。未勾选「使用通行密钥加密保存」时，重启浏览器或重新加载简幕后需要重新填写。",
  missingModel: "请填写模型名称，或点击「保存并获取模型列表」后从列表中选择。",
};

export type SettingsCheckText = typeof CHECK_ZH;

const CHECK_EN: SettingsCheckText = {
  missingKey: "Enter your API key. Unless you select “Encrypt and save with a passkey”, you’ll need to enter it again after restarting the browser or reloading Jianmu.",
  missingModel: "Enter a model name, or click “Save and load models” and choose one.",
};

/** 指定语言那份提示。 */
export const settingsCheckText = (lang: OutputLang): SettingsCheckText => inLang(lang, CHECK_ZH, CHECK_EN, CHECK_HANT);
