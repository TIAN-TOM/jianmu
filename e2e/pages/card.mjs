// 播放页卡片的正文、头部操作、生成进度、主题和语言。在真实的框架尺寸下检查位置和点击。
import assert from "node:assert/strict";
import { CARD_HEIGHT } from "../../src/content/card-frame.ts";
import { describe } from "../../src/core/errors.ts";
import { cardSetupHint } from "../../src/pages/shared/config.ts";
import { PANEL_REFUSED_NOTE } from "../../src/pages/card/glance.ts";
import { NEED_LOGIN_TEXT, NOT_READ_TEXT } from "../../src/pages/card/model.ts";
import { PAGE_PATHS, SETTINGS_STORAGE_KEY } from "../../src/shared/names.ts";
import { UI_FONT_SCALES } from "../../src/shared/settings-schema.ts";
import { verdictName } from "../../src/core/ai/verdict.ts";
import { charsIn, SIMPLIFIED_ONLY } from "../../tests/helpers/hant-chars.ts";
import { ACCENT_THEMES } from "../../src/shared/settings-schema.ts";
import { scenario } from "./harness.mjs";

const test = scenario(import.meta.url);
const SAMPLE = "pages/card-sample.html";
// 右栏里卡片的宽度：和播放页右栏差不多，窄一点更容易撑高。
const FRAME_WIDTH = 320;
// 卡片实际会有的最窄宽度：播放页右栏收到最窄时。
const NARROWEST = 300;

async function waitForChapterLayout(page) {
  await page.waitFor("目录和卡片共用一个滚动区", `(() => {
    const list = document.getElementById("card-chapters");
    const body = document.getElementById("card-body");
    return list?.offsetHeight > 0 && body?.clientHeight > 0 && list.scrollHeight <= list.clientHeight + 1 && body.hasAttribute("data-scrollable");
  })()`);
}

test("卡片：等待第一段时笔画变形、高光从左往右扫，进度和停止按钮不跳动", async ({ open }) => {
  const page = await open(`${SAMPLE}#starting`);
  await page.setWidth(NARROWEST, CARD_HEIGHT.max);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 125 });
  await page.setReducedMotion(false);
  await page.waitFor("笔画与流光都在动", `document.querySelectorAll(".writing-sign path").length > 0 &&
    document.querySelector(".writing-text").getAnimations().some(a => a.playState === "running")`);
  const sample = (time) => page.call(`time => {
    const region = document.querySelector("#card-progress");
    for (const animation of region.querySelector(".writing").getAnimations({ subtree: true })) {
      animation.pause();
      animation.currentTime = time;
    }
    const text = region.querySelector(".writing-text");
    const css = getComputedStyle(text);
    const stop = region.querySelector("button").getBoundingClientRect();
    const bar = region.querySelector(".card-bar");
    return {
      shape: getComputedStyle(region.querySelector(".writing-nib")).d,
      x: parseFloat(css.backgroundPositionX),
      actual: region.querySelector('[role="status"]').innerText.trim(),
      progressWidth: bar.getBoundingClientRect().width,
      labelFits: text.scrollWidth <= text.clientWidth + 1 && text.getBoundingClientRect().right <= stop.left,
      stop: [stop.x, stop.y, stop.width, stop.height],
    };
  }`, time);
  const frames = [];
  for (const time of [0, 120, 1100, 1650, 2220, 4500, 5050, 5620, 6800]) frames.push(await sample(time));
  const [start, first, early, late, pen, captions, second, secondEnd, restart] = frames;
  assert.notEqual(first.shape, start.shape, "点完就有反馈，不先停在播放键上");
  assert.equal(restart.shape, start.shape, "循环衔接时不跳帧");
  assert.ok(captions.x > second.x && second.x > secondEnd.x, "下一道高光仍从左到右");
  assert.equal(second.shape, captions.shape);
  assert.equal(new Set([start.shape, pen.shape, captions.shape]).size, 3);
  assert.ok(start.x > early.x && early.x > late.x && late.x > pen.x && pen.x >= 0 && start.x <= 100);
  assert.match(start.actual, /0\/3/);
  for (const frame of frames) {
    assert.equal(frame.actual, start.actual);
    assert.equal(frame.progressWidth, 0);
    assert.ok(frame.labelFits);
    assert.deepEqual(frame.stop, start.stop);
  }
  const idle = `(() => {
    const word = document.querySelector(".writing-text");
    return document.querySelector(".writing").getAnimations({subtree:true}).length === 0 &&
      getComputedStyle(word).webkitTextFillColor !== "rgba(0, 0, 0, 0)" && word.innerText.includes("0/3");
  })()`;
  await page.setForcedColors(true);
  await page.waitFor("强制配色保留进度文字，停用流光", idle);
  await page.setForcedColors(false);
  await page.setReducedMotion(true);
  await page.waitFor("减少动态效果时显示静态进度", idle);
  assert.equal((await sample(120)).shape, pen.shape, "减少动效时保留静止的羽毛笔");
  await page.setReducedMotion(false);
  await page.click("#card-progress button");
  await page.waitFor("停止后不再播放动效", 'document.querySelector("#card-progress button").disabled && !document.querySelector(".writing")');
});

test("卡片：框架到顶时，更多操作和生成进度都在滚动正文上方，滚到底仍能停止", async ({ open }) => {
  const page = await open(`${SAMPLE}#full`);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: Math.max(...UI_FONT_SCALES) });
  await page.setReducedMotion(true);
  await page.click("#card-more-actions");
  const measured = await page.evaluate(`(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const body = document.querySelector(".card-body");
    body.scrollTop = body.scrollHeight;
    const stop = box("#card-progress button");
    return {
      height: box("#card").height,
      scroll: body.scrollTop,
      order: box(".card-head-row").bottom <= box("#card-tools").top && box("#card-tools").bottom <= box("#card-progress").top && box("#card-progress").bottom <= box(".card-body").top,
      stop: document.elementFromPoint(stop.left + stop.width / 2, stop.top + stop.height / 2)?.closest("#card-progress button")?.textContent,
      writing: document.querySelector(".card-progress-text").textContent,
      copies: document.getElementById("card").innerText.split("正在提炼核心结论…").length - 1,
      footer: Boolean(document.querySelector(".card-actions, .card-body + *")),
    };
  })()`);
  assert.equal(measured.height, CARD_HEIGHT.max);
  assert.ok(measured.scroll > 0);
  assert.deepEqual([measured.order, measured.stop, measured.writing, measured.copies, measured.footer], [true, "停止", "正在提炼核心结论…", 1, false]);
  await page.click("#card-progress button");
  await page.waitFor("点得到停止", `document.querySelector("#card-progress button").disabled && document.querySelector(".card-progress-text").textContent === "正在停止…"`);
});

test("卡片：刚打开只摆结论和章节，从更多操作打开官方总结，不重复视频标题；章节整份都在，一层正文滚动到底会提示、卡片不变高，焦点移到后面的章节时滚过去", async ({ open }) => {
  const page = await open(SAMPLE);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  await waitForChapterLayout(page);
  const read = () =>
    page.evaluate(`(() => {
      const top = (selector) => document.querySelector(selector)?.getBoundingClientRect().top ?? null;
      const list = document.getElementById("card-chapters");
      const body = document.getElementById("card-body");
      const bottom = body.getBoundingClientRect().bottom;
      const rows = [...document.querySelectorAll("#card-overview .chapter")];
      return {
        text: document.getElementById("card").innerText,
        height: document.getElementById("card").getBoundingClientRect().height,
        chapters: rows.length,
        whole: rows.filter((row) => row.getBoundingClientRect().bottom <= bottom + 1).length,
        count: document.querySelector("#card-overview .card-chapter-count")?.textContent ?? null,
        more: Boolean(document.getElementById("card-more")),
        scrollTop: body.scrollTop,
        verdictTop: top("#card-overview .verdict"),
        officialTop: top("#card-official"),
        outline: document.querySelectorAll("#card-official .outline-item").length,
      };
    })()`);

  await waitForChapterLayout(page);
  const first = await read();
  assert.equal(first.chapters, 16, "章节整份都在");
  assert.ok(first.whole > 0 && first.whole < first.chapters);
  assert.equal(await page.evaluate('document.getElementById("card-body").hasAttribute("data-end")'), false);
  assert.equal(first.count, "共 16 章");
  assert.equal(first.more, false, "章节不再有「展开全部」");
  assert.equal(first.officialTop, null, "官方总结收着时正文不留折叠行");
  assert.equal(first.outline, 0, "官方总结收着，提纲不画出来");
  assert.ok(!first.text.includes("样例长视频"), "卡片里不再写视频标题");
  assert.ok(!first.text.includes("B 站官方总结"));

  await page.evaluate(`(() => { const list = document.getElementById("card-body"); list.scrollTop = list.scrollHeight; return true; })()`);
  await page.waitFor("底部提示和回到顶部按钮都在卡片内", `(() => {
    const end = document.querySelector("#card-body[data-end] .card-end");
    const body = document.getElementById("card-body").getBoundingClientRect();
    const box = end?.getBoundingClientRect();
    return box && box.bottom <= body.bottom && box.top >= body.top && end.innerText.includes("已经到底了");
  })()`);
  const scrolled = await read();
  assert.ok(scrolled.scrollTop > 0, "只有正文滚动");
  assert.equal(scrolled.height, first.height, "滚到底卡片不变高");
  const count = await page.evaluate(`(() => {
    const list = document.getElementById("card-chapters");
    const count = document.querySelector(".card-chapter-count");
    const range = document.createRange();
    range.selectNodeContents(count);
    return {
      rightGap: document.getElementById("card-overview").getBoundingClientRect().right - range.getBoundingClientRect().right,
      topGap: count.getBoundingClientRect().top - list.getBoundingClientRect().bottom,
      lastBottom: list.querySelector(".chapter:last-child").getBoundingClientRect().bottom,
      countTop: count.getBoundingClientRect().top,
    };
  })()`);
  assert.ok(Math.abs(count.rightGap) <= 1, "章数文字在列表下方靠正文右边");
  assert.ok(count.topGap >= 0 && count.topGap <= 5, "章数紧贴列表下方");
  assert.ok(count.lastBottom <= count.countTop + 1, "滚到底时章数不盖住最后一章");

  await page.click(".card-end button");
  await page.waitFor("回到顶部时焦点也回到正文", 'document.activeElement?.id === "card-body" && !document.activeElement.scrollTop && !document.activeElement.hasAttribute("data-end")');
  await page.evaluate('document.querySelectorAll("#card-overview .chapter-time")[15].focus()');
  await page.waitFor("焦点移到最后一章，列表滚过去", `document.getElementById("card-body").scrollTop > 0`);

  await page.setReducedMotion(true);
  await page.click("#card-more-actions");
  await page.click("#card-toggle-official");
  await page.waitFor("官方总结点开", `document.querySelectorAll("#card-official .outline-item").length === 12`);
  const expanded = await read();
  assert.ok(expanded.verdictTop < expanded.officialTop);
  assert.equal(await page.evaluate(`document.activeElement?.textContent`), "收起");
  await page.click("#card-official .card-link");
  assert.equal((await read()).officialTop, null);
  assert.equal((await page.focused())?.id, "card-more-actions");
  await page.click("#card-more-actions");
  await page.click("#card-toggle-official");
  await page.click("#card-more-actions");
  assert.equal(await page.evaluate(`document.getElementById("card-toggle-official").getAttribute("aria-expanded")`), "true");
  await page.click("#card-toggle-official");
  assert.equal((await read()).officialTop, null);
});

test("卡片：官方总结的正文真被截了才给「展开全部」，按量出来的算不按字数猜；点了全露，再点收回", async ({ open }) => {
  const page = await open(`${SAMPLE}#official`);
  const read = () =>
    page.evaluate(`(() => {
      const reading = document.querySelector("#card-official .card-reading");
      return { more: document.querySelector("#card-official .card-more")?.textContent ?? null, hidden: reading.scrollHeight > reading.clientHeight + 1, clamp: reading.dataset.clamp ?? null };
    })()`);

  // 宽窄故意差得很开：测试机器上的字体和字宽不一定一样，这两档在哪套字体下结论都不变。
  // 很宽的卡片、标准字号：三行放得下，没有藏着的字，也就没有按钮。
  await page.setWidth(900, CARD_HEIGHT.max);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: Math.min(...UI_FONT_SCALES) });
  await page.waitFor("量完", `!document.querySelector("#card-official .card-more")`);
  assert.deepEqual(await read(), { more: null, hidden: false, clamp: "true" });

  // 很窄的卡片、最大字号：同样的字三行放不下，按钮出现。
  await page.setWidth(200, CARD_HEIGHT.max);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: Math.max(...UI_FONT_SCALES) });
  await page.waitFor("按钮出现", `document.querySelector("#card-official .card-more")?.textContent === "展开全部"`);
  assert.equal((await read()).hidden, true);

  await page.click("#card-official .card-more");
  await page.waitFor("正文全露", `document.querySelector("#card-official .card-more")?.textContent === "收起"`);
  assert.deepEqual(await read(), { more: "收起", hidden: false, clamp: null });
  await page.click("#card-official .card-more");
  await page.waitFor("收回三行", `document.querySelector("#card-official .card-more")?.textContent === "展开全部"`);
});

test("卡片：收起时整张卡片和载入前占位的高度一样，载入完右栏不跳", async ({ open }) => {
  const page = await open(`${SAMPLE}#collapsed`);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  const height = await page.evaluate(`Math.ceil(document.getElementById("card").getBoundingClientRect().height)`);
  assert.equal(height, CARD_HEIGHT.initial);
  assert.ok(await page.evaluate('!!document.getElementById(document.querySelector("#card-toggle").getAttribute("aria-controls"))'), "收起时展开按钮也有对应区域");
});

test("卡片：展开收起有过渡，收起时内容留到过渡走完才拿掉、这期间点不到，高度一路往下走；再展开回到原来的高度；没有过渡时马上拿掉", async ({ open }) => {
  const page = await open(SAMPLE);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  await waitForChapterLayout(page);
  const height = `document.getElementById("card").getBoundingClientRect().height`;
  const settled = `document.getAnimations().every((item) => !(item instanceof CSSTransition))`;
  const full = await page.evaluate(height);
  assert.ok(full > CARD_HEIGHT.initial * 3, `展开着高 ${full} 像素`);

  // 点一下收起：标题栏马上换成收起的样子，下面那一块开始过渡；内容还在，但点不到。隔几帧高度已经在往下走。
  const closing = await page.evaluate(`(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    document.getElementById("card-toggle").click();
    await frame();
    const sheet = document.querySelector(".card-sheet");
    const first = {
      collapsed: document.getElementById("card").dataset.collapsed,
      open: sheet.dataset.open,
      body: document.getElementById("card-body") !== null,
      inert: sheet.firstElementChild.inert,
      moving: sheet.getAnimations().some((item) => item instanceof CSSTransition && item.transitionProperty === "grid-template-rows"),
    };
    await frame();
    await frame();
    await frame();
    return { ...first, later: ${height} };
  })()`);
  assert.deepEqual({ collapsed: closing.collapsed, open: closing.open, body: closing.body, inert: closing.inert, moving: closing.moving }, { collapsed: "true", open: "false", body: true, inert: true, moving: true });
  assert.ok(closing.later < full, `过渡开始几帧以后高 ${closing.later} 像素，展开着是 ${full}`);
  await page.waitFor("过渡走完，内容拿掉", `document.getElementById("card-body") === null && ${settled}`);
  assert.equal(Math.ceil(await page.evaluate(height)), CARD_HEIGHT.initial);

  // 再点一下展开：内容马上回来、点得到，高度长回原来那么高。
  await page.click("#card-toggle");
  await page.waitFor("展开的过渡走完", `document.querySelector(".card-sheet").dataset.open === "true" && document.getElementById("card-body") !== null && ${settled}`);
  await waitForChapterLayout(page);
  assert.deepEqual(await page.evaluate(`({ height: ${height}, inert: document.querySelector(".card-sheet-in").inert })`), { height: full, inert: false });

  // 没有过渡（系统设了减少动效时各个时长都是零）：点收起以后内容马上拿掉，不等过渡结束的事件。
  await page.evaluate(`(["--dur-fast", "--dur", "--dur-mode"].forEach((name) => document.documentElement.style.setProperty(name, "0ms")), true)`);
  const instant = await page.evaluate(`(async () => {
    document.getElementById("card-toggle").click();
    await new Promise((done) => requestAnimationFrame(done));
    return { body: document.getElementById("card-body") !== null, height: Math.ceil(${height}) };
  })()`);
  assert.deepEqual(instant, { body: false, height: CARD_HEIGHT.initial });
});

test("卡片：收起的一行优先写当前章，位置不明时写摘要，放不下就截断、不撑高；侧边栏入口只在展开后的更多菜单里", async ({ open }) => {
  const read = async (hash) => {
    const page = await open(`${SAMPLE}${hash}`);
    await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
    return page.evaluate(`(() => {
      const box = (selector) => { const node = document.querySelector(selector); if (!node) return null; const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right }; };
      const glance = document.getElementById("card-glance");
      return {
        height: Math.ceil(document.getElementById("card").getBoundingClientRect().height),
        name: document.querySelector(".card-name")?.textContent ?? "",
        verdict: document.querySelector(".card-score")?.textContent ?? null,
        ratingText: document.querySelector(".card-score")?.getAttribute("aria-label"),
        glance: glance?.textContent ?? null,
        cut: glance ? glance.querySelector(".card-glance-text").scrollWidth > glance.querySelector(".card-glance-text").clientWidth : false,
        card: box("#card"),
        chevron: box("#card-toggle .card-collapse"),
        frame: box(".card-head-row .card-frame-toggle"),
        frameName: document.querySelector(".card-frame-toggle")?.getAttribute("aria-label"),
        frameText: document.querySelector(".card-frame-toggle")?.textContent,
        panel: box("#card-panel"),
        panelText: document.getElementById("card-panel")?.textContent ?? null,
        more: Boolean(document.getElementById("card-more-actions")),
      };
    })()`);
  };

  // 还没读过时，收起后的左侧只显示名字。
  const plain = await read("#collapsed");
  assert.deepEqual([plain.name, plain.verdict, plain.glance, plain.panelText, plain.height], ["简幕", null, null, null, CARD_HEIGHT.initial]);

  // 有结论、也知道播到哪：当前章之后写星级；很长，截断成一行，卡片不变高；箭头仍然在卡片里。
  const glance = await read("#collapsed-glance");
  assert.equal(glance.verdict, "★3");
  assert.equal(glance.ratingText, "回看价值 3 星，满分 5 星，按章回看");
  assert.match(glance.glance, /^11\/16 样例章节 11：/);
  assert.equal(glance.cut, true, "放不下的章节名截断");
  assert.equal(glance.height, CARD_HEIGHT.initial);
  assert.ok(glance.panel === null && glance.chevron.right <= glance.card.right, JSON.stringify(glance));

  // 旧结论没有理由时写摘要，截断成一行，卡片不变高。
  const summary = await read("?reason=none#collapsed-verdict");
  assert.equal(summary.verdict, "★3");
  assert.ok(summary.glance?.startsWith("这是一段自造的样例文字"), summary.glance);
  assert.deepEqual([summary.cut, summary.height], [true, CARD_HEIGHT.initial]);

  // 只有章节、还没有结论：写「第几章 章节名」，没有判断档，章节名截断成一行。
  const chapters = await read("#collapsed-chapters");
  assert.equal(chapters.verdict, null);
  assert.match(chapters.glance, /^11\/16 样例章节 11：/);
  assert.deepEqual([chapters.cut, chapters.height], [true, CARD_HEIGHT.initial]);

  // 收起那一行上临时说一句话（打不开侧边栏时说的那句）：换掉结论，卡片不变高。
  const note = await read("#collapsed-note");
  assert.deepEqual([note.glance, note.height], [PANEL_REFUSED_NOTE, CARD_HEIGHT.initial]);

  // 侧边栏开着、让位收起：不摆侧边栏入口，箭头右边只留取景框。
  const yielded = await read("#collapsed-yield");
  assert.equal(yielded.panel, null);
  assert.deepEqual([yielded.frameName, yielded.frameText], ["解释画面", ""]);
  assert.ok(yielded.chevron.right <= yielded.frame.left && yielded.frame.right <= yielded.card.right, JSON.stringify(yielded));
  assert.ok(yielded.card.right - yielded.frame.right < 24 && yielded.frame.right - yielded.frame.left >= 24, JSON.stringify(yielded));

  // 侧边栏开着时手动点开，取景框带上文字，更多操作也重新出现。
  const opened = await read("#open-yield");
  assert.equal(opened.frameText, "解释画面");
  assert.deepEqual([opened.panel, opened.more, yielded.more], [null, true, false]);
});

/** 一个元素里看得见的字：只给读屏的（剪成 1 像素的）不算。 */
const VISIBLE_TEXT = `((root) => {
  if (!root) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let shown = getComputedStyle(node.parentElement).visibility !== "hidden";
    for (let item = node.parentElement; shown && item && item !== root.parentElement; item = item.parentElement) {
      const box = item.getBoundingClientRect();
      if (box.width <= 2 || box.height <= 2) shown = false;
    }
    if (shown) text += node.textContent;
  }
  return text;
})`;

test("卡片：三套主题、浅色深色下，展开时把回看评分放到收获后面，收起时保留简短星级，更多操作在头部右边，侧边栏入口收在菜单里", async ({ open }) => {
  for (const accentTheme of Object.keys(ACCENT_THEMES)) {
    for (const themeMode of ["light", "dark"]) {
      const label = `${accentTheme} ${themeMode}`;
      const page = await open(SAMPLE);
      await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
      await page.setAppearance({ accentTheme, themeMode, uiFontScale: Math.min(...UI_FONT_SCALES) });
      const shown = await page.evaluate(`(() => {
        const box = (selector) => { const node = document.querySelector(selector); if (!node) return null; const rect = node.getBoundingClientRect(); return { left: rect.left, right: rect.right, middle: (rect.top + rect.bottom) / 2 }; };
        return {
          head: ${VISIBLE_TEXT}(document.getElementById("card-toggle")),
          headName: document.getElementById("card-toggle").textContent,
          logo: box(".card-logo"),
          logoImage: (() => { const img = document.querySelector(".card-logo"); return [img.getAttribute("src"), img.naturalWidth, img.width, img.height, img.alt, img.getAttribute("aria-hidden")]; })(),
          rating: document.querySelector(".verdict .verdict-name")?.textContent,
          scoreTop: document.querySelector(".verdict-head").getBoundingClientRect().top,
          detailBottom: document.querySelector(".verdict-value").getBoundingClientRect().bottom,
          verdicts: document.querySelectorAll("#card .verdict-name").length,
          paragraphs: [...document.querySelectorAll(".verdict > p")].map(p => ({
            text: p.textContent, weight: getComputedStyle(p).fontWeight, size: getComputedStyle(p).fontSize,
            clipped: p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1,
          })),
          card: box("#card"),
          more: box("#card-more-actions"),
          panel: box("#card-panel"),
          footer: Boolean(document.querySelector(".card-actions")),
          headRow: document.querySelector(".card-head-row").getBoundingClientRect().height,
        };
      })()`);
      assert.equal(shown.head, "简幕", label);
      assert.deepEqual(shown.logoImage, ["../icons/icon-32.png", 32, 16, 16, "", "true"], label);
      assert.ok(shown.detailBottom <= shown.scoreTop, label);
      assert.equal(shown.rating, "按章回看", label);
      assert.equal(shown.verdicts, 1, label);
      assert.deepEqual(shown.paragraphs.map(p => [p.weight, p.size, p.clipped]), [["600", "16px", false], ["400", "15px", false]], label);
      assert.match(shown.paragraphs[0].text, /^这是一段自造的样例文字/);
      assert.match(shown.paragraphs[1].text, /^可以先看演示/);
      assert.equal(shown.headName, "简幕", label);
      assert.ok(!shown.head.includes("总结") && !shown.head.includes("·"), `${label}：${shown.head}`);
      assert.equal(shown.footer, false, label);
      assert.equal(shown.panel, null, label);
      assert.ok(Math.abs(shown.more.middle - shown.logo.middle) < 2, label);
      assert.ok(shown.more.right <= shown.card.right, label);

      await page.setReducedMotion(true);
      await page.click("#card-toggle");
      const line = await page.evaluate(`(() => {
        const glance = document.querySelector(".card-glance-text");
        return {
          verdict: ${VISIBLE_TEXT}(document.querySelector(".card-score")),
          brand: ${VISIBLE_TEXT}(document.querySelector(".card-name")),
          positions: [".card-logo", ".card-score"].map(selector => {
            const r = document.querySelector(selector).getBoundingClientRect();
            return [r.left, (r.top + r.bottom) / 2];
          }),
          glance: ${VISIBLE_TEXT}(glance),
          oneLine: glance ? glance.scrollWidth > glance.clientWidth && glance.getBoundingClientRect().height < 30 : false,
          height: Math.ceil(document.getElementById("card").getBoundingClientRect().height),
          headRow: document.querySelector(".card-head-row").getBoundingClientRect().height,
        };
      })()`);
      // 展开和收起时头部一样高：点收起那一刻高度不往上跳。
      assert.equal(shown.headRow, line.headRow, `${label}：展开时头部高 ${shown.headRow}，收起时 ${line.headRow}`);
      assert.deepEqual(line.positions[0], [shown.logo.left, shown.logo.middle], label);
      assert.ok(line.positions[1][0] > shown.logo.right, label);
      assert.equal(line.verdict, "★3", label);
      assert.equal(line.brand, "", `${label}：收起时不写名字`);
      assert.ok(line.glance?.startsWith("这是一段自造的样例文字"), `${label}：${line.glance}`);
      assert.equal(line.oneLine, true, `${label}：摘要截成一行`);
      assert.equal(line.height, CARD_HEIGHT.initial, label);
    }
  }
});

test("卡片：三套主题、浅色深色下，收起时还没有判断档，头部照样看得见「简幕」，底色是卡片色、高度不变；有结论时先读摘要，再看星级", async ({ open }) => {
  for (const accentTheme of Object.keys(ACCENT_THEMES)) {
    for (const themeMode of ["light", "dark"]) {
      const label = `${accentTheme} ${themeMode}`;
      const read = async (hash) => {
        const page = await open(`${SAMPLE}${hash}`);
        await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
        await page.setAppearance({ accentTheme, themeMode, uiFontScale: Math.min(...UI_FONT_SCALES) });
        return page.evaluate(`(() => {
          const card = document.getElementById("card");
          const row = getComputedStyle(document.querySelector(".card-head-row")).backgroundColor;
          return {
            head: ${VISIBLE_TEXT}(document.getElementById("card-toggle")),
            name: document.querySelector(".card-name")?.textContent ?? null,
            nameColor: getComputedStyle(document.querySelector(".card-name")).color,
            expected: (() => { const probe = document.createElement("i"); probe.style.color = "var(--text)"; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; })(),
            row,
            plainRow: row === "rgba(0, 0, 0, 0)" || row === getComputedStyle(card).backgroundColor,
            height: Math.ceil(card.getBoundingClientRect().height),
          };
        })()`);
      };
      // 还没读过：没有判断档，名字照样在，头部不铺色带，文字是正文色。
      const plain = await read("#collapsed");
      assert.equal(plain.head, "简幕", label);
      assert.equal(plain.height, CARD_HEIGHT.initial, label);
      assert.equal(plain.plainRow, true, `${label}：头部底色 ${plain.row}`);
      assert.equal(plain.nameColor, plain.expected, `${label}：名字的颜色`);
      // 有判断档：名字只给读屏，看得见的是摘要和末尾的星级。
      const judged = await read("#collapsed-verdict");
      assert.ok(judged.head.startsWith("这是一段自造的样例文字") && judged.head.endsWith("★3"), `${label}：${judged.head}`);
      assert.equal(judged.name, "简幕", label);
      assert.equal(judged.height, CARD_HEIGHT.initial, label);
    }
  }
});

test("卡片：旧结论只有摘要或收获和摘要重复时，只显示常规字重的摘要。独立的收获不需要有评分依据", async ({ open }) => {
  for (const value of ["none", "same"]) {
    const page = await open(`${SAMPLE}?reason=none&value=${value}`);
    const body = await page.evaluate(`[...document.querySelector(".verdict").children].map(node => [node.textContent, getComputedStyle(node).fontWeight])`);
    assert.equal(body.length, 2);
    assert.match(body[1][0], /按章回看/);
    assert.match(body[0][0], /^这是一段自造的样例文字/);
    assert.equal(body[0][1], "400");
  }
  const extra = await open(`${SAMPLE}?reason=none`);
  assert.match(await extra.evaluate('document.querySelector(".verdict-value").textContent'), /^可以先看演示/);
  assert.equal(await extra.evaluate('document.querySelectorAll(".verdict-why").length'), 0);
});

test("卡片：评分依据点开才显示分项说明。未知评分不显示指标，旧概览不补分", async ({ open }) => {
  const page = await open(`${SAMPLE}?criteria=yes`);
  assert.equal(await page.evaluate('document.querySelector(".verdict-why").open'), false);
  await page.click(".verdict-why summary");
  await page.waitFor("评分依据已展开", 'Boolean(document.querySelector(".verdict-why[open] .watch-criteria"))');
  assert.deepEqual(await page.evaluate('[...document.querySelectorAll(".watch-criteria dd")].map((node) => node.textContent)'), ["有完整过程", "部分", "较低", "分布在几段"]);
  assert.match(await page.evaluate('document.querySelector(".criteria-note").textContent'), /相关说法未经独立核实/);
  for (const path of ["", "?criteria=yes&verdict=unknown"]) {
    const legacy = await open(`${SAMPLE}${path}`);
    assert.equal(await legacy.evaluate('Boolean(document.querySelector(".watch-criteria"))'), false);
  }
});

test("卡片：个人评分和当前章时间在各档色带、三套主题下能辨认，操作区不小于 24 像素", async ({ open }) => {
  for (const rating of ["1", "3", "4", "unknown"]) {
    const page = await open(`${SAMPLE}?verdict=${rating}&criteria=yes&personal=yes#follow`);
    await page.setWidth(360, CARD_HEIGHT.max);
    await page.setReducedMotion(true);
    await page.evaluate('window.playChapter(0), true');
    await page.click(".rating-trigger");
    await page.waitFor("当前章和评分控件出现", 'Boolean(document.querySelector(".chapter[aria-current]") && document.querySelector(".rating-option input:checked"))');
    for (const theme of rating === "4" ? Object.keys(ACCENT_THEMES) : ["band"]) {
      for (const mode of ["light", "dark"]) {
        const label = `${theme} ${mode} ${rating}`;
        await page.setAppearance({ accentTheme: theme, themeMode: mode, uiFontScale: 100 });
        const selectors = [".rating-trigger", ".rating-sheet > p", ".rating-mine", ".rating-controls .button", ".chapter[aria-current] .chapter-time"];
        if (rating !== "unknown") selectors.push(".rating-score");
        for (const [selector, ratio] of await page.contrastAll(selectors)) assert.ok(ratio >= 4.5, `${label} ${selector} 对比度 ${ratio}`);
        assert.ok(await page.contrastOf(".rating-option") >= 3, `${label} 星形`);
        const targets = await page.evaluate(`[".chapter-time", ".rating-trigger", ".rating-option input", "#card-more-actions", "#tab-transcript"].map(selector => {
          const { width, height } = document.querySelector(selector).getBoundingClientRect();
          return [selector, width, height];
        })`);
        for (const [selector, width, height] of targets) assert.ok(width >= 24 && height >= 24, `${label} ${selector} ${width} × ${height}`);
        assert.equal(await page.overflowsX(), false, label);
      }
    }
  }
});

test("卡片：各档的判断词和星采用对应字色，在三套主题的深浅底色上都能辨认", async ({ open }) => {
  for (const rating of [1, 2, 3, 4, 5, "unknown"]) {
    const page = await open(`${SAMPLE}?verdict=${rating}`);
    await page.setReducedMotion(true);
    for (const accentTheme of Object.keys(ACCENT_THEMES)) {
      for (const themeMode of ["light", "dark"]) {
        await page.setAppearance({ accentTheme, themeMode, uiFontScale: 100 });
        const band = accentTheme === "band";
        const unknown = rating === "unknown";
        const ink = "var(--verdict)";
        const bandInk = "var(--band-ink)";
        const colors = await page.call(`(expected) => {
          const probe = document.createElement("span");
          document.querySelector(".verdict").append(probe);
          probe.style.color = expected;
          const style = getComputedStyle(probe).color;
          probe.remove();
          return { expected: style, actual: [...document.querySelectorAll(".verdict-label .verdict-name, .verdict-label svg")].map(node => getComputedStyle(node).color) };
        }`, band ? bandInk : ink);
        const label = `${rating} ${accentTheme} ${themeMode}`;
        const expected = Array(unknown ? 1 : 2).fill(colors.expected);
        assert.deepEqual(colors.actual, expected, label);
        assert.ok(await page.contrastOf(".verdict-label .verdict-name") >= 4.5, label);
        if (!unknown) assert.ok(await page.contrastOf(".verdict-label svg") >= 3, label);
      }
    }
  }
});

test("卡片：三套主题的官方提纲和章节列表时间列等宽，竖线和标题起点对齐", async ({ open }) => {
  const page = await open(`${SAMPLE}#full`);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  const assertAligned = (positions, label) => {
    const spread = Math.max(...positions) - Math.min(...positions);
    assert.ok(positions.length && spread <= 0.5, `${label}最多相差 ${spread} 个 CSS 像素`);
  };
  for (const accentTheme of Object.keys(ACCENT_THEMES)) {
    await page.setAppearance({ accentTheme, themeMode: "light", uiFontScale: 100 });
    const edges = await page.evaluate(`(() => {
      const nodes = (selector) => [...document.querySelectorAll(selector)];
      const chapters = nodes("#card-overview .chapter-time");
      const outline = nodes("#card-official .outline-item > .chapter-time");
      const titles = nodes("#card-official .outline-title");
      const cells = [...chapters, ...outline];
      const names = nodes("#card-overview .chapter-name");
      const keyTime = chapters.find((node) => node.closest(".chapter[data-key]") && node.textContent.length === 5);
      const range = document.createRange();
      range.selectNodeContents(keyTime);
      return {
        titleLefts: [...names, ...titles].map((node) => node.getBoundingClientRect().left),
        timeLefts: cells.map((node) => node.getBoundingClientRect().left),
        timeRights: cells.map((node) => node.getBoundingClientRect().right),
        borders: [...new Set(cells.map((node) => getComputedStyle(node).borderRightWidth))],
        outlineRows: outline.length,
        keyTimeFits: range.getClientRects().length === 1 && range.getBoundingClientRect().right <= keyTime.getBoundingClientRect().right + 0.5,
        keys: nodes("#card-overview .chapter[data-key]").length,
        lengths: [...new Set(chapters.map((node) => node.textContent.length))],
      };
    })()`);
    assert.equal(edges.keys, 2, "样张里有两章重点");
    assert.deepEqual(edges.lengths, [4, 5], "样张里四位和五位的时间都有");
    assert.ok(edges.outlineRows > 0, accentTheme);
    assert.equal(edges.titleLefts.length, edges.timeLefts.length, `${accentTheme}：每行都有标题和时间列`);
    assertAligned(edges.titleLefts, `${accentTheme}：提纲标题和章节名的左边`);
    assertAligned(edges.timeLefts, `${accentTheme}：时间列的左边`);
    assertAligned(edges.timeRights, `${accentTheme}：时间列的右边`);
    assert.equal(edges.borders.length, 1, `${accentTheme}：时间列的右边线一致`);
    if (accentTheme === "band") assert.ok(edges.keyTimeFits, "色带主题的加粗五位时间完整放在时间列里");
  }
});

test("卡片：换过字幕时结论块标「基于旧字幕」，章节和结论同一份依据只标一次；没换过时不标，也不写「依据字幕」", async ({ open }) => {
  const read = (page) => page.evaluate(`(() => ({ basis: document.querySelector("#card-overview .verdict-basis")?.textContent ?? "", marks: (document.getElementById("card").innerText.match(/基于旧字幕/g) ?? []).length }))()`);
  const stale = await read(await open(`${SAMPLE}#stale`));
  assert.ok(stale.basis.includes("基于旧字幕"), stale.basis);
  assert.equal(stale.marks, 1);
  assert.ok(!stale.basis.includes("依据字幕"), stale.basis);
  const fresh = await read(await open(SAMPLE));
  assert.equal(fresh.marks, 0);
  assert.equal(fresh.basis, "", "依据字幕是常态，卡片不标");
});

test("卡片：结论带着评论区时，口碑那一行默认收着、点开露出要点，要点再点开露出原评论", async ({ open }) => {
  const page = await open(`${SAMPLE}#comments`);
  const read = () => page.evaluate(`(() => ({
    line: document.querySelector("#card-overview .comment-fold-head")?.textContent ?? "",
    expanded: document.querySelector("#card-overview .comment-fold-head")?.getAttribute("aria-expanded") ?? null,
    points: [...document.querySelectorAll("#card-comment-points .comment-point-text")].map((node) => node.textContent),
  }))()`);
  assert.deepEqual(await read(), { line: "已读 17 条评论 有争议", expanded: "false", points: [] });
  await page.evaluate(`(document.querySelector("#card-overview .comment-fold-head").click(), true)`);
  await page.waitFor("点开露出要点", `document.querySelectorAll("#card-comment-points .comment-point-text").length === 2`);
  assert.equal((await read()).expanded, "true");
  assert.equal(await page.evaluate('document.querySelector("#card-comment-points .comment-line-text").innerText'), "样例评论区的一句话");
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll(".comment-point summary")].map(node => node.querySelector(".comment-count")?.textContent ?? null)`), [null, "2 条评论"]);
  await page.evaluate(`(document.querySelector("#card-comment-points .comment-point summary").click(), true)`);
  await page.waitFor("要点点开露出原评论", `document.querySelector("#card-comment-points .comment-quote-text")?.textContent === "样例原评论一"`);
  assert.equal(await page.evaluate(`document.querySelector("#card-comment-points .comment-quote-meta")?.textContent ?? ""`), "置顶 · 赞 120");
});

test("卡片：评论少时仍显示读取条数，旧记录不猜数量，没读到时省去整行。有短评或要点的行能点开", async ({ open }) => {
  for (const [hash, visible, clickable] of [
    ["", false, false],
    ["#comments-few-legacy-only", false, false],
    ["#comments-few-only", true, false],
    ["#comments-filtered-only", true, false],
    ["#comments-only", true, true],
    ["#comments-few", true, true],
    ["#comments", true, true],
  ]) {
    const page = await open(`${SAMPLE}${hash}`);
    const row = await page.evaluate(`(() => {
      const line = document.querySelector("#card-overview .comment-line");
      const button = line?.closest("button");
      return [Boolean(line), Boolean(button), Boolean(document.querySelector("#card-overview .card-chevron"))];
    })()`);
    assert.deepEqual(row, [visible, clickable, clickable], hash);
    if (hash === "#comments-few") assert.equal(await page.evaluate("document.querySelector('.comment-fold-head').innerText.trim()"), "已读 2 条评论");
    if (hash === "#comments-few-only") assert.equal(await page.evaluate("document.querySelector('.comment-line').textContent"), "已读 2 条评论");
    if (hash === "#comments-filtered-only") assert.equal(await page.evaluate("document.querySelector('.comment-line').textContent"), "已读 17 条评论", "过滤后不足三条不代表读到的少");
  }
});

test("卡片：有官方总结时文字链接在生成旁边，确定没有字幕时仍然可以只用官方总结", async ({ open }) => {
  const read = (page) => page.evaluate(`(() => {
    const link = document.getElementById("card-official-verdict");
    return {
      link: link?.textContent ?? "",
      generateBefore: link?.previousElementSibling?.id === "card-generate",
      first: link?.parentElement === document.querySelector(".card-flow").firstElementChild,
      official: Boolean(document.querySelector("#card-official .card-reading")),
    };
  })()`);
  const text = "提炼官方总结（省额度）";
  assert.deepEqual(await read(await open(`${SAMPLE}#official`)), { link: text, generateBefore: true, first: true, official: true });
  const empty = await open(`${SAMPLE}#official-no-captions`);
  assert.deepEqual(await read(empty), { link: text, generateBefore: false, first: true, official: true });
  assert.equal(await empty.evaluate(`Boolean(document.getElementById("card-generate"))`), false);
  for (const width of [800, NARROWEST]) {
    await empty.setWidth(width, CARD_HEIGHT.max);
    const placement = await empty.evaluate(`(() => {
      const reason = document.getElementById("card-status");
      const link = document.getElementById("card-official-verdict");
      const lastLine = Array.from(reason.getClientRects()).at(-1);
      const box = link.getBoundingClientRect();
      const card = document.getElementById("card").getBoundingClientRect();
      const sameLine = box.top < lastLine.bottom && box.bottom > lastLine.top;
      return {
        followsReason: reason.nextElementSibling === link,
        visuallyAfter: sameLine ? box.left >= lastLine.right : box.top >= lastLine.bottom,
        fitsWidth: box.left >= card.left && box.right <= card.right,
      };
    })()`);
    assert.deepEqual(placement, { followsReason: true, visuallyAfter: true, fitsWidth: true }, `${width} 像素宽时，文字链接在提示句右边或下一行，不超出卡片宽度`);
  }
  const verdictOnly = await open(`${SAMPLE}#verdict-only`);
  assert.deepEqual(await read(verdictOnly), { link: "", generateBefore: false, first: false, official: true });
  await verdictOnly.setReducedMotion(true);
  await verdictOnly.click("#card-more-actions");
  assert.deepEqual(await verdictOnly.evaluate(`[...document.querySelectorAll("#card-tools > button")].map(b => b.textContent)`), ["导出学习笔记", "打开侧边栏", "设置"]);
  assert.equal((await read(await open(SAMPLE))).link, "");
  assert.equal((await read(await open(`${SAMPLE}#setup-key`))).link, "");
});

test("卡片：读取失败、要登录或还没读 YouTube 字幕时，先说原因再给重试", async ({ open }) => {
  for (const [hash, reason] of [
    ["load-failed", describe("RATE_LIMITED", undefined, "zh")],
    ["need-login", NEED_LOGIN_TEXT],
    ["youtube-unread", NOT_READ_TEXT],
  ]) {
    const page = await open(`${SAMPLE}#${hash}`);
    await page.waitFor("重试紧跟原因", `document.querySelector("#card-status + #card-retry")?.previousElementSibling.textContent === ${JSON.stringify(reason)}`);
  }
});

test("卡片：长内容的更多菜单不挤动页签，Esc 和再点入口都能收起，焦点回到入口", async ({ open }) => {
  const page = await open(SAMPLE);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  await waitForChapterLayout(page);
  const read = () => page.evaluate(`(() => {
    const toggle = document.getElementById("card-more-actions");
    return [toggle.getAttribute("aria-label"), toggle.getAttribute("aria-expanded"), document.getElementById("card").offsetHeight];
  })()`);
  const closed = await read();
  assert.deepEqual(closed.slice(0, 2), ["更多操作", "false"]);
  await page.click("#card-more-actions");
  await page.waitFor("操作区过渡走完", `Boolean(document.querySelector(".card-tools-sheet[data-settled]"))`);
  const opened = await read();
  assert.equal(opened[1], "true");
  assert.equal(opened[2], closed[2], "菜单能放得下时保持原高度");
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll("#card-tools > button")].map(b => b.textContent)`), ["重新生成概览会再次使用 API 额度", "B 站官方总结", "导出学习笔记", "打开侧边栏", "设置"]);
  await page.evaluate(`(document.getElementById("card-regenerate").focus(), document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))`);
  await page.waitFor("高度恢复", `document.getElementById("card").offsetHeight === ${closed[2]} && !document.getElementById("card-tools")`);
  assert.deepEqual(await read(), closed);
  assert.equal((await page.focused())?.id, "card-more-actions");
  await page.click("#card-more-actions");
  await page.click("#card-more-actions");
  assert.equal((await read())[1], "false");
  assert.equal((await page.focused())?.id, "card-more-actions");
});

test("卡片：重新生成确认先聚焦取消，刚出现时点击确认不花额度；取消回到操作列表，收起卡片撤掉确认", async ({ open }) => {
  const page = await open(`${SAMPLE}#regenerate`);
  await page.setReducedMotion(true);
  await page.waitFor("概览已经读到", `Boolean(document.getElementById("card-overview"))`);
  await page.click("#card-more-actions");
  const previous = await page.evaluate(`(() => { const r = document.getElementById("card-regenerate").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await page.click("#card-regenerate");
  const confirm = "#card-regenerate-confirm [data-variant='primary']";
  const cancel = "#card-regenerate-confirm [data-variant='text']";
  assert.deepEqual(await page.evaluate(`[
    document.querySelector(".card-confirm-note")?.textContent,
    document.querySelector("${confirm}")?.textContent,
    document.activeElement === document.querySelector("${cancel}"),
    Boolean(document.querySelector("#card-regenerate, #card-toggle-official"))
  ]`), ["重新生成概览会再次使用 API 额度。", "确认重新生成", true, false]);
  assert.equal(await page.evaluate(`document.elementFromPoint(${previous.x}, ${previous.y})?.closest("${confirm}") != null`), false, "确认按钮避开刚才点的位置");
  await page.evaluate(`(document.querySelector("${confirm}").addEventListener("click", e => { window.__confirmClicked = e.isTrusted; }, { once: true }), true)`);
  await page.click(confirm);
  assert.deepEqual(await page.evaluate(`[window.__confirmClicked, Boolean(document.querySelector("${confirm}"))]`), [true, true], "连点第二下不开始生成");
  await page.click(cancel);
  assert.equal((await page.focused())?.id, "card-regenerate");
  await page.click("#card-regenerate");
  await page.click("#card-toggle");
  await page.click("#card-toggle");
  await page.click("#card-more-actions");
  assert.equal(await page.evaluate(`Boolean(document.getElementById("card-regenerate"))`), true);

  const failed = await open(`${SAMPLE}#failed-parts`);
  assert.equal(await failed.evaluate(`document.querySelector("#card-failed-parts.card-note > .card-link")?.textContent`), "补上缺的部分");
  assert.equal(await page.evaluate(`Boolean(document.getElementById("card-failed-parts"))`), false);
});

test("卡片：能提问时发送图标在框里，空着点只聚焦，合成的点击和提交不发，按回车能发送；不能提问时不摆", async ({ open }) => {
  assert.equal(await (await open(SAMPLE)).evaluate(`Boolean(document.getElementById("card-ask-input"))`), false, "不能提问的样张不摆");
  const page = await open(`${SAMPLE}#ask`);
  await waitForChapterLayout(page);
  await page.click("#tab-questions");
  assert.equal(await page.evaluate(`document.getElementById("card-ask-input").placeholder`), "输入问题");
  assert.equal(await page.evaluate(`document.querySelector(".card-ask-send").getAttribute("aria-label")`), "发送");
  const inside = await page.evaluate(`(() => {
    const input = document.getElementById("card-ask-input");
    const box = input.getBoundingClientRect();
    const send = document.querySelector(".card-ask-send").getBoundingClientRect();
    return send.top >= box.top && send.bottom <= box.bottom && send.right <= box.right &&
      send.left >= box.right - parseFloat(getComputedStyle(input).paddingRight);
  })()`);
  assert.ok(inside, "图标在输入框右侧给它留的位置里");
  await page.click(".card-ask-send");
  assert.equal((await page.focused())?.id, "card-ask-input");
  assert.equal(await page.evaluate(`Boolean(document.querySelector(".card-asking, #card-answer"))`), false, "空着点发送不提问");
  await page.evaluate(`(() => {
    const input = document.getElementById("card-ask-input");
    input.value = "合成的问题";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.form.querySelector("button").click();
    input.form.requestSubmit();
    input.form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    return true;
  })()`);
  // 真实的提交在派发的同一刻就进了「正在回答」，所以这时没有它、框里的字也还在，就是没发。
  assert.deepEqual(await page.evaluate(`[document.getElementById("card-ask-input").value, Boolean(document.querySelector(".card-asking, #card-answer"))]`), ["合成的问题", false], "合成的提交不发");
  await page.evaluate(`(() => { const input = document.getElementById("card-ask-input"); input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);

  await page.click("#card-ask-input");
  await page.composeText("正在选词");
  await page.pressEnter();
  assert.deepEqual(await page.evaluate(`[document.activeElement.value, !!document.querySelector(".card-asking, #card-answer")]`),
    ["正在选词", false], "输入法的回车不发送，也不清空问题");
  await page.insertText("样例问题");
  await page.pressEnter();
  await page.waitFor("回答摆出来", `document.querySelector("#card-answer .card-answer-text")?.textContent === "样例回答见1:30。"`);
  assert.equal(await page.evaluate(`document.querySelector("#card-answer .card-question")?.textContent ?? ""`), "样例问题");
});

test("卡片：点发送图标能提问，回答里的时间点贴着正文，行尾放不下句号时一起换行，点时间仍能跳", async ({ open }) => {
  const page = await open(`${SAMPLE}#ask`);
  await waitForChapterLayout(page);
  await page.click("#tab-questions");
  await page.click("#card-ask-input");
  await page.insertText("样例问题");
  await page.click(".card-ask-send");
  await page.waitFor("回答摆出来", `document.querySelector(".card-answer-text")?.textContent === "样例回答见1:30。"`);
  const measured = await page.evaluate(`(() => {
    const answer = document.querySelector(".card-answer-text");
    const stamp = answer.querySelector(".stamp");
    const walker = document.createTreeWalker(answer, NodeFilter.SHOW_TEXT);
    const prefix = walker.nextNode();
    let period;
    while (walker.nextNode()) {
      if (walker.currentNode.textContent === "。") period = walker.currentNode;
    }
    const rect = (node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    };
    const before = rect(stamp);
    const leadingGap = before.left - rect(prefix).right;
    const trailingGap = rect(period).left - before.right;
    // 量到时间末尾再留半个句号宽，让行尾放得下时间、放不下整个句号。
    answer.style.width = (before.right - answer.getBoundingClientRect().left + rect(period).width / 2) + "px";
    const after = rect(stamp);
    const stop = rect(period);
    return { leadingGap, trailingGap, wrapped: after.top >= rect(prefix).bottom, together: stop.top < after.bottom && after.top < stop.bottom };
  })()`);
  assert.ok(Math.abs(measured.leadingGap) <= 1 && Math.abs(measured.trailingGap) <= 1, "时间点两侧紧贴正文");
  assert.ok(measured.wrapped, "时间点确实换到了下一行");
  assert.ok(measured.together, "句号跟时间点在同一行");
  await page.click("#card-answer .stamp");
  await page.waitFor("跳到回答里的时间点", `window.__seeked === 90`);
});

test("卡片：配好过、密钥随浏览器重启清空时，说明直说要到设置页重新填写密钥、提一句记住密钥，「打开设置」是主按钮，不摆「生成概览」", async ({ open }) => {
  const page = await open(`${SAMPLE}#setup-key`);
  const shown = await page.evaluate(`(() => ({
    setup: document.getElementById("card-setup")?.textContent ?? "",
    settings: document.querySelector("#card-body > .card-flow > :first-child > #card-setup + #card-settings")?.getAttribute("data-variant") ?? null,
    generate: Boolean(document.getElementById("card-generate")),
  }))()`);
  assert.equal(shown.setup, "API 密钥已清空，请重新填写。下次可选择「使用通行密钥加密保存」。");
  assert.equal(shown.settings, "primary");
  assert.equal(shown.generate, false);
  const officialOnly = await open(`${SAMPLE}?setup=key#official-no-captions`);
  assert.equal(await officialOnly.evaluate(`Boolean(document.querySelector("#card-setup + #card-settings") && !document.querySelector("#card-generate, #card-official-verdict"))`), true);
});

test("卡片（YouTube）：有概览时结论在最前、只露前几章，没有官方总结那一行；没有代开文字稿的构建里本机还没有字幕时不摆「生成概览」，说先在侧边栏读、给「重试」；字幕读过就和 B 站一样摆「生成概览」", async ({ open }) => {
  const read = (page) =>
    page.evaluate(`(() => ({
      text: document.getElementById("card").innerText,
      status: document.getElementById("card-status")?.textContent ?? null,
      chapters: document.querySelectorAll("#card-overview .chapter").length,
      verdict: Boolean(document.querySelector("#card-overview .verdict")),
      official: Boolean(document.getElementById("card-official")),
      buttons: [...document.querySelectorAll("#card-generate, #card-status + #card-retry, #card-panel")].map((button) => button.id),
    }))()`);

  const known = await open(`${SAMPLE}#youtube`);
  await known.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  const withOverview = await read(known);
  assert.equal(withOverview.verdict, true, "结论摆出来");
  assert.equal(withOverview.chapters, 16, "章节整份都在，正文里滚动");
  assert.equal(withOverview.official, false, "YouTube 没有官方总结，也不占一行去说");
  assert.ok(!withOverview.text.includes("官方总结"));
  assert.equal(withOverview.status, null, "有概览时不再提读字幕");
  assert.deepEqual(withOverview.buttons, [], "已经有概览：不摆「生成概览」，也用不着「重试」");

  const unread = await open(`${SAMPLE}#youtube-unread`);
  const empty = await read(unread);
  assert.equal(empty.status, NOT_READ_TEXT);
  assert.equal(empty.official, false);
  assert.deepEqual(empty.buttons, ["card-retry"], "本机没有字幕（没有代开文字稿的构建）：卡片不去读，不摆「生成概览」");

  const ready = await open(`${SAMPLE}#youtube-ready`);
  assert.deepEqual((await read(ready)).buttons, ["card-generate"]);
});

test("卡片：三套主题的深浅两色下，生成按钮、官方总结文字链和更多操作的文字都读得清", async ({ open }) => {
  const page = await open(`${SAMPLE}#official`);
  const overview = await open(SAMPLE);
  await overview.setReducedMotion(true);
  await overview.click("#card-more-actions");
  for (const accentTheme of Object.keys(ACCENT_THEMES)) {
    for (const themeMode of ["light", "dark"]) {
      for (const [sample, selectors] of [
        [page, ["#card-generate", "#card-official-verdict"]],
        [overview, ["#card-panel", "#card-more-actions", "#card-regenerate", "#card-regenerate small", "#card-toggle-official", "#card-tools > button:last-child"]],
      ]) {
        await sample.setAppearance({ accentTheme, themeMode, uiFontScale: 100 });
        for (const [selector, contrast] of await sample.contrastAll(selectors)) {
          assert.ok(contrast >= 4.5, `${accentTheme} ${themeMode} ${selector} 对比度 ${contrast}`);
        }
      }
    }
  }
});

test("卡片：官方总结晚到时，「生成概览」从第一次露出来到官方总结摆好，位置不变", async ({ open }) => {
  const page = await open(`${SAMPLE}#official-late`);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  // 每一帧记一次按钮的位置：只要露过，就看它后来有没有被顶走。
  await page.evaluate(`(() => {
    window.__buttonTops = [];
    const tick = () => {
      const button = document.getElementById("card-generate");
      if (button) window.__buttonTops.push({ top: Math.round(button.getBoundingClientRect().top), official: Boolean(document.querySelector("#card-official .card-reading")) });
      requestAnimationFrame(tick);
    };
    tick();
    return true;
  })()`);
  await page.waitFor("官方总结摆出来，按钮也在", `Boolean(document.querySelector("#card-official .card-reading") && window.__buttonTops.some((entry) => entry.official))`);
  const tops = await page.evaluate(`window.__buttonTops`);
  assert.deepEqual([...new Set(tops.map((entry) => entry.top))].length, 1, `按钮被顶走过：${JSON.stringify(tops.map((entry) => entry.top).filter((top, at, all) => all.indexOf(top) === at))}`);
});

test("卡片：官方总结一直读不到时，先说正在读，等够了照样摆出「生成概览」", async ({ open }) => {
  const page = await open(`${SAMPLE}#official-never`);
  await page.waitFor("说正在读官方总结", `document.getElementById("card")?.innerText.includes("正在读取 B 站的官方总结")`);
  assert.equal(await page.evaluate(`Boolean(document.getElementById("card-generate"))`), false, "官方总结还在读，生成按钮先不摆");
  await page.waitFor("等够了摆出「生成概览」", `Boolean(document.getElementById("card-generate"))`);
  assert.ok(await page.evaluate(`document.getElementById("card").innerText.includes("正在读取 B 站的官方总结")`));
});

/** 在一个扩展页面里改设置里的语言选项：读出整份设置，只换这一项再写回。 */
const setLanguage = (page, language) =>
  page.evaluate(
    `chrome.storage.local.get(${JSON.stringify(SETTINGS_STORAGE_KEY)}).then((items) => chrome.storage.local.set({ ${JSON.stringify(SETTINGS_STORAGE_KEY)}: { ...(items[${JSON.stringify(SETTINGS_STORAGE_KEY)}] ?? {}), language: ${JSON.stringify(language)} } })).then(() => true)`,
  );

test("卡片：语言选 English 以后，打开的卡片第一帧就是英文、<html lang> 是 en，判断档写英文名；切回中文马上恢复", async ({ open }) => {
  // 设置页开着：它落外观时把语言记进首帧缓存，卡片打开时读得到。
  const options = await open(PAGE_PATHS.options);
  await setLanguage(options, "en");
  await options.waitFor("设置页换成英文", `document.documentElement.lang === "en"`);
  try {
    const read = (page) =>
      page.evaluate(`(() => ({
        lang: document.documentElement.lang,
        title: document.title,
        name: document.querySelector(".card-name")?.textContent ?? "",
        more: document.querySelector("#card-overview .card-chapter-count")?.textContent ?? null,
        actions: document.getElementById("card-more-actions")?.getAttribute("aria-label"),
        sections: [...document.querySelectorAll(".reader-nav button")].map((button) => button.innerText),
        toggle: document.getElementById("card-toggle")?.title ?? "",
      }))()`);
    const page = await open(SAMPLE);
    await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
    assert.deepEqual(await read(page), {
      lang: "en",
      title: "Jianmu summary card",
      name: "Jianmu",
      more: "16 chapters",
      actions: "More actions",
      sections: ["Overview", "Subtitles", "Q&A", "Notes"],
      toggle: "Collapse summary card",
    });
    const glance = await open(`${SAMPLE}#collapsed-glance`);
    assert.equal(await glance.evaluate(`document.querySelector(".card-score").textContent`), "★3");
    assert.equal(await glance.evaluate(`document.querySelector(".card-score").getAttribute("aria-label")`), "Rewatch value: 3 out of 5 stars, Revisit key moments");
    assert.equal(await glance.evaluate('document.getElementById("card-panel") === null'), true);

    const comments = await open(`${SAMPLE}#comments`);
    assert.ok((await comments.evaluate(`document.querySelector(".card-comment-line").textContent`)).startsWith("17 comments read Divided"));

    const flagged = await open(`${SAMPLE}#comments-errors`);
    await flagged.setWidth(NARROWEST, CARD_HEIGHT.max);
    await flagged.setAppearance({ accentTheme: "band", themeMode: "light", uiFontScale: Math.max(...UI_FONT_SCALES) });
    assert.equal(await flagged.evaluate('document.querySelector(".comment-tag").getClientRects().length'), 1, "评论标签完整留在一行");
    assert.equal(await flagged.evaluate('document.querySelector(".comment-tag").textContent'), "Errors flagged");
    assert.equal(await flagged.overflowsX(), false);

    // 报错和没设置好时的说法也是英文：读不到时的原因、影响、下一步，密钥清空时的说明。
    const failed = await open(`${SAMPLE}#load-failed`);
    const limited = describe("RATE_LIMITED", undefined, "en");
    await failed.waitFor("读不到时用英文说原因", `document.getElementById("card-status")?.textContent === ${JSON.stringify(limited)}`);
    const setup = await open(`${SAMPLE}#setup-key`);
    assert.equal(
      await setup.evaluate(`document.getElementById("card-setup")?.textContent ?? ""`),
      cardSetupHint({ state: "checked", view: { ready: false, errors: [], missing: "key" } }, "en"),
    );

    await setLanguage(options, "zh");
    await page.waitFor("卡片换回中文", `document.documentElement.lang === "zh-CN"`);
    assert.deepEqual(await read(page), {
      lang: "zh-CN",
      title: "简幕总结卡片",
      name: "简幕",
      more: "共 16 章",
      actions: "更多操作",
      sections: ["概览", "字幕", "问答", "笔记"],
      toggle: "收起总结卡片",
    });
    await glance.waitFor("收起的一行换回中文", `document.querySelector(".card-score").getAttribute("aria-label") === "回看价值 3 星，满分 5 星，按章回看"`);
  } finally {
    await setLanguage(options, "zh");
  }
});

test("卡片：浏览器放大默认字号时，英文页签能在窄栏里排成两行，不重叠", async ({ open }) => {
  const options = await open(PAGE_PATHS.options);
  const page = await open(SAMPLE);
  await page.setReducedMotion(true);
  try {
    await setLanguage(options, "en");
    await page.waitFor("英文页签", 'document.documentElement.lang === "en"');
    await page.setWidth(280, CARD_HEIGHT.max);
    // 相当于浏览器的默认字号为 19.2px，且扩展选用 125%。
    await page.evaluate('document.documentElement.style.setProperty("font-size", "24px")');
    const measure = () => page.evaluate(`[...document.querySelectorAll('.reader-nav [role="tab"]')].map(b => {
      const area = b.getBoundingClientRect();
      const label = document.createRange();
      label.selectNodeContents(b);
      const text = label.getBoundingClientRect();
      return { top: area.top, fits: text.left >= area.left && text.right <= area.right && b.clientHeight >= 24 };
    })`);
    const compact = await measure();
    assert.equal(compact.length, 4);
    assert.ok(compact.every(button => button.fits));
    assert.equal(new Set(compact.map(button => button.top)).size, 2);
    await page.setWidth(400, CARD_HEIGHT.max);
    const wide = await measure();
    assert.ok(wide.every(button => button.fits));
    assert.equal(new Set(wide.map(button => button.top)).size, 1);
  } finally {
    await setLanguage(options, "zh");
  }
});

test("卡片：中英繁窄栏页签都能点，方向键只移动焦点，更多里可以打开侧边栏", async ({ open }) => {
  const options = await open(PAGE_PATHS.options);
  const page = await open(SAMPLE);
  await page.setReducedMotion(true);
  try {
    for (const lang of ["zh", "en", "zh-Hant"]) {
      await setLanguage(options, lang);
      await page.waitFor("切换界面", `document.documentElement.lang === "${lang === "zh" ? "zh-CN" : lang}"`);
      for (const accentTheme of Object.keys(ACCENT_THEMES)) {
        for (const width of [NARROWEST, 360, 460]) {
          await page.setWidth(width, CARD_HEIGHT.max);
          await page.setAppearance({ accentTheme, themeMode: "light", uiFontScale: 125 });
          const layout = await page.evaluate(`[...document.querySelectorAll('.reader-nav [role="tab"]')].map(b => {
            const rect = b.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(b);
            return [range.getClientRects().length, b.clientWidth >= b.scrollWidth, rect.left >= 0 && rect.right <= innerWidth,
              document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === b, rect.height >= 24];
          })`);
          assert.deepEqual(layout, Array(4).fill([1, true, true, true, true]), [lang, accentTheme, width].join(" "));
        }
      }
    }
    await page.click("#tab-overview");
    await page.press("ArrowRight");
    assert.equal((await page.focused())?.id, "tab-transcript");
    assert.equal(await page.evaluate('document.querySelector(".reader-nav [aria-selected=true]").id'), "tab-overview");
    await page.press("End");
    assert.equal((await page.focused())?.id, "tab-notes");
    await page.press("Home");
    await page.press("ArrowLeft");
    assert.equal((await page.focused())?.id, "tab-notes");
    await page.press("ArrowLeft");
    await page.pressEnter();
    await page.waitFor("进入问答", 'document.querySelector(".reader-nav [aria-selected=true]").id === "tab-questions"');
    assert.equal(await page.evaluate('document.querySelector("#card-panel") === null'), true);
    await page.click("#card-more-actions");
    await page.waitFor("菜单中的侧边栏入口", 'document.querySelector("#card-tools #card-panel")?.textContent.includes("側邊欄")');
    assert.equal(await page.overflowsX(), false);
  } finally {
    await setLanguage(options, "zh");
  }
});

test("卡片：英文窄栏保留完整章序和可辨认的标题，展开后才在摘要下显示完整回看建议", async ({ open }) => {
  const options = await open(PAGE_PATHS.options);
  await setLanguage(options, "en");
  await options.waitFor("设置页换成英文", `document.documentElement.lang === "en"`);
  try {
    for (const rating of [2, 3, 4]) {
      const page = await open(`${SAMPLE}?verdict=${rating}&course=long#collapsed-glance`);
      await page.setReducedMotion(true);
      for (const accentTheme of Object.keys(ACCENT_THEMES)) {
        for (const [width, uiFontScale] of [[NARROWEST, 125], [320, 100], [340, 112], [360, 100]]) {
          await page.setWidth(width, CARD_HEIGHT.max);
          await page.setAppearance({ accentTheme, themeMode: "light", uiFontScale });
          const layout = await page.evaluate(`(() => {
            const pos = document.querySelector(".card-position");
            const name = document.querySelector(".card-glance-text");
            const row = document.querySelector(".card-head-row").getBoundingClientRect();
            const controls = [".card-logo", ".card-position", ".card-glance-text", ".card-score", ".card-collapse", ".card-frame-toggle"].map(s => document.querySelector(s));
            const boxes = controls.map(e => e.getBoundingClientRect());
            return {
              position: pos.textContent.trim(), clipped: pos.scrollWidth > pos.clientWidth + 1,
              chapterRoom: name.clientWidth / parseFloat(getComputedStyle(name).fontSize),
              compact: document.querySelector(".card-score").textContent, cut: name.scrollWidth > name.clientWidth,
              height: row.height, expected: 2.875 * parseFloat(getComputedStyle(document.documentElement).fontSize),
              separate: boxes.every((b,i) => b.top >= row.top - 1 && b.bottom <= row.bottom + 1 && b.left >= row.left && b.right <= row.right && (!i || boxes[i - 1].right <= b.left + 0.5)),
              clickable: controls.every((node,i) => {const r = boxes[i]; return document.elementFromPoint(r.left+r.width/2, r.top+r.height/2)?.closest("button") === node.closest("button")})
            };
          })()`);
          const label = [rating, accentTheme, width, uiFontScale, JSON.stringify(layout)].join(" ");
          assert.equal(layout.position, "11/120", label);
          assert.equal(layout.compact, "★" + rating, label);
          assert.ok(!layout.clipped && layout.separate && layout.clickable && layout.cut, label);
          assert.ok(layout.chapterRoom >= 3 && Math.abs(layout.height - layout.expected) < 0.6, label);
        }
        await page.setWidth(NARROWEST, CARD_HEIGHT.max);
        await page.setAppearance({ accentTheme, themeMode: "light", uiFontScale: 125 });
        await page.click("#card-toggle");
        await page.waitFor("出现完整的回看建议", '!!document.querySelector(".verdict-label .verdict-name")');
        const expanded = await page.evaluate(`(() => {
          const q = s => document.querySelector(s);
          const word = q(".verdict-label .verdict-name"), stars = q(".verdict-label .verdict-stars").getBoundingClientRect();
          const rect = word.getBoundingClientRect(), size = parseFloat(getComputedStyle(word).fontSize);
          const buttons = [q(".card-collapse"), q(".card-frame-toggle"), q("#tab-overview"), q("#card-more-actions")];
          return {
            label: word.textContent, whole: word.scrollWidth <= word.clientWidth + 1 && getComputedStyle(word).textOverflow !== "ellipsis",
            scaled: Math.abs(stars.height-size)<0.1 && Math.abs(stars.width-5*size)<0.1,
            apart: stars.right <= rect.left+0.5 || stars.bottom <= rect.top+0.5,
            hit: buttons.every(node=>{const b=node.getBoundingClientRect(); return b.left>=0 && b.right<=innerWidth && document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)?.closest("button")===node.closest("button")}),
            below: stars.top >= q(".verdict-value").getBoundingClientRect().bottom,
          };
        })()`);
        assert.deepEqual(expanded, { label: verdictName(rating, "en"), whole: true, scaled: true, apart: true, hit: true, below: true }, accentTheme);
        await page.click("#card-toggle");
        await page.waitFor("回到收起的一行", '!!document.querySelector(".card-position")');
      }
    }
  } finally {
    await setLanguage(options, "zh");
  }
});

test("卡片：语言选繁体以后，打开的卡片第一帧就是繁体、<html lang> 是 zh-Hant，判断档写繁体名，报错和没设置好时的说明是繁体；切回简体马上恢复", async ({ open }) => {
  const options = await open(PAGE_PATHS.options);
  await setLanguage(options, "zh-Hant");
  await options.waitFor("设置页换成繁体", `document.documentElement.lang === "zh-Hant"`);
  const simplifiedIn = (text) => charsIn(String(text ?? ""), SIMPLIFIED_ONLY);
  try {
    const read = (page) =>
      page.evaluate(`(() => ({
        lang: document.documentElement.lang,
        title: document.title,
        name: document.querySelector(".card-name")?.textContent ?? "",
        more: document.querySelector("#card-overview .card-chapter-count")?.textContent ?? null,
        actions: document.getElementById("card-more-actions")?.getAttribute("aria-label"),
        sections: [...document.querySelectorAll(".reader-nav button")].map((button) => button.innerText),
        toggle: document.getElementById("card-toggle")?.title ?? "",
      }))()`);
    const page = await open(SAMPLE);
    await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
    // 第一帧：一打开就读，不等纠正。
    assert.deepEqual(await read(page), {
      lang: "zh-Hant",
      title: "簡幕總結卡片",
      name: "簡幕",
      more: "共 16 章",
      actions: "更多操作",
      sections: ["概覽", "字幕", "問答", "筆記"],
      toggle: "收合總結卡片",
    });
    assert.match(await page.evaluate(`getComputedStyle(document.documentElement).getPropertyValue("--font-sans")`), /PingFang TC/);
    const glance = await open(`${SAMPLE}#collapsed-glance`);
    assert.equal(await glance.evaluate(`document.querySelector(".card-score").textContent`), "★3");
    assert.equal(await glance.evaluate(`document.querySelector(".card-score").getAttribute("aria-label")`), `回看價值 3 星，滿分 5 星，${verdictName(3, "zh-Hant")}`);
    assert.deepEqual(simplifiedIn(await glance.evaluate(`document.getElementById("card-toggle").title`)), []);

    const comments = await open(`${SAMPLE}#comments`);
    assert.ok((await comments.evaluate(`document.querySelector(".card-comment-line").textContent`)).startsWith("已讀 17 則留言 有爭議"));

    const failed = await open(`${SAMPLE}#load-failed`);
    const limited = describe("RATE_LIMITED", undefined, "zh-Hant");
    assert.deepEqual(simplifiedIn(limited), []);
    await failed.waitFor("读不到时用繁体说原因", `document.getElementById("card-status")?.textContent === ${JSON.stringify(limited)}`);
    const setup = await open(`${SAMPLE}#setup-key`);
    const hint = cardSetupHint({ state: "checked", view: { ready: false, errors: [], missing: "key" } }, "zh-Hant");
    assert.deepEqual(simplifiedIn(hint), []);
    assert.equal(await setup.evaluate(`document.getElementById("card-setup")?.textContent ?? ""`), hint);

    await setLanguage(options, "zh");
    await page.waitFor("卡片换回简体", `document.documentElement.lang === "zh-CN"`);
    assert.equal(await page.evaluate(`document.querySelector(".card-name")?.textContent`), "简幕");
    await glance.waitFor("收起的一行换回简体", `document.querySelector(".card-score").getAttribute("aria-label") === "回看价值 3 星，满分 5 星，按章回看"`);
  } finally {
    await setLanguage(options, "zh");
  }
});

test("卡片：四小时课程的最后一章可以跟随，正文被截断时说明可能不完整", async ({ open }) => {
  const page = await open(`${SAMPLE}?course=long#follow`);
  await page.setWidth(NARROWEST, CARD_HEIGHT.max);
  await page.setReducedMotion(true);
  await waitForChapterLayout(page);
  await page.waitFor("超长目录说明取材范围", 'document.querySelector(".coverage-note")?.innerText.includes("100 章")');
  await page.evaluate("(window.playChapter(119),true)");
  await page.waitFor("片尾标题和章序在卡片里", `(() => {
    const last = document.querySelector('.chapter[aria-current="true"]');
    const jump = document.querySelector(".card-to-current");
    if (last?.dataset.index !== "119" || jump?.innerText.trim() !== "120/120") return false;
    const row = last.getBoundingClientRect();
    const list = document.getElementById("card-chapters").getBoundingClientRect();
    const body = document.querySelector(".card-body").getBoundingClientRect();
    return row.top >= Math.max(body.top, list.top) - 1 && row.bottom <= list.bottom + 1
      && jump.getBoundingClientRect().bottom <= body.bottom + 1;
  })()`);
  assert.equal(await page.overflowsX(), false);
  assert.equal(await page.evaluate('document.querySelector(".chapter[aria-current] .chapter-time").innerText'), "3:58:00");
  await page.click(".chapter[aria-current] .chapter-time");
  assert.equal(await page.evaluate("window.__seeked"), 14280);
  const cut = await open(`${SAMPLE}?course=cut#follow`);
  await cut.waitFor("只有被截断的提示", 'document.querySelector(".coverage-note")?.textContent.includes("可能不完整")');
  assert.equal(await cut.evaluate('[...document.querySelectorAll(".chapter-span")].some((line) => Number(line.style.getPropertyValue("--share")) > 0)'), false);
  assert.equal(await page.evaluate('[...document.querySelectorAll(".chapter-span")].some((line) => Number(line.style.getPropertyValue("--share")) > 0)'), true);
  assert.doesNotMatch(await cut.evaluate('document.querySelector(".coverage-note").innerText'), /100 章/);
});

test("卡片：手动翻动长目录后能点章序回到当前章，点击不改变播放器，未知位置不留入口", async ({ open }) => {
  const page = await open(`${SAMPLE}?personal=yes#follow`);
  await page.setWidth(NARROWEST, CARD_HEIGHT.max);
  await page.setReducedMotion(true);
  await page.setAppearance({ accentTheme: "marker", themeMode: "dark", uiFontScale: Math.max(...UI_FONT_SCALES) });
  await waitForChapterLayout(page);
  const jump = 'document.querySelector(".card-to-current")';
  await page.evaluate("(window.playChapter(10),true)");
  await page.waitFor("第 11 章", 'document.querySelector(".chapter[aria-current]")?.dataset.index === "10"');
  const visible = `(() => {
    const body = document.querySelector(".card-body").getBoundingClientRect();
    const row = document.querySelector(".chapter[aria-current]").getBoundingClientRect();
    const list = document.getElementById("card-chapters").getBoundingClientRect();
    const button = ${jump}.getBoundingClientRect();
    return button.height >= 24 && button.bottom <= body.bottom + 1 && button.top >= body.top
      && row.top >= Math.max(body.top, list.top) - 1 && row.bottom <= Math.min(button.top, list.bottom) + 1;
  })()`;
  await page.waitFor("当前章和返回入口同时可见", visible);
  const named = `${jump}?.querySelector('.card-current-title')?.innerText`;
  await page.waitFor("高亮可见时只显示进度", `${jump}?.innerText.trim() === "11/16" && !(${named})`);
  const height = await page.evaluate('document.getElementById("card").clientHeight');
  await page.evaluate('document.getElementById("card-body").scrollTop = 0, true');
  await page.waitFor("手动查看别的章节", `!(${visible})`);
  await page.waitFor("离开高亮行还能在底部读到当前章名", `${named}?.startsWith("样例章节 11：")`);
  await page.setWidth(360, CARD_HEIGHT.max);
  await page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
  assert.equal(await page.evaluate('document.getElementById("card-body").scrollTop'), 0, "手动翻回结论后，调宽窗口也不拉回高亮行");
  await page.setWidth(NARROWEST, CARD_HEIGHT.max);
  assert.equal(await page.evaluate('document.getElementById("card").clientHeight'), height);
  assert.equal(await page.overflowsX(), false);
  const point = await page.evaluate(`(() => { const bounds = ${jump}.getBoundingClientRect(); return [bounds.right - 22, bounds.top + bounds.height / 2]; })()`);
  await page.clickAt(point[0], point[1]);
  await page.waitFor("点章序后回到当前章", visible);
  await page.waitFor("回到高亮行后恢复进度条", `${jump}.querySelector(".card-chapter-track") && !(${named})`);
  await page.evaluate(`${jump}.focus(), document.getElementById("card-body").scrollTop = 0, true`);
  await page.waitFor("再次查看别的章节", `!(${visible})`);
  await page.waitFor("键盘操作时也能读到当前章名", `${named}?.startsWith("样例章节 11：")`);
  await page.pressEnter();
  await page.waitFor("回车也能找回当前章", visible);
  assert.equal(await page.evaluate(`document.activeElement === ${jump}`), true);
  assert.equal(await page.evaluate("window.__seeked ?? null"), null, "没有调用时间跳转");
  assert.equal(await page.evaluate("window.scrollY"), 0);
  await page.evaluate("(window.playChapter(15), true)");
  await page.waitFor("继续播放到最后一章", `${jump}?.textContent.trim() === "16/16" && (${visible})`);
  await page.setAppearance({ accentTheme: "band", themeMode: "light", uiFontScale: 100 });
  await page.waitFor("两侧留白不裁掉当前章的标记", `(() => {
    const row = document.querySelector(".chapter[aria-current]").getBoundingClientRect();
    const list = document.getElementById("card-chapters").getBoundingClientRect();
    return row.left >= list.left + 3 && row.right <= list.right && ${jump}.querySelector(".card-chapter-track");
  })()`);
  await page.setAppearance({ accentTheme: "marker", themeMode: "dark", uiFontScale: Math.max(...UI_FONT_SCALES) });
  await page.evaluate("(window.playChapter(null), true)");
  await page.waitFor("位置未知时恢复总章数", `!${jump} && document.querySelector(".card-chapter-count")?.textContent === "共 16 章"`);
  await page.waitFor("恢复原字号后卡片高度不变", `document.getElementById("card").clientHeight === ${height}`);
  await page.evaluate('document.querySelectorAll("#card-chapters .chapter-time")[2].click(), true');
  assert.equal(await page.evaluate("window.__seeked"), 180, "时间按钮仍能跳转");
});

test("卡片：换章自动跟随，跨到后半段、回拖、拖到末尾都能读到当前章，重点标记不变，不移动外面的页面", async ({ open }) => {
  const page = await open(`${SAMPLE}#follow`);
  await page.setWidth(FRAME_WIDTH, CARD_HEIGHT.max);
  await waitForChapterLayout(page);
  const show = async (index) => {
    await page.evaluate(`(window.playChapter(${index}), true)`);
    await page.waitFor(`第 ${index + 1} 章完整进入列表和卡片正文`, `(() => {
      const current = document.querySelectorAll('.chapter[aria-current="true"]');
      if (current.length !== 1 || current[0].dataset.index !== "${index}") return false;
      const row = current[0].getBoundingClientRect();
      const list = document.getElementById("card-chapters");
      const bounds = list.getBoundingClientRect();
      const body = document.querySelector(".card-body").getBoundingClientRect();
      const footer = document.querySelector(".card-to-current")?.getBoundingClientRect().top ?? body.bottom;
      return row.top >= Math.max(bounds.top, body.top) - 1 && row.bottom <= Math.min(bounds.bottom, body.bottom, footer) + 1;
    })()`);
    const [top, keys, bg, focus, y] = await page.evaluate(`(() => {
      const row = document.querySelector('.chapter[aria-current="true"]');
      return [document.getElementById("card-body").scrollTop,
        [...document.querySelectorAll(".chapter[data-key]")].map(el => el.dataset.index),
        getComputedStyle(row).backgroundColor, document.activeElement === document.body, window.scrollY];
    })()`);
    assert.deepEqual(keys, ["1", "10"]);
    assert.notEqual(bg, "rgba(0, 0, 0, 0)");
    assert.equal(focus, true);
    assert.equal(y, 0);
    return top;
  };
  assert.equal(await show(0), 0);
  assert.ok(await show(10) > 0);
  assert.ok(await show(15) > 0);
  assert.equal(await show(0), 0);
  await page.setAppearance({ accentTheme: "marker", themeMode: "dark", uiFontScale: Math.max(...UI_FONT_SCALES) });
  await page.setWidth(NARROWEST, CARD_HEIGHT.max);
  assert.ok(await show(11) > 0);
  await page.evaluate("(window.playChapter(null), true)");
  await page.waitFor("位置不明不留旧高亮", '!document.querySelector(".chapter[aria-current]")');
});

test("卡片：滚到底后继续滑动不会带走外层页面，移出卡片或收起后能照常翻页", async ({ open }) => {
  const page = await open("pages/gallery.html", { width: 800 });
  await page.setReducedMotion(true);
  await page.evaluate(`(() => {
    const frame = document.createElement("iframe");
    frame.src = "card-sample.html#follow";
    frame.style = "width:340px;height:720px;border:0;display:block;margin-left:20px";
    document.body.replaceChildren(frame);
    document.body.style = "height:3000px;display:block;margin:0;padding:0";
    document.documentElement.style = "height:auto;overflow-y:auto";
    return true;
  })()`);
  const card = 'document.querySelector("iframe").contentDocument';
  const body = `${card}?.getElementById("card-body")`;
  await page.waitFor("长目录卡片", `${body}?.hasAttribute("data-scrollable")`);
  const start = await page.evaluate('document.querySelector("iframe").getBoundingClientRect().left + 64');
  await page.wheel(start, 260, 2000);
  await page.waitFor("真实滚轮到达末尾", `${body}.hasAttribute("data-end")`);
  await page.wheel(start, 260, 380);
  await page.wheel(start, 260, 380);
  await page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
  assert.equal(await page.evaluate("scrollY"), 0);
  await page.wheel(650, 260, 260);
  await page.waitFor("移到页面上继续滚动", "scrollY > 0");
  await page.evaluate(`(scrollTo(0, 0), ${card}.getElementById("card-toggle").click(), true)`);
  await page.waitFor("收起后放开页面", `!${body} && scrollY === 0`);
  await page.wheel(start, 22, 240);
  await page.waitFor("收起以后鼠标放在标题上也能翻页", "scrollY > 0");
});

test("卡片：无需滚动时不显示末尾提示，文字变长再缩短时也能解除拦截", async ({ open }) => {
  const page = await open(`${SAMPLE}#official`);
  const fits = '!document.querySelector(".card-end") && !document.querySelector("#card-body[data-scrollable]")';
  await page.setWidth(450, CARD_HEIGHT.max);
  await page.waitFor("短提纲一屏放下", fits);
  await page.evaluate('document.querySelector(".card-flow").style.minHeight = "900px"');
  await page.waitFor("内容变高时收住滚动", 'document.querySelector("#card-body[data-scrollable] .card-end") !== null');
  await page.evaluate('document.querySelector(".card-flow").style.removeProperty("min-height")');
  await page.waitFor("内容变短后提示消失", fits);
});

test("卡片：展开还没结束就滚到最后，过渡结束后能直接看到回顶按钮", async ({ open }) => {
  const page = await open(`${SAMPLE}#follow`, { width: 348 });
  await page.setWidth(348, CARD_HEIGHT.max);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 125 });
  await page.setReducedMotion(false);
  await page.waitFor("长目录", 'document.querySelector("#card-body[data-scrollable]")');
  await page.click("#card-toggle");
  await page.waitFor("收起", '!document.getElementById("card-body")');

  // 精确停在展开末段，不依赖机器帧率或系统字体。此时正文高度已接近最终值。
  await page.evaluate('document.getElementById("card-sheet").style.transitionDuration = "5s"');
  await page.click("#card-toggle");
  const opening = 'document.getElementById("card-sheet").getAnimations().find(a => a.transitionProperty === "grid-template-rows")';
  await page.waitFor("正在展开", `Boolean(${opening})`);
  await page.evaluate(`(() => {
    const animation = ${opening};
    animation.pause();
    animation.currentTime = animation.effect.getTiming().duration - 1;
    return true;
  })()`);
  await page.waitFor("正文已可滚动", 'document.querySelector("#card-body[data-scrollable]")?.clientHeight > 300');
  const visibility = 'getComputedStyle(document.querySelector("#card-body .card-end")).visibility';
  assert.equal(await page.evaluate(visibility), "hidden", "展开时短内容也可能暂时溢出，先保留空间但不占键盘焦点");
  const height = await page.evaluate('document.getElementById("card-body").scrollHeight');
  await page.wheel(110, 340, 8000);
  await page.waitFor("第一次就已滚到最后", 'document.querySelector("#card-body[data-end]")');
  assert.equal(await page.evaluate('document.getElementById("card-sheet").hasAttribute("data-settled")'), false);
  assert.equal(await page.evaluate(visibility), "visible", "真的滚到底就显示，不用等动画走完");
  await page.evaluate(`(${opening}.finish(), true)`);
  await page.waitFor("展开完毕", 'document.querySelector("#card-sheet[data-settled]")');
  const end = await page.evaluate(`(() => {
    const body = document.getElementById("card-body");
    const region = body.getBoundingClientRect();
    const button = body.querySelector(".card-end button");
    const rect = button.getBoundingClientRect();
    return {
      gap: body.scrollHeight - body.clientHeight - body.scrollTop,
      visible: rect.height > 0 && rect.top >= region.top && rect.bottom <= region.bottom,
      hit: button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
    };
  })()`);
  assert.ok(end.gap <= 1 && end.visible && end.hit, JSON.stringify(end));
  assert.equal(await page.evaluate('document.getElementById("card-body").scrollHeight'), height, "提示不改变滚动距离");
  await page.click(".card-end button");
  await page.waitFor("回到顶部", 'document.getElementById("card-body").scrollTop === 0');
});


test("卡片：短内容反复展开时，过渡中的高度不能让末尾提示反过来撑开卡片", async ({ open }) => {
  const page = await open(`${SAMPLE}#official`, { width: 360 });
  await page.setReducedMotion(false);
  // 系统字体不同，摘要可能恰好放得下三行。确认是否显示「展开全部」与实际裁切一致。
  await page.evaluate("document.fonts.ready.then(() => true)");
  await page.waitFor("提纲按实际宽度测好", `(() => {
    const summary = document.querySelector("#card-official .card-reading");
    const more = document.querySelector("#card-official .card-more");
    return summary?.clientHeight > 0 && (summary.scrollHeight > summary.clientHeight + 1) === Boolean(more);
  })()`);
  const height = await page.evaluate('document.getElementById("card").offsetHeight');
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.click("#card-toggle");
    await page.waitFor("收起", 'document.getElementById("card-body") === null');
    await page.click("#card-toggle");
    await page.waitFor("短卡片高度恢复", `document.querySelector(".card-sheet[data-settled]") && document.getElementById("card").offsetHeight === ${height} && !document.querySelector(".card-end")`);
  }
});

test("卡片：在更多里选阅读时间，各档仍按本片时间跳转，恢复完整目录时保留展开的章节", async ({ open }) => {
  const page = await open(`${SAMPLE}?reading=timed#follow`);
  await page.setWidth(300, CARD_HEIGHT.max);
  await page.setReducedMotion(true);
  await page.setAppearance({ accentTheme: "marker", themeMode: "light", uiFontScale: 125 });
  const heading = '.chapter[data-index="1"] .chapter-toggle';
  await page.waitFor("可选读的概览", '!!document.querySelector(".chapter-range")');
  await page.click(heading);
  await page.waitFor("概览摘录", 'document.querySelector(".card-excerpt")?.innerText.includes("这一句来自已保存的概览")');
  assert.equal(await page.evaluate('document.querySelector(".card-excerpt .reading-source-label").innerText'), "概览摘录");
  await page.click("#tab-questions");
  for (const [i, target] of [30, 180, 600].entries()) {
    await page.click("#card-more-actions");
    await page.waitFor("四个阅读档位", 'document.querySelectorAll(".reading-options button").length === 4');
    const fits = await page.evaluate(`[...document.querySelectorAll(".reading-options button")].every((button) => {
      const area = button.getBoundingClientRect();
      return area.left >= 0 && area.right <= innerWidth && area.height >= 24 && button.scrollWidth <= button.clientWidth;
    })`);
    assert.ok(fits);
    await page.click(`.reading-options button:nth-child(${i + 1})`);
    await page.waitFor("限时目录", `document.querySelector(".chapter-list")?.dataset.reading === "${target}" && !document.querySelector(".card-to-current")`);
    assert.equal(await page.evaluate('document.querySelector("#tab-overview").getAttribute("aria-selected")'), "true");
    assert.equal(await page.evaluate('document.getElementById("card-more-actions").getAttribute("aria-expanded")'), "false");
    assert.ok(await page.evaluate('document.querySelector(".reading-estimate")?.innerText.includes("约")'));
    if (target === 30) {
      assert.ok(await page.evaluate('document.querySelectorAll(".chapter-list .chapter").length <= 2'));
      const readingLayout = () => page.evaluate('[...document.querySelectorAll(".chapter-list .chapter")].map((n) => n.offsetHeight)');
      const before = await readingLayout();
      const first = await page.evaluate('document.querySelector(".chapter-list .chapter")?.dataset.index');
      if (first !== undefined) {
        await page.evaluate(`window.playChapter(${Number(first)})`);
        await page.waitFor("限时版保留当前章高亮", '!!document.querySelector(".chapter-list .chapter[aria-current]")');
        assert.deepEqual(await readingLayout(), before, "限时版里换章不改变行高");
      }
    }
    if (target === 600) {
      const index = await page.evaluate('Number(document.querySelector(".chapter-list .chapter").dataset.index)');
      await page.click(".chapter-list .chapter .chapter-time");
      assert.equal(await page.evaluate("window.__seeked"), index * 90);
    }
  }
  await page.click(".card-full-read");
  await page.waitFor("恢复完整目录", 'document.querySelectorAll(".chapter-list .chapter").length === 16 && !document.querySelector(".reading-estimate")');
  assert.equal(await page.evaluate(`document.querySelector('${heading}').getAttribute("aria-expanded")`), "true");
  await page.click(".card-excerpt .reader-button:last-child");
  await page.waitFor("摘录在草稿里", 'document.querySelector(".card-notes-input")?.value === "这一句来自已保存的概览。"');
  assert.ok(await page.evaluate('document.querySelector(".card-notes-position")?.innerText.includes("1:35")'));
  assert.equal(await page.overflowsX(), false);
});

test("卡片：手动翻阅时换章只改高亮，点回当前章后才恢复跟随", async ({ open }) => {
  const page = await open(`${SAMPLE}#follow`);
  await page.setWidth(NARROWEST, CARD_HEIGHT.max);
  await page.setReducedMotion(true);
  await page.evaluate("window.playChapter(0)");
  await page.waitFor("完整目录", '!!document.querySelector(".card-to-current")');
  await page.wheel(142, 440, 176);
  await page.waitFor("手动开始翻阅", 'document.getElementById("card-body").scrollTop > 0');
  const offset = () => page.evaluate('document.getElementById("card-body").scrollTop');
  const before = await offset();
  await page.evaluate("window.playChapter(15)");
  await page.waitFor("末章已有高亮", 'document.querySelector(".chapter[aria-current]")?.dataset.index === "15"');
  await page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
  assert.equal(await offset(), before, "自动换章不抢走阅读位置");
  await page.click(".card-to-current");
  await page.waitFor("手动回到末章", `document.getElementById("card-body").scrollTop > ${before}`);
  await page.evaluate("window.playChapter(0)");
  await page.waitFor("回拖到开头后继续跟随", 'document.getElementById("card-body").scrollTop === 0');
  assert.equal(await page.evaluate("window.scrollY"), 0);
});

test("卡片：十分钟档展开章节时保留本机字幕摘录、时间和笔记入口，已有概览摘录只显示一次", async ({ open }) => {
  const page = await open(`${SAMPLE}?reading=timed&excerpt=1#follow`);
  await page.setWidth(368, CARD_HEIGHT.max);
  await page.setReducedMotion(true);
  await page.waitFor("已有摘要", '!!document.querySelector(".chapter-range")');
  await page.click("#card-more-actions");
  await page.waitFor("阅读时间", '!!document.querySelector(".reading-options button")');
  await page.click(".reading-options button:nth-child(3)");
  const line = '.chapter[data-index="0"]';
  const quote = '.chapter[data-index="1"]';
  const excerpts = (selector) => page.call(`sel => [...document.querySelectorAll(sel + " .card-excerpt")].map(node => node.innerText)`, selector);
  await page.waitFor("已核对的字幕摘录", `document.querySelector('${line} .card-excerpt')?.innerText.includes("字幕原文")`);
  const before = await excerpts(line);
  assert.equal(before.length, 1);
  assert.match(before[0], /0:12/);
  await page.click(line + " .chapter-toggle");
  await page.waitFor("章节已展开", `document.querySelector('${line} .chapter-toggle')?.getAttribute("aria-expanded") === "true"`);
  assert.deepEqual(await excerpts(line), before);
  await page.click(quote + " .chapter-toggle");
  await page.waitFor("相邻章节展开", `document.querySelector('${quote} .chapter-toggle')?.getAttribute("aria-expanded") === "true"`);
  assert.equal((await excerpts(quote)).length, 1);
  await page.click(line + " .card-excerpt .reader-button:last-child");
  await page.waitFor("时间和正文进入笔记", 'document.querySelector(".card-notes-input")?.value.includes("检查头部") && document.querySelector(".card-notes-position")?.innerText.includes("0:12")');
});

test("卡片：章节工具和高亮首行保持间距，换行和筛选后也不相贴", async ({ open }) => {
  const page = await open(`${SAMPLE}?reading=timed&personal=yes&verdict=2#follow`);
  await page.setReducedMotion(true);
  await page.waitFor("可筛选章节", '!!document.querySelector(".chapter-range")');
  const check = async () => {
    const gap = await page.evaluate(`(() => {
      const head = document.querySelector(".chapters-head").getBoundingClientRect();
      const first = document.querySelector(".chapter-list .chapter").getBoundingClientRect();
      return first.top - head.bottom;
    })()`);
    assert.ok(gap >= 6, `工具栏和首章只隔了 ${gap}px`);
    assert.equal(await page.overflowsX(), false);
  };
  for (const [width, scale, accentTheme] of [[411, 100, "marker"], [300, 125, "timecode"], [360, 100, "band"]]) {
    await page.setWidth(width, CARD_HEIGHT.max);
    await page.setAppearance({ accentTheme, themeMode: "light", uiFontScale: scale });
    await page.evaluate("window.playChapter(0)");
    await page.waitFor("第一章高亮", '!!document.querySelector(".chapter-list .chapter:first-child[aria-current]")');
    await check();
    await page.click(".chapter-key-filter");
    await page.evaluate("window.playChapter(1)");
    await page.waitFor("第一处重点高亮", 'document.querySelector(".chapter-list .chapter:first-child[aria-current]")?.dataset.index === "1"');
    await check();
    await page.click(".chapter-all-filter");
  }
});
