// 离线评测。固定回复走真实概览服务，外部已标注结果直接评估，不连接模型服务。
import { createHash } from "node:crypto";
import { checkSample, measure } from "./measure.ts";
import { cases, replay } from "./replay.ts";
import type { Sample } from "./samples.ts";

export interface Row extends ReturnType<typeof measure> {
  track: string;
  requests: { calls: number; inputChars: number; outputChars: number } | null;
}
export const hash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");

export async function runSuite(samples?: Sample[]) {
  const rows: Row[] = [];
  const inputs = samples ? samples.map(sample => ({ track: "external", sample })) : cases();
  if (!inputs.length) throw new Error("没有评测样例");
  const ids = new Set<string>();
  for (const { track, sample } of inputs) {
    checkSample(sample);
    const id = track + "/" + sample.id;
    if (ids.has(id)) throw new Error("重复编号 " + id);
    ids.add(id);
    if (samples) rows.push({ ...measure(sample), track, requests: null });
    else {
      const replayed = await replay(sample);
      rows.push({ ...measure(replayed.sample, replayed.material), track, requests: replayed.cost });
    }
  }
  // 外部对照允许换摘要和费用，但必须保持任务、答案标注、标题和时长不变。
  const basis = samples ? samples.map(({ id, lang, title, profile, facts, duration, chapters }) => {
    const labels = chapters.filter(c => c.expectedKey !== undefined).map(c => [c.at, c.expectedKey]);
    return { id, lang, title, profile, facts, duration, ...(labels.length ? { labels } : {}) };
  }) : inputs;
  return { schema: 1, dataset: hash(basis), run: hash(inputs), rows };
}

export type Report = Awaited<ReturnType<typeof runSuite>>;

export function totals(rows: Row[]) {
  const sum = (get: (r: Row) => number) => rows.reduce((n, r) => n + get(r), 0);
  const total = sum(r => r.total);
  return {
    count: rows.length, total, covered: sum(r => r.hits.covered.length), wrong: sum(r => r.hits.wrong.length),
    matched: sum(r => Number(r.matched)), warnings: sum(r => Number(r.quantityWarning)),
    requests: rows.every(r => r.requests) ? {
      calls: sum(r => r.requests!.calls), inputChars: sum(r => r.requests!.inputChars), outputChars: sum(r => r.requests!.outputChars),
    } : null,
    material: rows.every(r => r.material) ? sum(r => r.material!.covered.length) : null,
    views: [30, 180, 600].map((target, i) => {
      const seconds = sum(r => r.views[i]!.seconds);
      const covered = sum(r => r.views[i]!.hits.covered.length);
      return { target, seconds, covered, over: sum(r => Number(r.views[i]!.over)), factsPerMinute: seconds ? covered * 60 / seconds : null };
    }),
  };
}

export function compare(previous: Report, current: Report) {
  if (previous.schema !== current.schema || previous.dataset !== current.dataset || previous.rows.length !== current.rows.length)
    throw new Error("评测版本、任务或标注不同，不能直接对照");
  return current.rows.map((r, i) => {
    const old = previous.rows[i]!;
    if (old.id !== r.id || old.track !== r.track) throw new Error("评测样例不对应");
    const lost = old.hits.covered.filter(id => !r.hits.covered.includes(id));
    const gained = r.hits.covered.filter(id => !old.hits.covered.includes(id));
    const errors = r.hits.wrong.filter(id => !old.hits.wrong.includes(id));
    const cost = r.usage && old.usage && r.usage.currency === old.usage.currency ? r.usage.cost - old.usage.cost : null;
    const views = r.views.map((v, j) => ({
      target: v.target, seconds: v.seconds - old.views[j]!.seconds,
      lost: old.views[j]!.hits.covered.filter(id => !v.hits.covered.includes(id)),
      gained: v.hits.covered.filter(id => !old.views[j]!.hits.covered.includes(id)),
    }));
    const regressions: string[] = [];
    if (lost.length) regressions.push("摘要漏项");
    if (r.highlights?.missed.some(t => !old.highlights?.missed.includes(t))) regressions.push("重点漏选");
    if (r.highlights?.extra.some(t => !old.highlights?.extra.includes(t))) regressions.push("重点误选");
    if (errors.length) regressions.push("新增错误");
    if (old.matched && !r.matched) regressions.push("分类退步");
    if (r.track === "fault" && old.quantityWarning && !r.quantityWarning) regressions.push("数值提醒丢失");
    if ((r.track === "long" || r.track === "short") && !old.quantityWarning && r.quantityWarning) regressions.push("正常样例新增提醒");
    if (views.some(v => v.lost.length)) regressions.push("选读漏项");
    if (r.views.some((v,j) => v.over && !old.views[j]!.over)) regressions.push("新增超时");
    if (r.views.some((v,j) => v.hits.wrong.some(id => !old.views[j]!.hits.wrong.includes(id)))) regressions.push("选读新增错误");
    if (old.material?.covered.some(id => !r.material?.covered.includes(id))) regressions.push("汇总取材漏项");
    if (old.review && (!r.review || old.review.accuracy > r.review.accuracy || old.review.correctPerMinute > r.review.correctPerMinute)) regressions.push("人工实测退步或缺失");
    if (old.usage && (cost === null || cost > 0)) regressions.push("费用增加或无法对照");
    if ((r.requests?.calls ?? r.usage?.calls ?? 0) > (old.requests?.calls ?? old.usage?.calls ?? 0)) regressions.push("请求增加");
    const regression = regressions.length > 0;
    return { id: r.id, track: r.track, lost, gained, errors, regression, regressions, views,
      matched: Number(r.matched) - Number(old.matched), cost };
  });
}
