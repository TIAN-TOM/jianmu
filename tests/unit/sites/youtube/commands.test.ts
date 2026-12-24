// 替用户点开文字稿面板：页面用结构替身代替。看能点的只有入口按钮和文字稿页签、一次只点一下、点了等结果，
// 以及本来就开着、搜索框里有字、正在播广告、视频对不上、页面上没有入口时都不点；读完只关这次从简介点开的面板。样例全是自造的。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { VideoRef } from "../../../../src/core/video-ref.ts";
import { createPanelOpener, ENTRY_WAIT_MS } from "../../../../src/sites/youtube/page/commands.ts";
import type { PlayerTracks } from "../../../../src/sites/youtube/page/panel-types.ts";

const ID = "jmSample0001";
const EMPTY: PlayerTracks = { videoId: ID, playable: true, tracks: [], defaultIndex: null, hasDefault: null };
const BUTTON = "ytd-watch-flexy .html5-video-player .ytp-subtitles-button";
const OTHER = "jmSample0002";
const PANELS = "ytd-engagement-panel-section-list-renderer";
const SEGMENTS = "ytd-transcript-segment-renderer, transcript-segment-view-model";
const ENTRY = "ytd-video-description-transcript-section-renderer";
const CLOSE = "ytd-engagement-panel-title-header-renderer #visibility-button button";

class FakeNode {
  readonly attributes = new Map<string, string>();
  readonly found = new Map<string, FakeNode>();
  readonly lists = new Map<string, FakeNode[]>();
  readonly classes = new Set<string>();
  readonly classList = { contains: (name: string) => this.classes.has(name) };
  parent: FakeNode | null = null;
  isConnected = true;
  tag = "";
  value = "";
  clicks = 0;
  onClick: (() => void) | null = null;
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  querySelector(selector: string): FakeNode | null {
    for (const part of [selector, ...selector.split(/\s*,\s*/)]) {
      const hit = this.found.get(part) ?? this.lists.get(part)?.[0];
      if (hit) return hit;
    }
    return null;
  }
  querySelectorAll(selector: string): FakeNode[] {
    return this.lists.get(selector) ?? selector.split(/\s*,\s*/).flatMap((part) => this.lists.get(part) ?? []);
  }
  closest(selector: string): FakeNode | null {
    for (let node = this.parent; node; node = node.parent) if (node.tag === selector) return node;
    return null;
  }
  click(): void {
    this.clicks += 1;
    this.onClick?.();
  }
}

function world(tracks: () => PlayerTracks | null = () => null, waited = 0) {
  const document = new FakeNode();
  const location = { href: `https://www.youtube.com/watch?v=${ID}` };
  const shell = new FakeNode();
  shell.attributes.set("video-id", ID);
  document.found.set("ytd-watch-flexy", shell);
  const player = new FakeNode();
  document.found.set("ytd-watch-flexy .html5-video-player", player);
  document.lists.set(PANELS, []);
  let clock = 0;
  /** 到了这个时刻页面才做的事：入口晚出来、广告开始之类。 */
  const scheduled: { at: number; run: () => void }[] = [];
  const opener = createPanelOpener({
    tracks,
    waitedForEntry: () => waited + clock,
    document: document as unknown as Document,
    currentRef: (): VideoRef | null => ({ platform: "youtube", videoId: new URL(location.href).searchParams.get("v") ?? "" }),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      for (const due of scheduled.filter((item) => item.at <= clock)) {
        scheduled.splice(scheduled.indexOf(due), 1);
        due.run();
      }
    },
  });
  const after = (ms: number, run: () => void): void => void scheduled.push({ at: clock + ms, run });
  const addPanel = (targetId: string | null): FakeNode => {
    const panel = new FakeNode();
    panel.tag = PANELS;
    panel.attributes.set("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
    if (targetId) panel.attributes.set("target-id", targetId);
    document.lists.set(PANELS, [...(document.lists.get(PANELS) ?? []), panel]);
    return panel;
  };
  /** 一个文字稿入口和它的按钮；inPanel 时它在一直关着的面板里。 */
  const addEntry = (inPanel: FakeNode | null = null): FakeNode => {
    const entry = new FakeNode();
    entry.parent = inPanel;
    const button = new FakeNode();
    button.parent = entry;
    entry.found.set("button", button);
    document.lists.set(ENTRY, [...(document.lists.get(ENTRY) ?? []), entry]);
    return button;
  };
  /** 页面展开面板、放进段落。 */
  const show = (panel: FakeNode) => {
    panel.attributes.set("visibility", "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED");
    panel.found.set('[data-target-id="PAmodern_transcript_view"]', new FakeNode());
    panel.lists.set(SEGMENTS, [new FakeNode()]);
  };
  const ask = async (videoId = ID) => (await opener.handle({ type: "youtube.openTranscript", req: { videoId } }))?.outcome;
  const close = async (videoId = ID) => (await opener.handle({ type: "youtube.closeTranscript", req: { videoId } }))?.outcome;
  /** 面板标题栏上的收起按钮：点了面板收起。 */
  const addClose = (panel: FakeNode): FakeNode => {
    const button = new FakeNode();
    button.onClick = () => panel.attributes.set("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
    panel.found.set(CLOSE, button);
    return button;
  };
  return { document, location, shell, player, addPanel, addEntry, addClose, show, ask, close, after, elapsed: () => clock };
}

test("没打开时点简介里的入口一下，等到段落出来；一直关着的面板里那个入口不点", async () => {
  const w = world();
  const shellPanel = w.addPanel("engagement-panel-structured-description");
  const hidden = w.addEntry(shellPanel);
  const visible = w.addEntry();
  const panel = w.addPanel("PAmodern_transcript_view");
  visible.onClick = () => w.show(panel);
  assert.equal(await w.ask(), "opened");
  assert.equal(visible.clicks, 1);
  assert.equal(hidden.clicks, 0);
});

test("点了没开：只点一下，等满了照实报没开，不连点", async () => {
  const w = world();
  const button = w.addEntry();
  assert.equal(await w.ask(), "not-opened");
  assert.equal(button.clicks, 1);
  assert.ok(w.elapsed() >= 6000);
});

test("带页签的面板选着章节：点没选中的文字稿页签，不点入口", async () => {
  const w = world();
  const entry = w.addEntry();
  const panel = w.addPanel(null);
  panel.attributes.set("visibility", "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED");
  const chapters = Object.assign(new FakeNode(), {});
  chapters.attributes.set("aria-selected", "true");
  const transcript = new FakeNode();
  transcript.attributes.set("aria-selected", "false");
  panel.lists.set('[role="tab"]', [chapters, transcript]);
  transcript.onClick = () => w.show(panel);
  assert.equal(await w.ask(), "opened");
  assert.equal(transcript.clicks, 1);
  assert.equal(chapters.clicks, 0);
  assert.equal(entry.clicks, 0);
});

test("本来就开着：什么都不点；搜索框里有字：也不点，交给读取去报", async () => {
  const w = world();
  const entry = w.addEntry();
  const panel = w.addPanel("PAmodern_transcript_view");
  w.show(panel);
  assert.equal(await w.ask(), "already-open");
  panel.lists.set("textarea", [Object.assign(new FakeNode(), { value: "关键词" })]);
  assert.equal(await w.ask(), "searching");
  assert.equal(entry.clicks, 0);
});

test("正在播广告、页面上不是这个视频、页面上没有入口：都不点", async () => {
  const ad = world();
  const adButton = ad.addEntry();
  ad.player.classes.add("ad-showing");
  assert.equal(await ad.ask(), "ad");
  assert.equal(adButton.clicks, 0);

  const moved = world();
  const movedButton = moved.addEntry();
  assert.equal(await moved.ask(OTHER), "video-changed");
  moved.shell.attributes.set("video-id", OTHER);
  assert.equal(await moved.ask(), "video-changed", "外壳和地址对不上，换视频的途中");
  assert.equal(movedButton.clicks, 0);

  const bare = world();
  assert.equal(await bare.ask(), "no-entry");
  assert.ok(bare.elapsed() >= ENTRY_WAIT_MS, "页面上一直没有入口：等满了才报");
});

test("确认当前视频正常播放、没有字幕轨也没有入口和开关：当场结束，等待中才确认也立即结束", async () => {
  const ready = world(() => EMPTY);
  ready.document.found.set("ytd-watch-metadata", new FakeNode());
  assert.equal(await ready.ask(), "no-entry");
  assert.equal(ready.elapsed(), 0);

  let player: PlayerTracks | null = null;
  const late = world(() => player);
  late.document.found.set("ytd-watch-metadata", new FakeNode());
  late.after(600, () => (player = EMPTY));
  assert.equal(await late.ask(), "no-entry");
  assert.equal(late.elapsed(), 600);
});

test("还没加载完、播放器不确定、已知有轨或有面板时，等晚到的入口", async () => {
  for (const reason of ["loading", "parsing", "unknown", "blocked", "other", "default", "track", "shell", "button"]) {
    const w = world(() => {
      if (reason === "unknown") return null;
      if (reason === "blocked") return { ...EMPTY, playable: false };
      if (reason === "other") return { ...EMPTY, videoId: OTHER };
      if (reason === "default") return { ...EMPTY, hasDefault: true };
      if (reason === "track") return { ...EMPTY, tracks: [{ lang: "en", kind: "", vssId: ".en", name: "English" }] };
      return EMPTY;
    });
    if (reason !== "loading") w.document.found.set("ytd-watch-metadata", new FakeNode());
    if (reason === "parsing") Object.assign(w.document, { readyState: "loading" });
    if (reason === "button") {
      const button = new FakeNode();
      button.attributes.set("aria-pressed", "false");
      w.document.found.set(BUTTON, button);
    }
    const panel = w.addPanel(reason === "shell" ? "engagement-panel-searchable-transcript" : null);
    w.after(4200, () => (w.addEntry().onClick = () => w.show(panel)));
    assert.equal(await w.ask(), "opened", reason);
  }
});

test("播放器有字幕开关，卡片已等过的时间不再重等，仍优先用出现的入口", async () => {
  for (const waited of [3200, 6000]) {
    const w = world(() => EMPTY, waited);
    w.document.found.set("ytd-watch-metadata", new FakeNode());
    const button = new FakeNode();
    button.attributes.set("aria-pressed", "false");
    w.document.found.set(BUTTON, button);
    assert.equal(await w.ask(), "no-entry");
    assert.equal(w.elapsed(), Math.max(0, ENTRY_WAIT_MS - waited));
    const panel = w.addPanel(null);
    w.addEntry().onClick = () => w.show(panel);
    assert.equal(await w.ask(), "opened");
  }
});

test("页面还在加载、入口晚一点才出来：等到它出来再点一下，读得到", async () => {
  const w = world();
  const panel = w.addPanel("PAmodern_transcript_view");
  const late: { button?: FakeNode } = {};
  w.after(1200, () => {
    late.button = w.addEntry();
    late.button.onClick = () => w.show(panel);
  });
  assert.equal(await w.ask(), "opened");
  assert.equal(late.button?.clicks, 1);
  assert.ok(w.elapsed() < ENTRY_WAIT_MS);
});

test("等入口的途中开始播广告、换了视频、用户自己打开了面板：按那时的样子回，不点", async () => {
  const ad = world();
  ad.after(600, () => ad.player.classes.add("ad-showing"));
  assert.equal(await ad.ask(), "ad");

  const moved = world();
  moved.after(600, () => moved.shell.attributes.set("video-id", OTHER));
  assert.equal(await moved.ask(), "video-changed");

  const own = world();
  const panel = own.addPanel("PAmodern_transcript_view");
  own.after(600, () => {
    own.addEntry();
    own.show(panel);
  });
  assert.equal(await own.ask(), "already-open");
  assert.ok(own.elapsed() < ENTRY_WAIT_MS);
});

test("点了以后等的途中换了视频：报视频已换", async () => {
  const w = world();
  const button = w.addEntry();
  button.onClick = () => {
    w.location.href = `https://www.youtube.com/watch?v=${OTHER}`;
  };
  assert.equal(await w.ask(), "video-changed");
});

test("只认点开和关上这两种问话", () => {
  const w = world();
  const opener = createPanelOpener({ document: w.document as unknown as Document, currentRef: () => null });
  assert.equal(opener.handle({ type: "youtube.panel", req: { videoId: ID } }), null);
  assert.equal(opener.handle({ type: "youtube.openTranscript", req: {} }), null);
  assert.equal(opener.handle({ type: "youtube.closeTranscript", req: {} }), null);
  assert.equal(opener.handle(null), null);
});

test("简介里没有入口、只剩关着的面板里那一份：不点它，报没有入口", async () => {
  const w = world();
  const shellPanel = w.addPanel("engagement-panel-structured-description");
  const hidden = w.addEntry(shellPanel);
  assert.equal(await w.ask(), "no-entry");
  assert.equal(hidden.clicks, 0);
  assert.ok(w.elapsed() >= ENTRY_WAIT_MS);
});

test("读完关上：只关这次从简介点开、还开着的那个，只点一下收起按钮", async () => {
  const w = world();
  const entry = w.addEntry();
  const panel = w.addPanel("PAmodern_transcript_view");
  entry.onClick = () => w.show(panel);
  const button = w.addClose(panel);
  assert.equal(await w.ask(), "opened");
  assert.equal(await w.close(), "closed");
  assert.equal(button.clicks, 1);
  assert.equal(await w.close(), "kept", "关过一次就不再关");
  assert.equal(button.clicks, 1);
});

test("不关的几种：用户自己开着的、从章节页签切过去的、搜索框里有字的、换了视频的、已经收起的", async () => {
  const own = world();
  const ownPanel = own.addPanel("PAmodern_transcript_view");
  own.show(ownPanel);
  const ownButton = own.addClose(ownPanel);
  assert.equal(await own.ask(), "already-open");
  assert.equal(await own.close(), "kept");
  assert.equal(ownButton.clicks, 0);

  const tabbed = world();
  const tabPanel = tabbed.addPanel(null);
  tabPanel.attributes.set("visibility", "ENGAGEMENT_PANEL_VISIBILITY_EXPANDED");
  const chapters = new FakeNode();
  chapters.attributes.set("aria-selected", "true");
  const transcript = new FakeNode();
  transcript.attributes.set("aria-selected", "false");
  tabPanel.lists.set('[role="tab"]', [chapters, transcript]);
  transcript.onClick = () => tabbed.show(tabPanel);
  const tabButton = tabbed.addClose(tabPanel);
  assert.equal(await tabbed.ask(), "opened");
  assert.equal(await tabbed.close(), "kept");
  assert.equal(tabButton.clicks, 0);

  for (const change of ["search", "video", "hidden", "other"] as const) {
    const w = world();
    const entry = w.addEntry();
    const panel = w.addPanel("PAmodern_transcript_view");
    entry.onClick = () => w.show(panel);
    const button = w.addClose(panel);
    assert.equal(await w.ask(), "opened");
    if (change === "search") panel.lists.set("input", [Object.assign(new FakeNode(), { value: "关键词" })]);
    if (change === "video") w.location.href = `https://www.youtube.com/watch?v=${OTHER}`;
    if (change === "hidden") panel.attributes.set("visibility", "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN");
    assert.equal(await w.close(change === "other" ? OTHER : ID), "kept", change);
    assert.equal(button.clicks, 0, change);
  }
});

test("地址已确定但观看页尚未标出视频：等到身份一致才点一次，换片或超时都不点", async () => {
  for (const outcome of ["ready", "moved", "timeout"]) {
    const w = world();
    w.shell.attributes.delete("video-id");
    const panel = w.addPanel("PAmodern_transcript_view");
    const button = w.addEntry();
    button.onClick = () => w.show(panel);
    w.after(400, () => {
      assert.equal(button.clicks, 0);
      if (outcome === "moved") w.location.href = `https://www.youtube.com/watch?v=${OTHER}`;
      if (outcome !== "timeout") w.shell.attributes.set("video-id", ID);
    });
    assert.equal(await w.ask(), outcome === "ready" ? "opened" : "video-changed");
    assert.equal(button.clicks, outcome === "ready" ? 1 : 0);
    assert.ok(w.elapsed() <= ENTRY_WAIT_MS);
  }
});
