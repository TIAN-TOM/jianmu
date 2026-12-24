import assert from "node:assert/strict";
import { unmatchedQuantity } from "../../src/core/ai/quantities.ts";
import { readingLead, readingPlan } from "../../src/pages/sidepanel/reading-time.ts";
import type { Sample } from "./samples.ts";

const normal = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

// 标注是字面短语和允许的同义写法。错误优先，不能凭同时说过正确答案就抵消错误。
export function matchFacts(facts: Sample["facts"], text: string) {
  const source = normal(text);
  const covered: string[] = [];
  const wrong: string[] = [];
  const missed: string[] = [];
  for (const { id, accept, reject } of facts) {
    const has = (phrase: string) => {
      const word = normal(phrase);
      if (!word) return false;
      // 20 ms 不能命中 120 ms；英文短词也不应命中另一词内部。
      for (let i = source.indexOf(word); i >= 0; i = source.indexOf(word, i + 1)) {
        const left = source[i - 1] ?? "";
        const right = source[i + word.length] ?? "";
        if (/^[a-z0-9]/.test(word) && /[a-z0-9]/.test(left)) continue;
        if (/^[0-9]/.test(word) && /[.−-]/.test(left)) continue;
        if (/[a-z0-9]$/.test(word) && /[a-z0-9]/.test(right)) continue;
        if (/[0-9]$/.test(word) && /^\.\d/.test(source.slice(i + word.length))) continue;
        return true;
      }
      return false;
    };
    if (reject.some(has)) wrong.push(id);
    else if (accept.some(has)) covered.push(id);
    else missed.push(id);
  }
  return { covered, wrong, missed };
}

export function checkSample(s: Sample) {
  const valid = (x: string) => typeof x === "string" && Boolean(x.trim());
  assert.ok(valid(s.id) && valid(s.title) && typeof s.summary === "string" && typeof s.detail === "string", "Missing text fields");
  assert.ok(["zh", "zh-Hant", "en"].includes(s.lang) && [null,"lesson","tutorial","interview","news","documentary","review"].includes(s.profile));
  assert.ok(Number.isFinite(s.duration) && s.duration > 0);
  assert.ok(Array.isArray(s.facts) && s.facts.length && new Set(s.facts.map(f => f.id)).size === s.facts.length);
  for (const f of s.facts) {
    assert.ok(valid(f.id) && Array.isArray(f.accept) && f.accept.length && f.accept.every(valid) && Array.isArray(f.reject) && f.reject.every(valid));
    assert.ok(!f.reject.some((x) => f.accept.map(normal).includes(normal(x))));
  }
  assert.ok(Array.isArray(s.chapters));
  s.chapters.forEach((c,i) => {
    assert.ok(c.expectedKey === undefined || typeof c.expectedKey === "boolean", "Invalid key annotation");
    assert.ok(Number.isFinite(c.at) && c.at >= 0 && c.at < s.duration && (!i || s.chapters[i-1]!.at < c.at), "Invalid chapter time");
    assert.ok(valid(c.title) && typeof c.summary === "string" && (c.quote === undefined || typeof c.quote === "string") && (c.key === undefined || typeof c.key === "boolean"));
  });
  const u = s.usage;
  if (u !== undefined) {
    assert.ok(typeof u.currency === "string" && [u.calls,u.inputTokens,u.outputTokens].every(n => Number.isSafeInteger(n) && n >= 0));
    assert.ok([u.inputPerMillion,u.outputPerMillion].every(n => Number.isFinite(n) && n >= 0) && /^[A-Z]{3}$/.test(u.currency));
  }
  if (u) assert.ok(Number.isFinite(u.inputTokens * u.inputPerMillion + u.outputTokens * u.outputPerMillion));
  const review = s.review;
  if (review !== undefined) {
    assert.ok([review.supported,review.claims,review.correct,review.questions].every(n => Number.isSafeInteger(n) && n >= 0));
    assert.ok(review.claims > 0 && review.supported <= review.claims && review.questions > 0 && review.correct <= review.questions && Number.isFinite(review.seconds) && review.seconds > 0);
  }
}

export function measure(sample: Sample, material?: string) {
  checkSample(sample);
  const { facts, chapters, title, summary, detail, usage, review } = sample;
  const lead = readingLead(summary, detail);
  const entries = chapters.map(c => ({ ...c, title: c.title.trim(), summary: c.summary.trim(), key: c.key ?? false, quote: c.quote?.trim() ?? "" }));
  const views = ([30,180,600] as const).map(target => {
    const plan = readingPlan(entries, lead, target, title);
    const shown = [lead];
    for (const i of plan.indices) {
      const entry = entries[i]!;
      shown.push(entry.title, entry.summary);
      if (plan.quotes.has(i)) shown.push(entry.quote);
    }
    const hits = matchFacts(facts, shown.join("\n"));
    return { target, seconds: plan.seconds, over: plan.seconds > target,
      hits, indices: plan.indices, profile: plan.profile,
      factsPerMinute: plan.seconds ? 60 * hits.covered.length / plan.seconds : null };
  });
  const model = { verdict: { summary, value: detail },
    chapters: chapters.map(c => ({...c,timestampSeconds:c.at})),
    keyQuotes: chapters.flatMap(c=>c.quote ? [{quote:c.quote,timestampSeconds:c.at}]:[]) };
  const hits = matchFacts(facts, lead);
  const known = hits.covered.length + hits.wrong.length;
  // 漏选和误选分别计数。未标注的章允许选或不选，不能当作反例。
  const required = chapters.filter(c => c.expectedKey === true);
  const excluded = chapters.filter(c => c.expectedKey === false);
  const highlights = required.length || excluded.length ? {
    required: required.length, excluded: excluded.length,
    missed: required.filter(c => !c.key).map(c => c.at),
    extra: excluded.filter(c => c.key).map(c => c.at),
  } : null;
  return {
    id: sample.id, lang: sample.lang, total: facts.length, hits, highlights, completeness: hits.covered.length / facts.length,
    knownPrecision: known ? hits.covered.length / known : null,
    quantityWarning: Boolean(unmatchedQuantity(model)),
    material: material === undefined ? null : matchFacts(facts, material), views,
    expected: sample.profile, actual: views[0]!.profile, matched: sample.profile === views[0]!.profile,
    review: review ? { ...review, accuracy: review.supported / review.claims, correctPerMinute: 60 * review.correct / review.seconds } : null,
    usage: usage ? { ...usage, cost: (usage.inputTokens * usage.inputPerMillion + usage.outputTokens * usage.outputPerMillion) / 1e6 } : null,
  };
}
