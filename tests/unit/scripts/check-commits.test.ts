import assert from "node:assert/strict";
import { test } from "node:test";
import { subjectProblem } from "../../../scripts/check-commits.mjs";

test("提交标题使用英文类型、中文主题，修改版本号时用 release", () => {
  for (const title of ["fix: 修正提示", "feat(设置)!: 更新字段", "release: 升到 1.0"]) {
    assert.equal(subjectProblem(title, title.startsWith("release:")), null);
  }
  for (const title of ["修正提示", "修复: 修正提示", "fix: update settings", "fix: 修正提示。"]) {
    assert.ok(subjectProblem(title, false));
  }
  assert.ok(subjectProblem("fix: 修改版本号", true));
});
