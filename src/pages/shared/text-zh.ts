// 几个页面共用的界面文案（ui/ 下的共用组件、配置检查的说法），简体这份。它定下文案表的形状（SharedText），
// 英文那份（text-en.ts）和繁体那份（text-hant.ts）必须满足同一个类型。模块顶层只放字面量和函数。带变量的文案写成函数。
import type { ActivationKind } from "../../core/consent.ts";
import type { AutoPauseReason } from "../../shared/messages/ai.ts";
import type { Basis } from "../../core/notes/records.ts";

export const SHARED_ZH = {
  close: "关闭",
  back: "返回",
  serviceSaid: "服务的原话",
  jumpTo: (time: string) => `跳到 ${time}`,

  modes: { label: "模式", skim: "速读", study: "精读" },

  chapters: {
    search: "搜索全部章节的标题和摘要",
    searchHint: "搜索章节",
    found: (count: number, total: number) => `共 ${total} 章，找到 ${count} 章`,
    empty: "没有匹配的章节",
    all: (count: number) => `全部 ${count}`,
    highlights: (count: number) => `重点 ${count}`,
    original: "原片",
    footage: (time: string) => `重点章节在原片中共 ${time}`,
    digest: "连读摘要",
    titles: "收起摘要",
    label: "章节",
    key: "重点",
    heading: (count: number, keyCount: number) => (keyCount > 0 ? `章节 ${count}，重点 ${keyCount}` : `章节 ${count}`),
    total: (time: string) => `全长 ${time}`,
  },

  verdict: {
    why: "评分依据",
    criteria: {
      detail: ["原片补充", "很少", "有例子", "有完整过程"],
      evidence: ["论据支撑", "较少", "部分", "较充分"],
      density: ["信息密度", "较低", "适中", "较高"],
      spread: ["回看范围", "集中在一两处", "分布在几段", "贯穿全片"],
    },
    evidenceNote: "只看材料里给出的依据，未独立核实。",
    stars: (stars: number, name: string) => `5 星中的 ${stars} 星，${name}`,
    label: "核心结论",
    stale: "基于旧字幕",
    incomplete: "不完整",
    basis: {
      transcript: "依据字幕",
      "official-summary": "依据 B 站官方总结，没有通读字幕",
      "title-description": "依据标题和简介",
      "legacy-unknown": "依据未知（旧版）",
    } satisfies Readonly<Record<Basis["source"], string>>,
  },

  activation: {
    protection:"学习资料会在本机自动加密，无需另设密码。能使用这份浏览器资料的人仍可读取。锁定 API 密钥只会限制模型服务。",
    intro: "简幕会读取已启用站点的视频信息、字幕和播放状态，帮你读摘要、对照原文。字幕和学习资料保存在本机。只有另行同意后，才会按你的设置向所选模型服务发送内容。",
    full: "查看读取范围、用途和保存期限",
    sections: { read: "会读取什么", purpose: "用来做什么", store: "本机存什么" } satisfies Readonly<Record<ActivationKind, string>>,
    title: "先看看简幕会读什么",
    titleUpdated: "简幕要多读一样东西",
    confirm: "启用简幕",
    confirmUpdated: "继续使用简幕",
    saving: "正在启用",
    footnote: "启用只在本机读取和处理。发给模型服务要另外在设置页同意。",
    showFull: "查看完整说明",
  },

  stale: {
    title: "简幕需要重新加载",
    impact: "简幕的文件更新了，后台还在跑旧版本，这个页面先用不了。重新加载后笔记和概览都在；没选「使用通行密钥加密保存」的话，要再填一次密钥。",
    reload: "重新加载简幕",
    note: "开着的简幕页面会关掉，再打开就好",
  },

  // 打开时生成概览停着时的说法：侧边栏顶上那一行和设置页那一节都用。额度用完、本机服务拒绝的给「恢复」，密钥被拒的去设置页改。
  autoPaused: {
    reasons: {
      quota: "额度用完了，「打开时生成概览」先停了",
      key: "密钥被拒，自动生成已暂停。更新密钥后，请在设置中点「恢复」。",
      "local-origin": "本机的服务不接浏览器扩展的请求，「打开时生成概览」先停了",
    } satisfies Readonly<Record<AutoPauseReason, string>>,
    resume: "恢复",
  },

  // 没设置好 AI 服务时的说法：缺密钥、缺数据同意，其余按从没配过说。
  setup: {
    login: "先登录 B 站再点重试，或直接导入字幕。两种方式都不用密钥。",
    notice: {
      key: "API 密钥已清空，请重新填写。下次可选择「使用通行密钥加密保存」。",
      consent: "字幕不用设置就能看；概览和问答要先在设置页勾选数据说明",
      none: "字幕不用设置就能看；概览和问答要先设置 AI 服务",
    },
    reason: {
      key: "先在设置页重新填 API 密钥",
      consent: "先在设置页勾选数据说明",
      none: "先在设置页设置 AI 服务",
    },
    card: {
      key: "API 密钥已清空，请重新填写。下次可选择「使用通行密钥加密保存」。",
      consent: "生成概览要先到设置页勾选数据说明。",
      none: "还没设置 AI 服务，生成概览要先填服务商和密钥。",
    },
    // 没设置好时侧边栏摆在「生成概览」位置上的那个按钮，点了去设置页。
    action: {
      key: "重新填密钥",
      consent: "去看数据说明",
      none: "设置 AI 服务",
    },
  },
};

export type SharedText = typeof SHARED_ZH;
