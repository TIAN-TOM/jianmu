// 读法只影响本次取材和展示，不改视频的个人评分类别。
import { matchingKinds } from "../ratings.ts";
import { ANCHOR_HANT, EXTRA_TITLES, ROLE_HANT } from "./video-reading-hant.ts";

const profiles = {
  tutorial: {
    focus: "教程先给可达成的结果，按顺序写前提、关键步骤、验证方法和易错点。",
    roles: [
      /准备|依赖|前置|环境|材料清单|\b(?:requirements?|prerequisites?|setup|dependencies|materials)\b/i,
      /步骤|点击|输入|运行|安装|配置|设置|操作|执行|\b(?:step|install|configure|click|run|enter|create|apply)\b/i,
      /验证|报错|排查|故障|检查|避坑|调试|\b(?:verify|check|error|debug|troubleshoot|test)\b/i,
    ],
  },
  interview: {
    focus: "访谈按人物归属观点，交代关键问题、理由与分歧，不把个人说法当成事实。",
    roles: [
      /主持人|嘉宾|提问|回应|认为|主张|观点|表示|\b(?:host|guest|interviewer|argues?|believes?|responds?|says)\b/i,
      /理由|因为|经历|举例|回忆|原因|\b(?:because|reasons?|experience|recalls?|examples?)\b/i,
      /反驳|分歧|质疑|不同意|争议|\b(?:disagree\w*|objections?|dispute\w*|counterpoint|challenges?)\b/i,
    ],
  },
  lesson: {
    focus: "课程或科普先答核心问题，讲清概念、原理、例证与适用范围，区分假设和结果。",
    roles: [
      /定义|概念|术语|含义|什么是|基础|\b(?:definition|concepts?|basics?|what is|means)\b/i,
      /原理|机制|推导|为什么|因为|导致|原因|过程|如何|\b(?:why|how|because|mechanism|causes?|derivation|principle)\b/i,
      /例如|案例|实验|应用|示例|实测|练习|对比|比较|验证|\b(?:examples?|experiment\w*|applications?|exercises?|case study|compared|check)\b/i,
    ],
  },
  news: {
    focus: "新闻区分事件、各方说法和未确认信息，保留时间及出处，不把推测当定论。",
    roles: [
      /发生|公布|宣布|发布|进展|时间线|通过了|\b(?:announced?|released?|published|timeline|happened|reported)\b/i,
      /回应|声明|表示|声称|宣称|认为|分析|评论|\b(?:claims?|said|says|statement|response|analysis|according to)\b/i,
      /未确认|未证实|未经证实|尚未|待核|待确认|传言|据传|可能|推测|预测|暂无|\b(?:unconfirmed|unclear|reportedly|allegedly|might|could|rumou?rs?|speculat\w*|unverified)\b/i,
    ],
  },
  review: {
    focus: "评测先说适合谁，保留测试条件、实测差异和取舍，区分主观体验与测量。",
    roles: [
      /适合|不推荐|选购|建议|人群|推荐给|\b(?:recommend\w*|best for|who should|worth buying)\b/i,
      /测试|实测|跑分|续航|性能|对比|比较|\b(?:tests?|tested|measured|benchmarks?|battery|performance|versus)\b/i,
      /取舍|代价|不足|优点|缺点|优势|劣势|短板|\b(?:trade-?offs?|drawbacks?|downsides?|pros|cons|advantages?)\b/i,
    ],
  },
  documentary: {
    focus: "纪录片保留人物、时间线和关键转折，区分记录、当事人回忆与旁白解读。",
    roles: [
      /背景|起源|历史|早期|当时|\b(?:history|origins?|background|beginnings?)\b/i,
      /当事人|亲历|讲述|回忆|目击|受访|\b(?:witness\w*|recounts?|memories|survivors?)\b/i,
      /转折|后来|影响|结局|结果|最终|\b(?:turning point|impact|consequences?|aftermath|finally)\b/i,
    ],
  },
} as const;

export type ReadingProfile = keyof typeof profiles;
export type Role = "first" | "second" | "third";
const roles = ["first", "second", "third"] as const;

// 「背景」「结果」等通用标题可以帮助分组，单靠它们不能断定视频类型。
const anchors: Record<ReadingProfile, RegExp> = {
  tutorial: /步骤|安装|配置|输入命令|准备材料|排查|手把手|\b(?:step|install|configure|troubleshooting)\b/i,
  interview: /主持人|嘉宾|受访|采访|访谈|\b(?:guest|host|interviewer)\b/i,
  lesson: /定义|推导|原理|概念|实验|\b(?:concepts?|definition|experiment|derivation)\b/i,
  news: /发布|声明|快讯|未证实|事件进展|\b(?:statement|announced|unconfirmed)\b/i,
  review: /实测|跑分|续航|选购|优缺点|\b(?:benchmarks?|trade-?offs?|battery)\b/i,
  documentary: /亲历|目击|当事人|历史背景|\b(?:eyewitness|survivors?)\b/i,
};

// 标题不明确时，至少两个章节各自指向同一类型的不同方面才采用。多种类型同时成立时回退。
export function readingProfile(title: string, headings: readonly string[] = []): ReadingProfile | null {
  const kinds = matchingKinds(title);
  const choices = new Set(kinds.map((kind) => kind === "course" || kind === "science" ? "lesson" : kind));
  // 补充仅用于阅读的常见体裁写法。保留原有评分分类，避免把音乐、日记等强行归类。
  const text = title.slice(0, 500).normalize("NFKC");
  if (!choices.size) {
    if (/零基础上手|入门指南|\bgetting started with\b/i.test(text) || EXTRA_TITLES.tutorial.test(text)) choices.add("tutorial");
    if (/工作原理|运作原理|科学原理|原理解析|\bexplained\s*$/i.test(text) || EXTRA_TITLES.lesson.test(text)) choices.add("lesson");
    if (/要闻|新闻综述|\bdaily briefing\b/i.test(text) || EXTRA_TITLES.news.test(text)) choices.add("news");
    if (/纪实/.test(text) || EXTRA_TITLES.documentary.test(text)) choices.add("documentary");
  }
  if (choices.size === 1) {
    const [profile] = choices;
    return profile && Object.hasOwn(profiles, profile) ? (profile as ReadingProfile) : null;
  }
  let winner: ReadingProfile | null = null;
  for (const profile of Object.keys(profiles) as ReadingProfile[]) {
    if (choices.size && !choices.has(profile)) continue;
    const evidence = new Set<Role>();
    let anchored = false;
    for (const heading of headings) {
      const text = heading.slice(0, 300).normalize("NFKC");
      const hits = patterns(profile, text);
      // 一个标题内的多个词不能当成几章的独立判断。
      if (hits.size !== 1) continue;
      evidence.add([...hits][0]!);
      anchored ||= anchors[profile].test(text) || ANCHOR_HANT[profile].test(text);
      if (anchored && evidence.size >= 2) break;
    }
    if (!anchored || evidence.size < 2) continue;
    if (winner) return null;
    winner = profile;
  }
  return winner;
}

function patterns(profile: ReadingProfile, text: string): Set<Role> {
  const matches = new Set<Role>();
  const normalized = text.normalize("NFKC");
  profiles[profile].roles.forEach((pattern, i) => {
    if (pattern.test(normalized) || ROLE_HANT[profile][i]?.test(normalized)) matches.add(roles[i]!);
  });
  return matches;
}

export function readingRole(profile: ReadingProfile, title: string, summary: string): Role | undefined {
  const heading = patterns(profile, title);
  const body = patterns(profile, summary);
  // 不能因为同一段还提到发布或声明就把传言列进事件进展。分歧和风险同理。
  if (profile !== "lesson" && profile !== "documentary" && (body.has("third") || heading.has("third"))) return "third";
  return heading.values().next().value ?? body.values().next().value;
}

export function readingFocus(profile: ReadingProfile | null): string {
  return profile ? "材料符合时，" + profiles[profile].focus + "\n" : "";
}
