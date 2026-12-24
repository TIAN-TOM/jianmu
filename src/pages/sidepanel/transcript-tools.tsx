// 字幕工具栏和任务进度。复制、导出与当前显示方式一致，翻译和整理只由用户主动发起。
import { useMemo, useRef } from "preact/hooks";
import type { TranscriptView } from "../../shared/messages/transcript.ts";
import { needsSetup, setupReason } from "../shared/config.ts";
import { downloadFile } from "../shared/download.ts";
import { Button, IconButton } from "../shared/ui/button.tsx";
import { Menu, type MenuItem } from "../shared/ui/menu.tsx";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import { uiLang } from "../shared/ui-lang.ts";
import { copyText } from "./copy.ts";
import { safeFileName } from "./files.ts";
import type { Panel } from "./panel.ts";
import { copyTextOf, refreshLang, srtOf } from "./reading.ts";
import { SettingsExit } from "./settings-exit.tsx";
import { panelText } from "./text.ts";
import { readsOnClick } from "./transcript.ts";
import { canStartTranslation } from "./translate.ts";

export function ImportInput({ panel, inputRef }: { readonly panel: Panel; readonly inputRef: { current: HTMLInputElement | null } }) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept=".srt,.vtt"
      hidden
      onChange={(event) => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        input.value = "";
        if (file) void panel.transcript.importFile(file).then(panel.say);
      }}
    />
  );
}

export function TranscriptToolbar({ panel, view, onSearch, searching, results }: {
  readonly panel: Panel;
  readonly view: TranscriptView;
  readonly onSearch: () => void;
  readonly searching: boolean;
  readonly results: string;
}) {
  const { translation, transcript, follow } = panel;
  const mode = translation.mode.value;
  const fileInput = useRef<HTMLInputElement>(null);
  const p = panelText();
  const t = p.transcript;
  const modeLabel = t.modes;
  const lines = translation.lines.value;
  // 原文切到译文也可能发起翻译。缓存读完前按可能缺译处理，复制和导出只看当前视图。
  const missing = useMemo(() => view.transcript.segments.reduce(
    (count, { id }) => count + (lines[id] ? 0 : 1), 0,
  ), [lines, view.transcript.segments]);
  const mayTranslate = missing > 0 && canStartTranslation(translation.state.value);
  const fallback = mode !== "original" && missing ? t.originalCount(missing) : "";
  const modeItems: MenuItem[] = (["original", "translated", "bilingual"] as const).map((item) => ({
    label: modeLabel[item],
    ...(item === mode ? { hint: p.inUse } : {}),
    onSelect: () => translation.setMode(item, panel.player.position.peek()?.atSec),
  }));
  const exportSrt = (): void => {
    const text = srtOf(view.transcript.segments, view.transcript.cues, view.info.durationSec, mode, translation.lines.peek(), tidiedOf(panel));
    downloadFile(`${safeFileName(view.info.title, t.file)}.srt`, [text], "application/x-subrip;charset=utf-8");
  };
  const copyAll = (): void => {
    const text = copyTextOf(view.transcript.segments, mode, translation.lines.peek(), tidiedOf(panel));
    void copyText(panel, text, t.copied);
  };
  const moreItems: MenuItem[] = [
    {
      label: t.reload,
      hint: t.reloadHint,
      // 导入的字幕不点名语言：点名语言会改读平台的字幕轨，绕过导入的文件。官方总结附带的字幕不是平台列出的哪一条轨，也不点名。
      // YouTube 读的是面板当前显示的那一轨，用户可能在面板里换过语言：不点名上次的语言。
      onSelect: () =>
        void transcript.load(view.video, follow.target.peek().tabId, { ...(refreshLang(view.transcript) && !readsOnClick(view.video) ? { lang: view.transcript.ref.lang } : {}), fresh: true }),
    },
    { label: t.copyAll, hint: fallback, onSelect: copyAll },
    { label: t.exportSrt, hint: fallback || t.exportSrtHint(modeLabel[mode]), onSelect: exportSrt },
    { label: t.importFile, hint: t.importHint, onSelect: () => fileInput.current?.click() },
    ...(view.transcript.fileName ? [{ label: t.removeImport, hint: t.removeImportHint, onSelect: () => void transcript.removeImport().then(panel.say) }] : []),
  ];
  return (
    <div class="toolbar">
      <ImportInput panel={panel} inputRef={fileInput} />
      {results ? <span class="search-count" role="status">{results}</span>
        : <span class="toolbar-count">{t.segments(view.transcript.segments.length)}</span>}
      <span class="toolbar-actions">
        <Menu label={t.view} icon="chevron" text={modeLabel[mode]} items={modeItems}
          {...(mayTranslate ? { groupHint: { from: 1, text: t.viewCost } } : {})} />
        <IconButton icon="search" label={t.search} pressed={searching} onClick={onSearch} />
        <Menu label={t.more} items={moreItems} />
      </span>
    </div>
  );
}

const NO_LINES: Readonly<Record<string, string>> = {};

/** 正在显示的整理结果：用户切回原始字幕时不给。 */
const tidiedOf = (panel: Panel): Readonly<Record<string, string>> => (panel.tidy.show.peek() ? panel.tidy.lines.peek() : NO_LINES);

/**
 * 整理字幕那一行：没整理过时是按钮，写明要花额度；整理中显示进度和停止；整理过以后能在整理后和原始字幕之间切换，
 * 没整理完的可以接着整理。只在用户点的时候做，不自动做。AI 服务没设置好时先不摆这两个按钮，顶上那一行带人去设置。
 */
export function TidyRow({ panel, segments }: { readonly panel: Panel; readonly segments: number }) {
  const { phase, done, total, message, said, code } = panel.tidy.state.value;
  const count = Object.keys(panel.tidy.lines.value).length;
  const show = panel.tidy.show.value;
  const p = panelText();
  const t = p.transcript;
  const start = (): void => {
    const position = panel.player.position.peek();
    panel.tidy.start(position?.atSec);
  };
  if (phase === "running") {
    return (
      <div class="progress-row" role="status">
        <span>{total > 0 ? t.tidying(done, total) : t.tidyingPlain}</span>
        <Button variant="text" onClick={() => panel.tidy.stopRunning()}>
          {p.stop}
        </Button>
      </div>
    );
  }
  const config = panel.config.state.value;
  const ready = config.state === "checked" && config.view.ready;
  const reason = ready ? undefined : setupReason(config, uiLang.value);
  const offer = !needsSetup(config);
  if (count === 0 && !offer && !message) return null;
  return (
    <div class="tidy-row">
      {count === 0 ? (
        offer ? (
          <Button onClick={start} disabled={!ready} {...(reason ? { disabledReason: reason } : {})} note={t.tidyNote}>
            {t.tidy}
          </Button>
        ) : null
      ) : (
        <>
          <Button variant="text" onClick={() => panel.tidy.setShow(!show)}>
            {show ? t.showOriginal : t.showTidied}
          </Button>
          {count < segments && offer ? (
            <Button variant="text" onClick={start} disabled={!ready} {...(reason ? { disabledReason: reason } : {})} note={t.tidyNote}>
              {t.continueTidy}
            </Button>
          ) : null}
        </>
      )}
      {message ? <p class="note-line">{message}</p> : null}
      {message ? <ServiceSaid said={said} /> : null}
      {message ? <SettingsExit panel={panel} code={code} /> : null}
    </div>
  );
}

/** 翻译那一行：翻译中显示进度和停止；停了、没译完或出错时说一句，还有没译的段就给「接着翻译」，从播放到的地方接着译。 */
export function TranslateRow({ panel, view }: { readonly panel: Panel; readonly view: TranscriptView }) {
  const state = panel.translation.state.value;
  const { phase, done, total, message, said, code } = state;
  const mode = panel.translation.mode.value;
  const p = panelText();
  if (mode === "original" && phase !== "running") return null;
  if (phase === "running") {
    return (
      <div class="progress-row" role="status">
        <span>{total > 0 ? p.transcript.translating(done, total) : p.transcript.translatingPlain}</span>
        <Button variant="text" onClick={() => panel.translation.stopRunning()}>
          {p.stop}
        </Button>
      </div>
    );
  }
  const lines = panel.translation.lines.value;
  const more = canStartTranslation(state) && !needsSetup(panel.config.state.value) && view.transcript.segments.some(({ id }) => !lines[id]);
  // 停下的说明只在这次打开里有；关掉侧边栏再开，显示方式还在、有没译的段时照样给「接着翻译」。点了花额度，旁边写明。
  const text = message || (more ? p.transcript.translateUnfinished : "");
  if (!text) return null;
  return (
    <>
      <div class="progress-row" role="status">
        <span>{text}</span>
        {more ? (
          <Button variant="text" note={p.transcript.translateHint} onClick={() => panel.translation.setMode(mode, panel.player.position.peek()?.atSec)}>
            {p.transcript.continueTranslate}
          </Button>
        ) : null}
      </div>
      {message ? <ServiceSaid said={said} /> : null}
      {message ? <SettingsExit panel={panel} code={code} /> : null}
    </>
  );
}
