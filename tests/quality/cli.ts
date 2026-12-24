import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { compare, runSuite, totals, type Report } from "./suite.ts";
import type { Sample } from "./samples.ts";

const { values: { input, out, baseline, strict } } = parseArgs({ options: {
  input: { type: "string" }, out: { type: "string" }, baseline: { type: "string" }, strict: { type: "boolean" },
} });
if (strict && !baseline) throw new Error("--strict 需要 --baseline");
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as unknown;
const raw = input ? read(input) : undefined;
if (input && !Array.isArray(raw)) throw new Error("输入必须是样例数组");
const report = await runSuite(raw as Sample[] | undefined);
let revision: string | null = null;
try {
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const head = git("rev-parse", "HEAD");
  revision = head + (git("status", "--porcelain") ? "-dirty" : "");
} catch {
  // 解压的源码也可运行，缺少提交号时留空。
}
const changes = baseline ? compare(read(baseline) as Report, report) : undefined;
const groups = [...new Set(report.rows.map(r => r.track))].map(track => ({
  track, ...totals(report.rows.filter(r => r.track === track)),
}));
console.log("覆盖与错误只核对已标注说法。时间是估算值。fault 是故意写错的对照组。");
for (const g of groups) {
  console.log(`\n${g.track} · ${g.count} 例　摘要覆盖 ${g.covered}/${g.total}　已知错误 ${g.wrong}　读法匹配 ${g.matched}/${g.count}　数值提醒 ${g.warnings}`);
  for (const v of g.views) console.log(`  ${v.target} 秒档　覆盖 ${v.covered}/${g.total}　每分钟 ${v.factsPerMinute?.toFixed(2) ?? "未测"} 个要点　超时 ${v.over} 例`);
  const known = g.covered + g.wrong;
  console.log("  已标注说法精确率", known ? (100 * g.covered / known).toFixed(1) + "%" : "未测");
  if (g.requests) console.log(`  汇总取材 ${g.material}/${g.total}　模拟请求 ${g.requests.calls} 次　输入 ${g.requests.inputChars} 字符　固定回复 ${g.requests.outputChars} 字符　未调用付费服务`);
}
if (input) for (const r of report.rows) {
  const u = r.usage;
  if (r.highlights) {
    const { missed, extra, required, excluded } = r.highlights;
    if (required) console.log(r.id, `重点漏选 ${missed.length}/${required}`, "漏选起点（秒）", missed);
    if (excluded) console.log(r.id, `重点误选 ${extra.length}/${excluded}`, "误选起点（秒）", extra);
  }
  console.log(r.id, "未覆盖", r.hits.missed, "已知错误", r.hits.wrong, "逐条核实准确率", r.review?.accuracy ?? "未测",
    "已标注说法精确率", r.knownPrecision ?? "未测", "每分钟答对", r.review?.correctPerMinute ?? "未测", "费用", u ? u.cost + " " + u.currency : "未测");
}
if (changes) {
  const regressions = changes.filter(c => c.regression);
  console.log("退步的样例", regressions.length, regressions.map(c => c.track + "/" + c.id + " " + c.regressions.join("、")));
  if (strict && regressions.length) process.exitCode = 1;
}
if (out) writeFileSync(out, JSON.stringify({ ...report, revision, groups, changes }, null, 2) + "\n", { flag: "wx", mode: 0o600 });
