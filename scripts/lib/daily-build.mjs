// 日用包从固定目录加载。页面重新打开就能读到新文件，后台和已注入的脚本则需要整包重载。
// 后台自检和页面启动握手都沿用 BUILD_ID 及 build-id.txt，只有「关于」显示完整构建号。
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { BUILD_ID_FILE } from "../../src/shared/build-id.ts";

const RUNTIME = "__JIANMU_DAILY_RUNTIME_ID__";
const DISPLAY = "__JIANMU_DAILY_DISPLAY_ID__";

// 只豁免重新打开页面就能更新的文件。未知文件默认要求重载，清单注入站点的文件也不能豁免。
/** @param {ReadonlyMap<string, Uint8Array>} files */
export function runtimeId(files) {
  const raw = files.get("manifest.json");
  if (!raw) throw new Error("计算日用运行标识时缺少清单");
  const manifest = JSON.parse(Buffer.from(raw).toString("utf8"));
  const injected = new Set([manifest.background.service_worker]);
  for (const script of manifest.content_scripts ?? []) {
    for (const file of [...(script.js ?? []), ...(script.css ?? [])]) injected.add(file);
  }
  const hash = createHash("sha256");
  for (const [file, bytes] of [...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
    if (file === BUILD_ID_FILE) continue;
    if (!injected.has(file) && /^(?:pages\/[^/]+\.(?:html|js|css)|ui\/.+\.css|(?:theme|ui)\.css)$/.test(file)) continue;
    hash.update(`${file}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest("hex").slice(0, 16);
}

/**
 * 各入口先用固定占位符打到内存。等后台、内容脚本和页面都齐了再一起写，最后才公布运行标识。
 * 监听模式重建单个入口时也用这一批最新产物计算，不把上一轮已经替换进去的标识算进下一轮。
 * @param {import("esbuild").BuildOptions[]} bundles
 * @param {string} out
 * @param {string[]} staticFiles
 * @param {() => string} buildId
 */
export function dailyBundles(bundles, out, staticFiles, buildId) {
  /** @param {string} path */
  const nameOf = path => relative(out, path).split(sep).join("/");
  /** @type {Map<string, Uint8Array>} */
  const assets = new Map(staticFiles.map(path => [nameOf(path), readFileSync(path)]));
  /** @type {Map<string, import("esbuild").OutputFile>} */
  const scripts = new Map();
  /** @type {import("esbuild").Plugin} */
  const ids = {
    name: "daily-ids",
    setup(builder) {
      // 「关于」里的显示和复制共用这个导入。其余入口仍从原模块读取运行标识。
      builder.onResolve({ filter: /\/build-id\.ts$/ }, ({ importer }) => {
        if (importer.endsWith(join("options", "about-section.tsx"))) return { path: "about", namespace: "daily" };
      });
      builder.onLoad({ filter: /.*/, namespace: "daily" }, () => ({ contents: `export const BUILD_ID = "${DISPLAY}";` }));
      builder.onEnd(({ errors, outputFiles }) => {
        if (errors.length) return;
        const [output] = outputFiles ?? [];
        if (!output || outputFiles?.length !== 1) throw new Error("日用构建每个入口应只生成一个脚本");
        const name = nameOf(output.path);
        // 不能让展示用的值混进后台或注入脚本，否则页面更新也会改变它们的成品。
        if (output.text.includes(DISPLAY) !== (name === "pages/options.js")) throw new Error(`日用构建号的引用位置异常：${name}`);
        scripts.set(name, output);
        if (scripts.size !== bundles.length) return;
        const files = new Map(assets);
        for (const [file, script] of scripts) files.set(file, script.contents);
        const runtime = runtimeId(files);
        const display = buildId();
        for (const script of scripts.values()) {
          mkdirSync(dirname(script.path), { recursive: true });
          writeFileSync(script.path, script.text.replaceAll(RUNTIME, runtime).replaceAll(DISPLAY, display));
        }
        writeFileSync(join(out, BUILD_ID_FILE), runtime + "\n");
      });
    },
  };
  return bundles.map(options => ({
    ...options,
    write: false,
    define: { ...options.define, __JIANMU_BUILD_ID__: JSON.stringify(RUNTIME) },
    plugins: [...(options.plugins ?? []), ids],
  }));
}
