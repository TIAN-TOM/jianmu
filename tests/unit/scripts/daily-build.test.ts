// 只在临时目录里打日用入口，不覆盖并行测试和发行包用的 build/。
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { buildId, bundleOptions } from "../../../scripts/build.mjs";
import { dailyBundles, runtimeId } from "../../../scripts/lib/daily-build.mjs";
import { DAILY_FEATURES } from "../../../src/shared/features.ts";

test("日用运行标识只放过页面资源，清单直接注入的样式和新增文件仍触发重载", () => {
  const manifest = { background: { service_worker: "background.js" }, content_scripts: [{ css: ["ui/injected.css"] }], version: "1" };
  const files = new Map([["manifest.json", Buffer.from(JSON.stringify(manifest))]]);
  const id = runtimeId(files);
  for (const path of ["pages/options.html", "pages/card.js", "pages/sidepanel.css", "ui/themes/band.css", "ui.css", "theme.css"]) {
    files.set(path, Buffer.from("new"));
    assert.equal(runtimeId(files), id, path);
  }
  for (const path of ["content/youtube.js", "ui/injected.css", "icons/icon-16.png", "_locales/en/messages.json", "unknown.js"]) {
    const changed = new Map(files).set(path, Buffer.from("one"));
    assert.notEqual(runtimeId(changed), id, path);
    assert.notEqual(runtimeId(new Map(changed).set(path, Buffer.from("two"))), runtimeId(changed), path);
    assert.equal(runtimeId(new Map([...changed].reverse())), runtimeId(changed));
  }
  files.set("manifest.json", Buffer.from(JSON.stringify({ ...manifest, version: "2" })));
  assert.notEqual(runtimeId(files), id);
});

test("日用页面改动更新关于，不改后台；后台变化后四个页面和磁盘都用新的运行标识", async () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-build-"));
  const display = buildId(DAILY_FEATURES);
  const compile = async (about: string, changed?: string) => {
    const options = bundleOptions(DAILY_FEATURES).map(option => ({
      ...option,
      outfile: join(dir, option.outfile!.slice("build/".length)),
      ...(option.outfile === changed ? { footer: { js: "console.info('new');" } } : {}),
    }));
    const bundles = dailyBundles(options, dir, [join(dir, "manifest.json")], () => about);
    await Promise.all(bundles.map(options => build(options)));
    const read = (name: string) => readFileSync(join(dir, name), "utf8");
    const id = read("build-id.txt").trim();
    assert.match(id, /^[a-f0-9]{16}$/);
    for (const file of ["background.js", "pages/options.js", "pages/sidepanel.js", "pages/card.js", "pages/triage.js"]) {
      assert.ok(read(file).includes(`"${id}"`), file);
      assert.equal(read(file).includes(`"${about}"`), file === "pages/options.js", file);
      assert.doesNotMatch(read(file), /__JIANMU_DAILY_/);
    }
    return { id, background: read("background.js") };
  };
  try {
    writeFileSync(join(dir, "manifest.json"), JSON.stringify({ background: { service_worker: "background.js" } }));
    const first = await compile(display);
    assert.deepEqual(await compile("1111111111111111", "build/pages/options.js"), first);
    assert.notEqual((await compile("2222222222222222", "build/background.js")).id, first.id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
