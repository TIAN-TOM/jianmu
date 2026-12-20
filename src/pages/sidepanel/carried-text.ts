// 沿用同意那一行和列表的简体、英文文案，繁体那份在 carried-hant.ts，形状由简体这份定。
// 只从 carried.tsx 引用，跟它一起只在构建开关 FEATURE_KEEP_CONSENT 打开时进包。模块顶层只放字面量。
export const CARRIED_ZH = {
  notice: "数据说明已更新，沿用之前的选择。",
  show: "查看新增内容",
  label: "新增的数据使用说明",
  read: "简幕还会在本机读取",
  send: "还会发送给模型服务",
  done: "知道了",
};

export type CarriedText = typeof CARRIED_ZH;

export const CARRIED_EN: CarriedText = {
  notice: "Data notices changed. Your choices still apply.",
  show: "See what's new",
  label: "What's new in the notices",
  read: "Additional data read on this device",
  send: "Additional data sent to the model service",
  done: "Got it",
};
