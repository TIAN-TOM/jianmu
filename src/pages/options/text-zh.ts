// 设置页的界面文案，简体这份。它定下文案表的形状（OptionsText），英文那份（text-en.ts）和繁体那份（text-hant.ts）必须满足同一个类型。
// 构建开关保护的功能的文案不放这里：画面分析在 frame-text.ts，YouTube 在 youtube-text.ts，只从开关分支引用。
// 模块顶层只放字面量和函数。带变量的文案写成函数。
import type { PresetId } from "../../core/ai/provider/endpoint.ts";
import type { DataConsentKind } from "../../core/consent.ts";
import type { Effort } from "../../core/ai/effort-level.ts";
import type { BackupImportReply } from "../../shared/messages/data.ts";
import type { AccentTheme, AnalysisChunkMode, FeatureSlotId, ThemeMode } from "../../shared/settings-schema.ts";

/** 导出备份时各类记录的条数。 */
export interface ExportedCounts {
  readonly notes: number;
  readonly overviews: number;
  readonly qa: number;
  readonly translations: number;
}

export const OPTIONS_ZH = {
  title: "简幕设置",
  jump: "跳转到设置项",
  retry: "重试",
  cancel: "取消",
  activationLoading: "正在检查简幕是否已启用…",
  loadFailed: "无法加载设置",
  loadFailedDetail: (reason: string) => `无法加载设置：${reason}`,
  // 浏览器自己报的错（多半是英文）不放进界面时，拼在各句「…失败：」后面的原因。
  unexpected: "发生了意外错误。",

  appearance: {
    title: "外观",
    theme: "主题",
    themes: {
      timecode: { name: "时间码", note: "用横线标出章节时长" },
      marker: { name: "荧光笔", note: "用黄色标出重点" },
      band: { name: "色带", note: "用颜色区分回看建议" },
    } satisfies Readonly<Record<AccentTheme, { name: string; note: string }>>,
    mode: "颜色模式",
    modes: { system: "跟随系统", light: "浅色", dark: "深色" } satisfies Readonly<Record<ThemeMode, string>>,
    modeHint: "播放页卡片优先跟随视频页的深浅色模式。",
    fontSize: "界面字号",
    fontSizes: { 100: "标准", 112: "较大", 125: "特大" },
    language: "语言",
    // 中文、English 两项各用自己的语言写，看不懂当前界面的人也认得出；只有这一项跟着界面语言。
    followBrowser: "跟随浏览器",
    languageHint: "新生成的概览、回答和解释会使用这种语言。已有内容保持不变。",
  },

  card: {
    title: "播放页",
    hint: "关闭卡片后，点击浏览器工具栏里的简幕图标即可打开侧边栏。",
    toggle: "在视频右侧显示总结卡片",
  },

  triage: {
    title: "稍后再看速览",
    hint: "先看每个视频的要点，再筛选和导出。读取 B 站列表和官方总结不消耗 API 额度。",
    open: "打开稍后再看速览",
  },

  data: {
    addressFailure:"暂时无法读取服务地址，已停用模型请求。你仍可以锁定或删除密钥。",
    checking:"正在核对本机资料…",recovery:"如仍可读取，请先导出并核对资料。请勿关闭浏览器、卸载扩展或清除数据。需要恢复时，请在新的 Chrome 个人资料中核对独立备份。",legacyTitle:"导出旧副本",legacy:"仅含升级前留下的可读记录，可能不含最近的修改。请与最新资料分开保管。",unknownCount:"只导出了可读资料，无法确定遗漏数量。",noReadable:"没有可读取的资料，未生成导出文件。",
    protection:"简幕会在本机自动加密学习资料，无需另设密码。能使用这份 Chrome 个人资料的人仍可查看学习资料。锁定 API 密钥只会限制模型服务的使用。", warning:"JSON 和 Markdown 导出文件未加密，请妥善保管。导入的字幕请自行保留原文件。", partial:"仅导出可读资料",partialCount:(n:number,m:number)=>`已导出 ${n} 条，未导出 ${m} 条。`, phases:{rescue:"部分数据尚未清除。请先导出其他仍可读取的资料，再重试。",unconfirmed:"之前的清除请求无法核验，旧资料的加密已暂停。请先导出资料，再决定是否重新清除。","ready": "学习资料已启用本机加密。", "copy": "正在加密旧资料。", "waiting": "旧副本暂时保留，简幕会在下次启动浏览器时再次核对。", "verify": "正在复核已加密的资料。", "clean": "正在清理已核对的旧副本。", "damaged": "部分资料暂时无法打开，请重试或导出可读资料。", "protected": "无法核验资料或密钥。请保留当前的 Chrome 个人资料，不要卸载扩展或清除数据。", "quota": "存储空间不足，请释放空间后重试。", "blocked": "请关闭其他正在使用简幕数据库的窗口，再重试。", "clearing": "清除未完成，请重试。"},
    title: "学习资料",
    hint: "备份不含个人评分、API 密钥、设置和导入的字幕文件。恢复时只合并资料，不删除本机独有的内容。",
    exporting: "正在导出",
    export: "导出备份",
    importing: "正在恢复",
    import: "恢复备份",
    clearTitle: "清除本机数据",
    clearHint: "清除缓存会保留学习资料、个人评分和设置。删除前可先备份学习资料。个人评分无法从备份中恢复。",
    clearCache: "清除缓存",
    clearCacheQuestion: "清除字幕和视频信息的缓存，以及速览读到的列表？笔记、概览、问答和设置都会保留。",
    clearCacheConfirm: "清除缓存",
    clearNotes: "删除全部笔记",
    clearNotesQuestion: "删除当前 Chrome 个人资料中的全部简幕笔记？删除后无法恢复。",
    clearNotesConfirm: "确认删除",
    clearAll: "清除全部数据",
    clearAllQuestion: "清除简幕在这份 Chrome 个人资料中保存的学习记录、评分、缓存、设置、API 密钥和同意记录？此操作无法撤销。备份不含评分和导入的字幕文件。已导出的文件、网站权限、通行密钥和服务商已收到的数据不会被删除。",
    clearAllConfirm: "全部清除",
  },

  about: {
    title: "关于",
    version: "版本",
    copy: "复制版本和构建号",
    copied: "已复制版本和构建号",
    failed: "未能写入剪贴板，请手动复制上面的版本和构建号。",
    releases: "更新记录",
    source: "源码",
    privacy: "隐私政策",
    issues: "反馈问题",
  },

  preferences: {
    heading: "我的评分",
    notice: "仅在本机保留最近 500 个视频的评分，不上传，也不备份。",
    empty: "在卡片或侧边栏点击星星评分，简幕会在本机调整推荐分。",
    title: "评分如何影响推荐",
    explain: "下图按类型估算新视频的推荐分变化，单位是星。频道和模型原分也会影响最终结果。",
    unknown: "未识别出视频类型。",
    verifyFailed: "评分已清空，暂时无法核对最新数量。",
    channels: (n: number) => `可匹配 ${n} 个频道。`,
    videos: (n: number) => `${n} 个`,
    adjustment: (n: number) => n === 0 ? "不变" : `${n > 0 ? "增加" : "减少"} ${Math.abs(n).toFixed(1)} 星`,
  },

  modes: {
    title: "速读和精读",
    hint: "不到 5 分钟的视频默认用精读，其余用速读。手动切换后，简幕会记住你为这个 UP 主或频道选择的模式。速读时播放满 1 分钟，如果没检测到侧边栏已打开，简幕可能自动切到精读。点击「回到速读」可以撤销。",
    clear: "清除频道阅读偏好",
    clearQuestion: "清除所有频道的阅读偏好？清除后，简幕会根据视频时长选择速读或精读。",
    clearConfirm: "清除",
    cleared: "已清除频道阅读偏好。之后会根据视频时长选择速读或精读。",
    clearFailed: "未能清除频道阅读偏好，请稍后再试。",
    count: (count: number) => `已为 ${count} 个 UP 主或频道保存阅读偏好。`,
  },

  ai: {
    title: "AI 服务",
    hint: "选择服务商，填写模型名称和 API 密钥。列表里没有你的服务商时，请选「自定义」。密钥只会发送到你选择的服务地址。",
    regionTitle: "先选一类服务",
    regions: { domestic: "国内服务", overseas: "海外服务" },
    regionHint: "此选项只会预填下方的服务商。数据存放在哪里，由各服务商决定。",
    provider: "服务商",
    presets: {
      anthropic: "Anthropic Claude",
      openai: "OpenAI",
      deepseek: "DeepSeek",
      gemini: "Google Gemini（OpenAI 兼容端点）",
      moonshot: "月之暗面 Kimi",
      zhipu: "智谱 GLM",
      dashscope: "阿里云百炼（通义千问）",
      siliconflow: "硅基流动 SiliconFlow",
      openrouter: "OpenRouter",
      ollama: "Ollama（本机）",
      custom: "自定义",
    } satisfies Readonly<Record<PresetId, string>>,
    // 密钥页链接前后的文字，空格写在这里，链接放中间。
    docsBefore: "到 ",
    docsLink: (provider: string) => `${provider} 的控制台`,
    docsAfter: " 创建 API 密钥。",
    protocol: "API 协议",
    protocols: {
      openai: "OpenAI 兼容（多数服务）",
      "openai-responses": "OpenAI Responses（OpenAI 官方）",
      anthropic: "Anthropic（Claude）",
    },
    protocolHint: "不确定时，选择 OpenAI 兼容。",
    baseUrl: "API 地址",
    baseUrlHint: "地址填到版本号即可，例如 /v1。请使用 HTTPS。本机服务（localhost 或 127.0.0.1）也可以用 HTTP。",
    apiKey: "API 密钥",
    clearKey: "清除密钥",
    clearKeyQuestion: "删除本次会话中的 API 密钥和本机加密保存的副本？下次使用这项服务时，需要重新填写密钥。",
    clearKeyConfirm: "删除密钥",
    keyHint: "默认在退出浏览器或重新加载简幕时清空 API 密钥，下次使用时需要重新填写。",
    // 只在选了 Ollama 或自定义时接在 keyHint 后面，句子之间要空格的语言把空格写在开头。
    localKeyHint: "本机的服务不需要密钥时可以留空。",
    remember: "使用通行密钥加密保存",
    rememberHint: "重启浏览器后需要验证身份。加密后的 API 密钥只保存在本机，不会包含在备份中。通行密钥可能由凭据提供方同步。删除加密的密钥不会删除通行密钥。",
    model: "模型",
    modelPlaceholder: "输入模型名称，或从列表中选择",
    modelPick: "从列表里选",
    fetching: "正在获取",
    fetch: "获取模型列表",
    modelHint: "获取前会先保存上面填的内容。",
    featureModels: "按功能选模型（可选）",
    featureHint: "留空时使用上方的默认模型。核心结论、翻译和划词解释可以改用更快、更便宜的模型。切换服务商时，这些选项会清空。",
    featurePick: (feature: string) => `${feature}：从列表里选`,
    slots: {
      analysis: "概览",
      verdict: "核心结论",
      rewrite: "翻译",
      tidy: "整理字幕",
      qa: "问答",
      notes: "笔记润色",
      explain: "划词解释",
    } satisfies Readonly<Record<Exclude<FeatureSlotId, "frame">, string>>,
    defaultModel: "默认模型",
    saving: "正在保存",
    save: "保存",
    testing: "正在测试",
    test: "测试连接",
    testAll: "测试全部模型",
    hostHint: "保存时，简幕只会申请访问所选服务商的域名。测试连接会先保存设置，再向每个待测模型发送简短请求，可能产生费用。",
    advanced: "高级（推理强度、概览分块）",
    chunk: "概览分块",
    chunks: {
      auto: "自动（推荐）",
      short: "较短：请求数更多，更稳",
      long: "较长（请求较少，通常更快）",
      whole: "尽量整份（请求较少，需要支持长上下文的模型，较容易超时）",
    } satisfies Readonly<Record<AnalysisChunkMode, string>>,
    chunkHint: "多数模型用自动就好。内容有遗漏或请求超时，就选「较短」。模型的上下文够长时，可以试试「尽量整份」，超时再换回其他选项。改了马上生效。",
  },

  consent: {
    title: "使用 AI 功能时会发送什么",
    headings: { category: "会发送", purpose: "用途", recipient: "发给谁", trigger: "什么时候发" } satisfies Readonly<Record<DataConsentKind, string>>,
    joiner: "；",
    updated: "说明有更新，新增的内容：",
    full: "查看完整说明",
    current: "已同意向所选模型服务发送数据",
    collapse: "收起说明",
    withdraw: "撤回同意",
    withdrawn: "已撤回同意，不再发送新请求。已发出的请求仍可能产生费用。",
    agree: "我已了解，并同意在使用 AI 功能时发送上述内容",
    agreeHint: "未同意时，不会向模型服务发送请求。撤回同意后不再发送新请求，已发出的请求仍可能产生费用。",
  },

  efforts: {
    title: "推理强度",
    hint: "推理强度越高，模型可能需要更长时间，费用也可能增加。如果不支持所选档位，简幕会标明实际采用的最接近档位。更改立即生效。",
    pending: "服务商或模型已更改，保存后才会标出实际档位。",
    labels: { off: "关", low: "低", medium: "中", high: "高" } satisfies Readonly<Record<Effort, string>>,
    cannotDisable: (lowest: string) => `这个模型无法关闭推理，将使用最低档「${lowest}」`,
    serviceDecides: "推理强度由服务商决定，无法手动调整",
    alwaysOff: "这个模型不支持调整推理强度，将使用「关」",
    missingLevel: (requested: string, effective: string) => `这个模型没有「${requested}」档，将改用「${effective}」`,
    usageLevelByService: "由服务决定",
    usageHead: (level: string, otherModel: string | null) => `最近一次（${level}${otherModel === null ? "" : `，${otherModel}`}）`,
    usageLine: (head: string, body: string) => `${head}：${body}`,
    usageNone: "服务没有返回用量",
    usageInput: (count: string) => `输入 ${count}`,
    usageOutput: (count: string) => `输出 ${count}`,
    usageReasoning: (count: string) => `推理 ${count}`,
    usageReasoningMissing: "未单独列出推理用量",
    usageTotal: (count: string) => `合计 ${count}`,
    numberLocale: "zh-CN",
  },

  auto: {
    title: "打开时生成概览",
    hint: "开启后，超过设定时长的视频会自动生成概览和核心结论。后台标签页和开启时已打开的视频也会排队。即使还没观看，也可能发送字幕和视频信息并产生费用。同时最多处理 2 个视频，10 分钟内最多 40 个。外文字幕不会自动翻译。",
    instant: "更改立即生效。",
    toggle: "打开时生成概览（消耗 API 额度）",
    askLabel: "开启前先同意数据说明",
    askUpdated: "数据说明有更新，开启前要先同意新增的内容：",
    ask: "开启前要先同意数据说明：",
    agreeAndOn: "同意并开启",
    minutes: "超过多少分钟的视频才生成概览",
    minutesHint: (min: number, max: number) => `请输入 ${min} 至 ${max} 的整数。填 0 表示不限制视频时长。`,
    aboveMax: (max: number, minutes: number) => `最多 ${max} 分钟，已改成 ${minutes}。`,
    belowMin: (min: number, minutes: number) => `最少 ${min} 分钟，已改成 ${minutes}。`,
    notWhole: (minutes: number) => `只能填整数，已改成 ${minutes}。`,
    notOn: (reason: string) => `没能开启：${reason}`,
  },

  status: {
    stale: "设置刚在其他页面改过，已加载最新设置，请再操作一次。",
    badAddress: "API 地址无效。",
    permissionFailed: (reason: string) => `申请权限失败：${reason}`,
    noPermission: (origin: string) => `没有获得 ${origin} 的访问权限，AI 功能无法使用。`,
    notSaved: (reason: string) => `没有保存：${reason}`,
    saved: "已保存。",
    savedRemembered: "密钥已在本机加密保存。",
    savedNotReady: (errors: string) => `已保存，但 AI 功能暂时无法使用：${errors}`,
    modelsFailed: (reason: string) => `设置已保存，但未能获取模型列表。${reason}`,
    fetchedNone: "设置已保存，但服务没有返回任何模型。请手动填写模型名称。",
    fetchedHead: (count: number) => `已保存，找到 ${count} 个模型`,
    fetchedPick: (head: string) => `${head}。请在模型框中选择一个，再点击「保存」。`,
    fetchedReady: (head: string, notes: readonly string[]) => `${head}。可以直接在模型框中选择。${notes.join("")}`,
    notListed: (model: string) => `列表中没有「${model}」。请核对模型名称。有些服务也接受列表外的别名。`,
    notReady: (errors: string) => `AI 功能暂时无法使用：${errors}`,
    keyMissing: "请填写 API 密钥。仅在本次会话使用的密钥会在重启浏览器或重新加载简幕后清空。",
    connected: (feature: string, model: string, reply: string, truncated: boolean) =>
      !truncated && reply === "可用"
        ? `${feature}（${model}）连接正常。`
        : `${feature}（${model}）返回了「${reply}」${truncated ? "（回复已截断）" : ""}。`,
    testFailed: (feature: string, reason: string) => `${feature}：${reason}`,
    rememberAfterSave: "点击「保存」后，简幕才会在本机加密保存 API 密钥。",
    rememberOff: "已移除本机加密保存的副本。API 密钥只保留到本次会话结束。",
    rememberOffFailed: (reason: string) => `未能改为仅在本次会话使用。${reason}`,
    keyCleared: "已删除保存的 API 密钥。",
    keyClearFailed: (reason: string) => `删除失败：${reason}`,
  },

  backup: {
    fileName: (stamp: string) => `简幕备份-${stamp}.json`,
    exported: ({ notes, overviews, qa, translations }: ExportedCounts) => `已导出 ${notes} 条笔记、${overviews} 份概览、${qa} 条问答、${translations} 份译文和整理过的字幕。`,
    exportDropped: "导出时与简幕后台的连接中断，未生成文件。请再次点击「导出备份」。",
    importDropped: "恢复时与简幕后台的连接中断，部分数据可能已恢复。请重新选择同一个文件，已恢复的数据不会重复导入。",
    exportFailed: (reason: string) => `导出失败：${reason}`,
    importFailed: (reason: string) => `恢复失败：${reason}`,
    unreadable: "无法读取文件。文件可能太大，或已被移动。",
    notBackup: "无法识别这个文件，请选择简幕导出的 JSON 备份。",
    clearFailed: (reason: string) => `清除失败：${reason}`,
    clearedNotes: "已删除全部笔记。",
    clearedAll: "已清除简幕在这个浏览器个人资料里保存的全部数据，设置已恢复默认。",
    clearedCache: "已清除缓存。",
    importSummary: ({ counts, promptsDropped }: BackupImportReply) => {
      const { notes, overviews, qa, translations } = counts;
      let text = `合并完成：笔记新增 ${notes.added} 条、更新 ${notes.updated} 条，概览新增 ${overviews.added} 份、更新 ${overviews.updated} 份，问答新增 ${qa.added} 条`;
      // 第 1 版的备份没有译文，没有就不提。
      text += translations.added || translations.updated ? `，译文和整理过的字幕新增 ${translations.added} 份、补上 ${translations.updated} 份。` : "。";
      const skipped = [
        notes.skipped ? `${notes.skipped} 条笔记` : "",
        overviews.skipped ? `${overviews.skipped} 份概览` : "",
        qa.skipped ? `${qa.skipped} 条问答` : "",
        translations.skipped ? `${translations.skipped} 份译文` : "",
      ].filter(Boolean);
      if (skipped.length) text += `备份里有 ${skipped.join("、")}内容不完整或无法安全合并，已跳过。`;
      if(translations.omittedSegments) text+=`已达到存储上限，有 ${translations.omittedSegments} 段译文或整理过的字幕未能合并，请保留原备份。`;
      if (promptsDropped) text += "简幕目前只使用内置提示词，因此未导入备份里的自定义提示词。";
      return text;
    },
  },
};

export type OptionsText = typeof OPTIONS_ZH;
