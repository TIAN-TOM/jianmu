// 核对这次变更的提交标题；版本号取提交前后的 package.json。
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** @param {string} subject @param {boolean} versionChanged */
export function subjectProblem(subject, versionChanged) {
  const match = /^([a-z]+)(?:\([^()]+\))?!?: (\S.*)$/u.exec(subject);
  if (!match || !/\p{Script=Han}/u.test(match[2] ?? "") || /[。. ]$/u.test(subject)) {
    return "标题需要英文类型和中文主题，末尾不用句号";
  }
  if (versionChanged && match[1] !== "release") return "修改版本号的提交使用 release 类型";
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.argv[2];
  if (!base || !/^[0-9a-f]{40}$/u.test(base)) throw new Error("需要比较起点的完整提交号");
  const git = (/** @type {string[]} */ ...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const version = (/** @type {string} */ ref) => JSON.parse(git("show", `${ref}:package.json`)).version;
  const commits = git("rev-list", "--no-merges", `${base}..HEAD`).split("\n").filter(Boolean);
  for (const commit of commits) {
    const subject = git("show", "-s", "--format=%s", commit);
    const problem = subjectProblem(subject, version(commit) !== version(`${commit}^`));
    if (problem) {
      console.error(`${commit.slice(0, 8)}：${problem}`);
      process.exitCode = 1;
    }
  }
}
