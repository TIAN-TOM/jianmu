// 几个页面共用的界面文案（ui/ 下的共用组件、配置检查的说法），简体这份。它定下文案表的形状（SharedText），
// 英文那份（text-en.ts）和繁体那份（text-hant.ts）必须满足同一个类型。模块顶层只放字面量和函数。带变量的文案写成函数。
import type { ActivationKind } from "../../core/consent.ts";
import type { AutoPauseReason } from "../../shared/messages/ai.ts";
import type { Basis } from "../../core/notes/records.ts";

export const SHARED_ZH = {
  close: "关闭",
  back: "返回",
  serviceSaid: "服务返回的原文",
  jumpTo: (time: string) => `跳到 ${time}`,

  modes: { label: "模式", skim: "速读", study: "精读" },

  chapters: {
    search: "搜索全部章节的标题和摘要",
    searchHint: "搜索章节",
    found: (count: number, total: number) => `共 ${total} 章，找到 ${count} 章`,
    empty: "没有匹配的章节",
    all: (count: number) => `全部 ${count}`,
    highlights: (count: number) => `重点 ${count} 章`,
    watchTime: (minutes: number, seconds: number) => minutes === 0 ? `共 ${seconds} 秒` : seconds === 0 ? `共 ${minutes} 分钟` : `共 ${minutes}分${seconds}秒`,
    footage: (time: string) => `重点章节在原片中共 ${time}`,
    digest: "展开摘要",
    titles: "收起摘要",
    label: "章节",
    key: "重点",
    heading: (count: number, keyCount: number) => (keyCount > 0 && keyCount < count ? `共 ${count} 章，${keyCount} 章是重点` : `共 ${count} 章`),
    total: (time: string) => `全长 ${time}`,
  },

  verdict: {
    rewatch: "回看价值",
    why: "评分依据",
    criteria: {
      detail: ["原片补充", "很少", "有例子", "有完整过程"],
      evidence: ["论据支撑", "较少", "部分", "较充分"],
      density: ["信息密度", "较低", "适中", "较高"],
      spread: ["回看范围", "集中在一两处", "分布在几段", "贯穿全片"],
    },
    evidenceNote: "评分只依据现有材料，相关说法未经独立核实。",
    stars: (stars: number, name: string) => `回看价值 ${stars} 星，满分 5 星，${name}`,
    label: "核心结论",
    stale: "基于旧字幕",
    incomplete: "不完整",
    basis: {
      transcript: "依据字幕",
      "official-summary": "依据 B 站官方总结，没有通读字幕",
      "title-description": "依据标题和简介",
      "legacy-unknown": "依据不明（旧版）",
    } satisfies Readonly<Record<Basis["source"], string>>,
  },

  activation: {
    protection:"简幕会在本机自动加密学习资料，无需另设密码。能使用这份 Chrome 个人资料的人仍可查看学习资料。锁定 API 密钥只会限制模型服务的使用。",
    intro: "简幕会读取已启用站点的视频信息、字幕和播放状态，帮助你阅读摘要、核对原文。YouTube 需要单独授权。",
    full: "查看读取范围、用途和保存期限",
    sections: { read: "会读取什么", purpose: "用来做什么", store: "本机存什么" } satisfies Readonly<Record<ActivationKind, string>>,
    title: "简幕会读取哪些信息？",
    titleUpdated: "简幕需要读取新的内容",
    confirm: "启用简幕",
    confirmUpdated: "继续使用简幕",
    saving: "正在启用",
    footnote: "启用后，简幕可以从视频网站读取数据。向模型服务发送内容需要另行同意。",
    showFull: "查看完整说明",
  },

  stale: {
    title: "简幕需要重新加载",
    impact: "简幕已更新，后台仍在运行旧版。请重新加载简幕后再使用这个页面。笔记和概览会保留。若未勾选「使用通行密钥加密保存」，之后需要重新填写 API 密钥。",
    reload: "重新加载简幕",
    note: "重新加载会关闭已打开的简幕页面，之后可重新打开。",
  },

  // 打开时生成概览停着时的说法：侧边栏顶上那一行和设置页那一节都用。额度用完、本机服务拒绝的给「恢复」，密钥被拒的去设置页改。
  autoPaused: {
    reasons: {
      quota: "API 额度用完了，「打开时生成概览」已暂停",
      key: "API 密钥被拒，自动生成已暂停。更新密钥后请点击「恢复」。",
      "local-origin": "本机服务拒绝请求，自动生成已暂停。",
    } satisfies Readonly<Record<AutoPauseReason, string>>,
    resume: "恢复",
  },

  // 没设置好 AI 服务时的说法：缺密钥、缺数据同意，其余按从没配过说。
  setup: {
    login: "登录 B 站后点「重试」，或直接导入字幕。两种方式都不需要 API 密钥。",
    notice: {
      key: "API 密钥已清空，请重新填写。下次可选择「使用通行密钥加密保存」。",
      consent: "可以直接查看字幕。要使用概览和问答，请先同意数据说明。",
      none: "可以直接查看字幕。要使用概览和问答，请先设置 AI 服务。",
    },
    reason: {
      key: "请先在设置页重新填写 API 密钥",
      consent: "先在设置页同意数据说明",
      none: "请先设置 AI 服务",
    },
    card: {
      key: "API 密钥已清空，请重新填写。下次可选择「使用通行密钥加密保存」。",
      consent: "要生成概览，请先在设置页同意数据说明。",
      none: "要生成概览，请先设置 AI 服务。",
    },
    // 没设置好时侧边栏摆在「生成概览」位置上的那个按钮，点了去设置页。
    action: {
      key: "重新填写密钥",
      consent: "查看数据说明",
      none: "设置 AI 服务",
    },
  },
};

export type SharedText = typeof SHARED_ZH;
