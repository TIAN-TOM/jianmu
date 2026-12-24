// 播放页「解释当前画面」的图标：页面上看得出的拒绝就地提示、不发；能截就交给后台，只请本片卡片显示确认；
// 后台拒了说一句短的、悬停写完整原因；在途时连点不重发；扩展断了联系交给界面收场。
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFramePress, frameIconEntries } from "../../../src/content/frame-icon.ts";
import type { FrameTool } from "../../../src/content/frame.ts";
import type { HoverIcons } from "../../../src/content/hover-icons.ts";
import { fail, ok, type Result } from "../../../src/core/errors.ts";
import type { EmptyRequest } from "../../../src/shared/messages/core.ts";
import type { MainVideo } from "../../../src/sites/page-types.ts";
import { SAMPLE_VIDEO_KEY as VIDEO } from "../../helpers/sample-videos.ts";


function setup(options: { readonly main?: MainVideo; readonly confirmed?: boolean; readonly key?: typeof VIDEO | null; readonly reply?: Result<EmptyRequest> } = {}) {
  const flashes: string[] = [];
  const titles: string[] = [];
  const sent: string[] = [];
  let gone = false;
  let goneCalls = 0;
  let release: (() => void) | null = null;
  const icons = {
    icon: () => ({ flash: (text: string) => void flashes.push(text), setTitle: (text: string) => void titles.push(text) }),
  } as unknown as HoverIcons;
  const press = createFramePress({
    icons,
    runtime: {
      send: (async (type: string, req: { readonly video: string }) => {
        assert.equal(type, "frame.explainHere");
        sent.push(req.video);
        await new Promise<void>((resolve) => (release = resolve));
        return options.reply ?? ok({});
      }) as never,
    },
    currentKey: () => (options.key === undefined ? VIDEO : options.key),
    findMainVideo: () => options.main ?? ({ status: "found", video: {} as HTMLVideoElement } as MainVideo),
    confirmed: () => options.confirmed ?? true,
    gone: () => gone,
    onGone: () => void (goneCalls += 1),
    lang: () => "zh",
  });
  const pressAndFinish = async (): Promise<void> => {
    const pending = press();
    release?.();
    await pending;
  };
  return { press, pressAndFinish, flashes, titles, sent, release: () => release?.(), setGone: () => (gone = true), goneCalls: () => goneCalls };
}

test("播放页只提示在卡片确认，卡片关闭时提示从侧边栏操作", async () => {
  const opened = setup();
  await opened.pressAndFinish();
  assert.deepEqual(opened.sent, [VIDEO]);
  assert.deepEqual(opened.flashes, ["请在卡片中确认"]);
  const closed = setup({ reply: fail("CARD_DISABLED") });
  await closed.pressAndFinish();
  assert.equal(closed.flashes.at(-1), "请在侧边栏解释画面");
});

test("页面上看得出的拒绝就地提示，不发", async () => {
  for (const [options, flash] of [
    [{ main: { status: "none" } }, "没找到视频"],
    [{ key: null }, "没找到视频"],
    [{ main: { status: "ad" } }, "正在播广告"],
    [{ confirmed: false }, "视频还在切换"],
  ] as const) {
    const h = setup(options as Parameters<typeof setup>[0]);
    await h.press();
    assert.deepEqual(h.flashes, [flash]);
    assert.deepEqual(h.sent, []);
  }
});

test("后台拒绝请求时提示未发送", async () => {
  const forbidden = setup({ reply: fail("FORBIDDEN") });
  await forbidden.pressAndFinish();
  assert.equal(forbidden.flashes.at(-1), "未发送");
});

test("在途时连点不重发；扩展断了联系交给界面收场", async () => {
  const h = setup();
  const first = h.press();
  await h.press();
  h.release();
  await first;
  assert.equal(h.sent.length, 1);

  h.setGone();
  await h.press();
  assert.equal(h.goneCalls(), 1);
  assert.equal(h.sent.length, 1);
});

test("没有截帧工具时浮层里不排这个图标", () => {
  assert.deepEqual(frameIconEntries(undefined, () => undefined, "zh"), []);
  assert.equal(frameIconEntries({} as FrameTool, () => undefined, "zh").length, 1);
});
