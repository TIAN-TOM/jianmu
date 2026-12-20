// 设置页里解释当前画面的文案：只在构建开关 FEATURE_FRAME_EXPLAIN 打开时进包，只从开关分支引用。模块顶层只放字面量和函数。
import { inLang, type UiLang } from "../shared/ui-lang.ts";
import { FRAME_HANT } from "./frame-text-hant.ts";

const FRAME_ZH = {
  slot: "画面解释",
  probeHint: "请选择支持图片输入的模型。测试会发送一张内置的示例图片，可能产生费用。",
  probing: "正在测试…",
  probe: "测试识图能力",
  probeFailed: (reason: string) => `未能完成识图测试。${reason}`,
  canSee: (model: string) => `${model} 支持图片输入。`,
  cannotSee: (model: string) => `${model} 未通过识图测试。请在「按功能选模型」中为画面解释选择支持图片输入的模型。`,
};

export type FrameText = typeof FRAME_ZH;

const FRAME_EN: FrameText = {
  slot: "Frame explanation",
  probeHint: "Choose a model that accepts images. This check sends a built-in sample image and may use API credit.",
  probing: "Checking…",
  probe: "Check image support",
  probeFailed: (reason) => `Couldn’t check image support. ${reason}`,
  canSee: (model) => `${model} accepts images.`,
  cannotSee: (model) => `${model} didn’t pass the image check. In “Models per feature”, choose a model that accepts images for frame explanations.`,
};

export const frameText = (lang: UiLang): FrameText => inLang(lang, FRAME_ZH, FRAME_EN, FRAME_HANT);

export const frameSlotLabel = (lang: UiLang): string => frameText(lang).slot;
