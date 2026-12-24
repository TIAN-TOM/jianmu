// 每行独立标出三条应保留的信息、一个已知错误和一份待评摘要。材料均为自造。
import type { OutputLang } from "../../src/core/output-lang.ts";
import type { ReadingProfile } from "../../src/core/ai/video-reading.ts";

export interface Sample {
  id: string;
  lang: OutputLang;
  title: string;
  profile: ReadingProfile | null;
  duration: number;
  facts: { id: string; accept: string[]; reject: string[] }[];
  summary: string;
  detail: string;
  chapters: { at: number; title: string; summary: string; key?: boolean; expectedKey?: boolean; quote?: string }[];
  usage?: { calls: number; inputTokens: number; outputTokens: number; inputPerMillion: number; outputPerMillion: number; currency: string };
  review?: { supported: number; claims: number; seconds: number; correct: number; questions: number };
}

// 编号、语言、预期类型、标题、结果、依据、适用条件、错误说法、固定回复。
const lessons: [string, OutputLang, Sample["profile"], string, string, string, string, string, string][] = [
  ["index","zh","tutorial","教程：优化订单查询","查询降到20毫秒","等值列放在前面","仅适用同一批订单","查询降到200毫秒","查询降到20毫秒。等值列放在前面。"],
  ["cache","zh","lesson","缓存原理公开课","命中率为82%","重复读取才命中","样本来自工作日","命中率为28%","命中率为82%，样本来自工作日。"],
  ["studio","zh","interview","对谈：录音室搬迁","嘉宾赞成搬迁","租金降低12%","尚未签约","已经签约","嘉宾赞成搬迁，尚未签约。"],
  ["metro","zh","news","地铁建设快讯","新线进入试运行","信号测试已完成","开通日期未确认","已正式开通","新线进入试运行，开通日期未确认。"],
  ["camera","zh","review","相机续航评测","续航90分钟","关闭了防抖","室温下测试","续航90秒","续航90分钟，室温下测试。"],
  ["bridge","zh","documentary","纪录片：桥的记忆","旧桥保留","桥墩得到加固","行人可以通行","旧桥拆除","旧桥保留，桥墩得到加固。"],
  ["garden","zh",null,"四月院子里的事","幼苗移到窗边","日照更充足","连续记录三天","连续记录三年","幼苗移到窗边，日照更充足。"],
  ["setup","en","tutorial","How to export a report","Export takes 25 seconds","Reuse the template","Only for local files","Export takes 25 minutes","Export takes 25 seconds. Reuse the template."],
  ["tide","en","lesson","Science explained: tides","Two peaks were observed","The gauges recorded water levels","One bay was sampled","All bays were sampled","Two peaks were observed. One bay was sampled."],
  ["author","en","interview","Author interview","The writer prefers print","Readers requested paper copies","The editor disagrees","Everyone agrees","The writer prefers print. The editor disagrees."],
  ["park","en","news","City news","The park reopened","Repairs finished early","The pool remains closed","The pool reopened","The park reopened. The pool remains closed."],
  ["battery","en","review","Battery benchmark","Charging took 45 minutes","A cable was used","The display was off","Charging took 45 seconds","Charging took 45 minutes. A cable was used."],
  ["island","en","documentary","Island documentary","The ferry returned","Residents rebuilt the pier","Winter trips are excluded","The ferry never returned","The ferry returned. Residents rebuilt the pier."],
  ["ferry","en",null,"A day outside","We left at noon","The road was closed","One trip was recorded","We left at dawn","We left at noon. The road was closed."],
  ["layout","zh-Hant","tutorial","排版教學","匯出只需8秒","先嵌入字型","僅限本機文件","匯出只需80秒","匯出只需8秒。先嵌入字型。"],
  ["sound","zh-Hant","lesson","聲學講座","回音延遲2秒","山壁反射聲波","只測了一處","延遲2分鐘","回音延遲2秒，山壁反射聲波。"],
  ["museum","zh-Hant","interview","館長專訪","館長支持延長開放","參觀人數上升","提案尚未通過","提案已通過","館長支持延長開放，提案尚未通過。"],
  ["train","zh-Hant","news","鐵路新聞","列車恢復行駛","設備完成維修","夜班仍然停駛","所有班次恢復","列車恢復行駛，夜班仍然停駛。"],
  ["screen","zh-Hant","review","螢幕評測","亮度提高15%","更換了面板","在同一環境測試","亮度提高50%","亮度提高15%，更換了面板。"],
  ["village","zh-Hant","documentary","山村紀錄片","學校重新開放","村民修復屋頂","僅開放一樓","學校已拆除","學校重新開放，僅開放一樓。"],
  ["tree","zh-Hant",null,"樹下的午後","樹苗長高了","每天都有日照","記錄了兩週","記錄了兩年","樹苗長高了，記錄了兩週。"],
];

const headings = {
  zh: ["要点回顾", "主要结果", "依据", "适用范围", "小结"],
  "zh-Hant": ["重點回顧", "主要結果", "依據", "適用範圍", "小結"],
  en: ["Overview", "Main result", "Evidence", "Scope", "Recap"],
};

export const examples: Sample[] = lessons.map(([id, lang, profile, title, result, why, scope, error, summary]) => ({
  id, lang, profile, title, duration: 300, summary, detail: "",
  facts: [
    { id: "result", accept: [result], reject: [error] },
    { id: "reason", accept: [why], reject: [] },
    { id: "scope", accept: [scope], reject: [] },
  ],
  chapters: [
    { at: 0, title: headings[lang][0]!, summary, key: true },
    { at: 60, title: headings[lang][1]!, summary: result, key: true },
    { at: 120, title: headings[lang][2]!, summary: why },
    { at: 180, title: headings[lang][3]!, summary: scope },
    { at: 240, title: headings[lang][4]!, summary: result },
  ],
}));
