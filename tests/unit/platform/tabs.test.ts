// 标题和网址要来自同一次标签页查询。所有页面地址都由站点规则和自造编号构造。
import assert from "node:assert/strict";
import { test } from "node:test";
import { videoKey, videoKeyOrNull, type VideoRef } from "../../../src/core/video-ref.ts";
import { createTabs, type TabsApi } from "../../../src/platform/tabs.ts";
import { siteRules, watchRefOf } from "../../../src/sites/rules.ts";
import { createFakeChrome } from "../../helpers/chrome.ts";
import { SAMPLE_ID, SAMPLE_VIDEO_ID } from "../../helpers/sample-videos.ts";

const first: VideoRef = { platform: "bilibili", videoId: SAMPLE_ID, segment: 1 };
const second: VideoRef = { ...first, segment: 2 };
const tube: VideoRef = { platform: "youtube", videoId: "sampleVideo" };
const urlFor = (ref: VideoRef) => siteRules[ref.platform]!.canonicalUrl(ref);

function reader(get: TabsApi["get"]) {
  const { chrome } = createFakeChrome();
  return createTabs({
    ...chrome,
    tabs: { ...chrome.tabs, get },
    videoAt: (url) => videoKeyOrNull(watchRefOf(url)),
  });
}

test("两站用真实地址规则核对标题，换视频、同视频换分 P 或跨站都不借用旧标题", async () => {
  for (const ref of [first, second, tube]) {
    let calls = 0;
    const url = urlFor(ref);
    const tabs = reader(async () => (++calls, { url, pendingUrl: url, title: "当前视频的标题" }));
    assert.equal(await tabs.title(42, videoKey(ref)), "当前视频的标题");
    assert.equal(calls, 1, "网址和标题只查一次");
    for (const other of [first, second, tube, { ...first, videoId: SAMPLE_VIDEO_ID }]) {
      if (videoKey(other) !== videoKey(ref)) assert.equal(await tabs.title(42, videoKey(other)), null);
    }
  }
});

test("正在导航、读不到地址、不是播放页或标签页关闭时不取标题", async () => {
  const url = urlFor(first);
  for (const tab of [{ url, pendingUrl: urlFor(second) }, { pendingUrl: url }, { url: "https://example.test/" }, {}]) {
    let titleReads = 0;
    const tabs = reader(async () => ({ ...tab, get title() { titleReads += 1; return "不该读的标题"; } }));
    assert.equal(await tabs.title(42, videoKey(first)), null);
    assert.equal(titleReads, 0);
  }
  assert.equal(await reader(async () => { throw new Error("已关闭"); }).title(42, videoKey(first)), null);
});
