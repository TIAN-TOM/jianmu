// 稍后再看粗筛页：读取列表、第一步取官方总结、第二步写一句话结论、按判断分组筛选、导出 Markdown。
// 没确认启用时给一个去设置页启用的按钮，这一页不能确认。状态和动作都在 state.ts，这里只渲染。
// 第二步没有可写的视频时不摆按钮，只说为什么；「关掉这个页面……」是费用提示，只在第二步（写结论）在跑或在等确认时显示。
import { hasOfficialContent, isOfficialDone } from "../../core/triage/batch.ts";
import { signal } from "@preact/signals";
import { useLayoutEffect, useMemo, useRef } from "preact/hooks";
import { formatDuration, progressText } from "../../core/triage/export.ts";
import { GROUPS, groupItems, groupKeyOf, groupName, hasVerdict, type TriageVerdict } from "../../core/triage/groups.ts";
import type { TriageItem } from "../../core/triage/state.ts";
import type { Activation } from "../shared/activation.ts";
import { Button } from "../shared/ui/button.tsx";
import { ACTIVATION_ICON } from "../shared/ui/activation.ts";
import { Icon } from "../shared/ui/icon.tsx";
import { ServiceSaid } from "../shared/ui/notice.tsx";
import { StateBlock } from "../shared/ui/state-block.tsx";
import { stateCopy } from "../shared/ui/state.ts";
import { VerdictBlock, VerdictLabel } from "../shared/ui/verdict-block.tsx";
import { uiLang } from "../shared/ui-lang.ts";
import type { OptionsSection } from "../../shared/messages/core.ts";
import { idleText, type Filter, type Status, type TriageState } from "./state.ts";
import { canOrder, orderedByRecommendation } from "./order.ts";
import { officialRecordText } from "./status.ts";
import { triageText } from "./text.ts";

/** 打开设置页；后台打不开时就在这个标签页里转过去。 */
function openSettings(state: TriageState, optionsUrl: string, section?: OptionsSection): void {
  void state.openSettings(section).then((opened) => {
    if (!opened) location.assign(optionsUrl);
  });
}

function StatusLine({ status, onSettings }: { readonly status: Status | null; readonly onSettings?: () => void }) {
  return (
    <>
      <p class="status" role="status" data-tone={status?.tone}>
        {status?.text ?? ""}
      </p>
      {status?.settings && onSettings ? (
        <div class="actions">
          <Button onClick={onSettings}>{triageText().openSettings}</Button>
        </div>
      ) : null}
    </>
  );
}

function Confirm({ state }: { readonly state: TriageState }) {
  const ask = state.pending.value;
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // 从键盘打开确认时，继续按回车不能直接开始计费。
    box.current?.querySelector<HTMLButtonElement>('button[data-variant="text"]')?.focus();
  }, [ask]);
  if (!ask) return null;
  const t = triageText();
  const cancel = () => {
    const step = box.current?.closest(".step");
    state.cancel();
    requestAnimationFrame(() => step?.querySelector<HTMLButtonElement>(':scope > .actions button:enabled')?.focus());
  };
  return (
    <div class="confirm" ref={box} role="group" aria-label={t.confirmLabel} data-step={ask.step}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.isComposing) {
          event.preventDefault();
          cancel();
        }
      }}>
      {ask.lines.map((line) => (
        <p class="confirm-question" key={line}>
          {line}
        </p>
      ))}
      <div class="actions">
        <Button variant="primary" onClick={() => state.confirm()}>
          {t.confirm}
        </Button>
        <Button variant="text" onClick={cancel}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}

function StepActions({ state, step }: { readonly state: TriageState; readonly step: "official" | "verdict" }) {
  const running = state.running.value;
  const pending = state.pending.value;
  const busy = running !== null || pending !== null;
  const t = triageText();
  // 这一步的确认已经摆在下面：开始按钮先不摆，免得一个灰按钮压在确认上面。
  if (pending?.step === step && running !== step) return null;
  return (
    <div class="actions">
      {running === step ? (
        <Button disabled={state.stopping.value} onClick={() => state.stop()}>
          {state.stopping.value ? t.stopping : t.stop}
        </Button>
      ) : (
        <Button variant="primary" disabled={busy} onClick={() => (step === "official" ? state.askOfficial() : void state.askVerdicts())}>
          {step === "official" ? t.official.start : t.verdict.start}
        </Button>
      )}
    </div>
  );
}

function Steps({ state, optionsUrl }: { readonly state: TriageState; readonly optionsUrl: string }) {
  const pending = state.pending.value;
  const running = state.running.value;
  const idle = state.verdictIdle.value;
  const t = triageText();
  return (
    <section class="card" id="triage-steps">
      <div class="step" id="step-official">
        <h2>{t.official.title}</h2>
        <p class="hint">{t.official.hint}</p>
        <StepActions state={state} step="official" />
        {pending?.step === "official" ? <Confirm state={state} /> : null}
        <StatusLine status={state.officialStatus.value} />
      </div>
      <div class="step" id="step-verdict">
        <h2>{t.verdict.title}</h2>
        <p class="hint">{t.verdict.hint}</p>
        {idle ? <p class="hint">{idleText(idle, uiLang.value)}</p> : <StepActions state={state} step="verdict" />}
        {pending?.step === "verdict" ? <Confirm state={state} /> : null}
        <StatusLine status={state.verdictStatus.value} onSettings={() => openSettings(state, optionsUrl, "ai-service")} />
      </div>
      {/* 计费提示只跟第二步：第一步不花额度，它自己的确认里已经说了关掉页面会停。 */}
      {running === "verdict" || pending?.step === "verdict" ? <p class="hint note">{t.closeNote}</p> : null}
    </section>
  );
}

const sourceOf = (verdict: TriageVerdict) => (verdict.source === "official" ? "official-summary" : "transcript");

function CoverImage({ src, failed }: { readonly src?: string; readonly failed: Set<string> }) {
  // 局部更新这一张。换地址时换节点，旧图迟到的错误不会盖掉新图。
  const missing = useMemo(() => signal(!src || failed.has(src)), [src, failed]);
  if (!src || missing.value) return <span class="cover-placeholder"><Icon name="play" size={20} /></span>;
  return (
    <img key={src} src={src} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => {
      failed.add(src);
      missing.value = true;
    }} />
  );
}

function Row({ state, item, score, failedCovers }: {
  readonly state: TriageState;
  readonly item: TriageItem;
  readonly score?: number | null;
  readonly failedCovers: Set<string>;
}) {
  const snapshot = state.snapshot.value;
  const record = snapshot?.official[item.videoKey];
  const verdict = snapshot?.verdicts[item.videoKey];
  const url = state.videoUrl(item);
  const error = state.errors.value[item.videoKey];
  const hasContent = hasOfficialContent(record);
  const ranked = score !== undefined;
  const lang = uiLang.value;
  const t = triageText();
  const outline = (record?.outline ?? [])
    .map((section) => String((section as { readonly title?: unknown } | null)?.title ?? "").trim())
    .filter(Boolean)
    .join(t.outlineJoin);
  const official = (
    <p class="video-official" data-status={hasContent ? "ok" : "none"}>
      {hasContent ? <><span class="label">{t.officialLabel}</span>{String(record?.summary ?? "").trim() || outline}</> : officialRecordText(record, item, lang)}
    </p>
  );
  const foldOfficial = ranked && hasVerdict(verdict) && hasContent;
  const meta = [
    item.ownerName,
    item.duration ? formatDuration(item.duration) : "",
    progressText(item, lang),
    (item.pageCount ?? 1) > 1 ? t.pages(item.pageCount ?? 1) : "",
    item.available === false ? t.unavailable : "",
  ].filter(Boolean);
  return (
    <li class="video" data-video={item.videoKey} data-group={groupKeyOf(verdict)} data-ranked={ranked ? "" : undefined}>
      {ranked ? (
        <div class="local-score">
          <span>{t.order.label}</span>
          <strong>{score?.toFixed(1) ?? "—"}</strong>
        </div>
      ) : (
        <a class="cover" href={url} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden="true">
          <CoverImage src={item.cover} failed={failedCovers} />
          {item.duration ? <span class="cover-duration">{formatDuration(item.duration)}</span> : null}
        </a>
      )}
      <div class="video-body">
        <a class="video-title" href={url} target="_blank" rel="noopener noreferrer">
          {item.title || item.videoKey}
        </a>
        <p class="video-meta">{meta.join(" · ")}</p>
        {hasVerdict(verdict) ? (
          <VerdictBlock label={verdict.verdict ?? ""} text={verdict.summary ?? ""} basis={sourceOf(verdict)}
            {...(ranked ? { takeaway: verdict.value ?? "", reason: verdict.reason ?? "" } : {})} evidence={foldOfficial ? official : null} />
        ) : null}
        {!ranked && hasVerdict(verdict) && (verdict.value || verdict.reason) ? (
          <p class="video-line">{[verdict.value ? t.value(verdict.value) : "", verdict.reason ? t.reason(verdict.reason) : ""].filter(Boolean).join(" ")}</p>
        ) : null}
        {foldOfficial ? null : official}
        {isOfficialDone(record) && !hasContent && !hasVerdict(verdict) ? (
          <p class="video-note">
            <a href={url} target="_blank" rel="noopener noreferrer">
              {t.goGenerate}
            </a>
            {t.goGenerateNote}
          </p>
        ) : null}
        {error ? <p class="video-error">{error.text}</p> : null}
        {error ? <ServiceSaid said={error.said} /> : null}
      </div>
    </li>
  );
}

function Results({ state }: { readonly state: TriageState }) {
  const items = state.items.value;
  // 仅在本页当前这份列表记住失败的地址。切换筛选或排序后不重试坏图。
  const failedCovers = useMemo(() => new Set<string>(), [state.snapshot.value?.list?.fetchedAt]);
  const verdicts = state.snapshot.value?.verdicts ?? {};
  const groups = groupItems(items, verdicts);
  const filter = state.filter.value;
  const t = triageText();
  const filters: readonly Filter[] = ["all", ...GROUPS];
  const shown = filter === "all" ? items : groups[filter];
  const order = state.order.view.value;
  const enabled = order.phase === "loading" || order.phase === "ready";
  const canSort = canOrder(items, verdicts);
  // 先按原星级筛选，只给屏幕上的结果排序。推荐视图用分数替代封面，调整顺序不会让图片跟着重新加载。
  const ranked = order.phase === "ready" ? orderedByRecommendation(shown, verdicts, order.adjustments)
    : order.phase === "loading" ? shown.map((item) => ({ item, score: null, changed: false })) : null;
  const notice = order.phase === "ready"
    ? (filter !== "all" || ranked?.some((row) => row.changed) ? t.order.note : t.order.same)
    : order.phase === "off" ? "" : order.phase === "loading" ? t.order.waiting : t.order[order.phase];
  return (
    <section class="card" id="triage-results">
      <div class="results-head">
        <h2>{t.results}</h2>
        {canSort || enabled ? (
          <label class="order-toggle">
            <input type="checkbox" checked={enabled} disabled={state.running.value === "list"} onChange={() => void state.order.toggle()} />
            {t.order.toggle}
          </label>
        ) : null}
        <Button disabled={items.length === 0} onClick={() => state.exportMarkdown()}>
          <Icon name="download" />
          {t.exportMarkdown}
        </Button>
      </div>
      <div class="filters" role="group" aria-label={t.filterLabel}>
        {filters.map((key) => (
          <button key={key} type="button" class="filter" data-group={key} aria-pressed={filter === key} onClick={() => state.setFilter(key)}>
            {typeof key === "number" ? <VerdictLabel rating={key} /> : key === "all" ? t.all : groupName(key, uiLang.value)}{" "}
            <span class="filter-count">{key === "all" ? items.length : groups[key].length}</span>
          </button>
        ))}
      </div>
      {notice ? <div class="hint order-note" role="status">{notice}
        {order.phase === "stale" ? <Button variant="text" disabled={state.running.value !== null} onClick={() => void state.load()}>{t.order.refresh}</Button> : null}
      </div> : null}
      {shown.length ? (
        <ul class="video-list">
          {ranked
            ? ranked.map(({ item, score }) => <Row key={item.videoKey} state={state} item={item} score={score} failedCovers={failedCovers} />)
            : shown.map((item) => <Row key={item.videoKey} state={state} item={item} failedCovers={failedCovers} />)}
        </ul>
      ) : (
        <p class="hint">{items.length ? t.emptyGroup : t.emptyList}</p>
      )}
    </section>
  );
}

export function App({ state, activation, optionsUrl }: { readonly state: TriageState; readonly activation: Activation; readonly optionsUrl: string }) {
  const view = activation.view.value;
  const hasList = state.snapshot.value?.list != null;
  const loadFailure = state.loadFailure.value;
  const t = triageText();
  return (
    <main class="page triage-page">
      <header class="page-head">
        <h1><img src={ACTIVATION_ICON} width={28} height={28} alt="" />{t.heading}</h1>
        <a class="button back-link" href={optionsUrl}>
          <Icon name="settings" />
          {t.back}
        </a>
      </header>
      <p class="lede">{t.lede}</p>
      {view.state === "loading" ? <p class="hint">{t.activationLoading}</p> : null}
      {view.state === "failed" ? (
        <StateBlock {...stateCopy(view.failure.code, view.failure.detail, uiLang.value)} primary={{ label: t.retry, onClick: () => void activation.load() }} />
      ) : null}
      {view.state === "needed" ? (
        <StateBlock title={t.notEnabledTitle} impact={t.notEnabledImpact} primary={{ label: t.enableInSettings, onClick: () => openSettings(state, optionsUrl) }} />
      ) : null}
      {activation.enabled.value ? (
        <>
          {loadFailure ? <StateBlock {...stateCopy(loadFailure.code, loadFailure.detail, uiLang.value)} primary={{ label: t.retry, onClick: () => void state.load() }} /> : null}
          <section class="card" id="triage-list">
            <h2>{t.list.title}</h2>
            <p class="hint">{t.list.hint}</p>
            <div class="actions">
              <Button variant={hasList ? "secondary" : "primary"} disabled={state.running.value !== null} onClick={() => state.readList()}>
                <Icon name={hasList ? "refresh" : "chapters"} />
                {state.running.value === "list" ? t.list.reading : t.list.read}
              </Button>
            </div>
            <StatusLine status={state.listStatus.value} />
          </section>
          {hasList ? (
            <>
              <Steps state={state} optionsUrl={optionsUrl} />
              <Results state={state} />
            </>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
