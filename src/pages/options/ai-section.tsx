// 设置页「AI 服务」一节：先是要点「保存」的表单（服务商、地址、密钥和记住密钥、默认模型和按功能选模型），
// 接着数据说明和同意、保存和测试；按钮后面是即改即存的推理强度和概览分块，收在一个折叠里，值按存着的设置显示。
// 状态行跟着控件走：清除密钥、记住密钥、拉取模型、推理强度、概览分块的结果写在各自下面，保存和测试连接的写在按钮下面。
// 保存了密钥、还没记住也没问过时，按钮下面就地问一句要不要记在这台电脑上。
import {keyText} from "../shared/key-text.ts";
import { useState, useEffect, useId, useLayoutEffect, useRef } from "preact/hooks";
import {originOf} from "../../shared/settings-schema.ts";
import { DATA_CONSENT_TABLE, noticeLines, noticeStatus, type DataConsentKind, type NoticeItem } from "../../core/consent.ts";
import { EFFORTS } from "../../core/ai/effort-level.ts";
import {
  ANALYSIS_CHUNK_MODES,
  CUSTOM_PRESET_ID,
  FEATURE_MODEL_SLOTS,
  PRESETS,
  presetById,
  REGION_PRESETS,
  type AnalysisChunkMode,
} from "../../shared/settings-schema.ts";
import { dataConsentStatus } from "../../shared/consent-status.ts";
import { Button } from "../shared/ui/button.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { AiStatusLine, Confirmable } from "./controls.tsx";
import { ImageProbeButton } from "./image-probe-button.tsx";
import { ModelField } from "./model-field.tsx";
import { effortNoteText, serviceChanged, showsRegionChooser, usageText } from "./form.ts";
import type { OptionsState } from "./state.ts";
import { uiLang } from "../shared/ui-lang.ts";
import { optionsText, slotLabel } from "./text.ts";

const PROTOCOLS = ["openai", "openai-responses", "anthropic"] as const;

const CONSENT_KINDS: readonly DataConsentKind[] = ["category", "purpose", "recipient", "trigger"];

const FULL_CONSENT = noticeStatus(DATA_CONSENT_TABLE, {});
const FULL_CONSENT_ITEMS = FULL_CONSENT.state === "needed" ? FULL_CONSENT.items : [];

export function ConsentLines({ items }: { readonly items: readonly NoticeItem<DataConsentKind>[] }) {
  const t = optionsText().consent;
  const lines = noticeLines(items, uiLang.value);
  return (
    <dl class="consent-lines">
      {CONSENT_KINDS.map((kind) => {
        const texts = lines.filter((line) => line.kind === kind).map((line) => line.text);
        return texts.length ? (
          <div key={kind} class="consent-row">
            <dt>{t.headings[kind]}</dt>
            {kind === "trigger"
              ? texts.map((text) => <dd key={text}>{text}</dd>)
              : <dd>{texts.join(t.joiner)}</dd>}
          </div>
        ) : null;
      })}
    </dl>
  );
}

function ConsentBox({ state, saved }: { readonly state: OptionsState; readonly saved: NonNullable<OptionsState["saved"]["value"]> }) {
  const t = optionsText().consent;
  const status = dataConsentStatus(saved);
  const given = status.state === "current";
  // 只在打开设置时就已同意的情况下收起。勾选和重新勾选都不挪动下面的保存按钮。
  const [compact, setCompact] = useState(given);
  const [expanded, setExpanded] = useState(false);
  const agreedBefore = useRef(given);
  const withdrawn = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (given) agreedBefore.current = true;
    else if (compact) {
      setCompact(false);
      withdrawn.current?.focus({ preventScroll: true });
    }
  }, [given, compact]);

  if (given && compact) {
    return (
      <div class="consent consent-compact" id="dataConsentBox">
        <div class="consent-summary">
          <span class="consent-current"><Icon name="check" />{t.current}</span>
          <div class="consent-actions">
            <button type="button" aria-expanded={expanded} aria-controls="consentDetails" onClick={() => setExpanded(!expanded)}>
              {expanded ? t.collapse : t.full}<Icon name="chevron" size={13} />
            </button>
            <button type="button" onClick={() => void state.setConsent(false)}>{t.withdraw}</button>
          </div>
        </div>
        <div id="consentDetails" hidden={!expanded}>
          <p class="consent-title">{t.title}</p>
          <ConsentLines items={FULL_CONSENT_ITEMS} />
          <p class="field-hint">{t.agreeHint}</p>
        </div>
      </div>
    );
  }

  const revoked = agreedBefore.current && status.state === "needed" && !status.updated;
  return (
    <div class="consent" id="dataConsentBox">
      {revoked ? <p class="field-hint" ref={withdrawn} role="status" tabIndex={-1}>{t.withdrawn}</p> : null}
      <p class="consent-title">{t.title}</p>
      {status.state === "needed" && status.updated ? (
        <>
          <p class="field-hint">{t.updated}</p>
          <ConsentLines items={status.items} />
          <details>
            <summary>{t.full}</summary>
            <ConsentLines items={FULL_CONSENT_ITEMS} />
          </details>
        </>
      ) : (
        <ConsentLines items={FULL_CONSENT_ITEMS} />
      )}
      <label class="check">
        <input id="dataConsent" type="checkbox" checked={given} onChange={(event) => void state.setConsent(event.currentTarget.checked)} />
        <span>{t.agree}</span>
      </label>
      {!revoked ? <span class="field-hint">{t.agreeHint}</span> : null}
    </div>
  );
}

function EffortBlock({ state }: { readonly state: OptionsState }) {
  const t = optionsText().efforts;
  const lang = uiLang.value;
  const form = state.form.value;
  const saved = state.saved.value;
  const items = state.efforts.value;
  // 启用以后这一节才挂上，挂上时再问一次：启用之前后台不回。
  useEffect(() => void state.refreshEfforts(), [state]);
  if (!form || !saved) return null;
  const pending = serviceChanged(form, saved);
  return (
    <fieldset class="field effort-block" id="featureEfforts">
      <legend class="field-label">{t.title}</legend>
      <div>
        <span class="field-hint">{t.hint}</span>
        <AiStatusLine state={state} at="efforts" />
      </div>
      {FEATURE_MODEL_SLOTS.map((slot) => {
        const item = pending ? undefined : items?.find((entry) => entry.feature === slot.id && entry.requested === saved.featureEfforts[slot.id]);
        const note = item ? effortNoteText(item, lang) : null;
        const latest = items?.find((entry) => entry.feature === slot.id);
        const usage = latest ? usageText(latest, lang) : null;
        return (
          <label key={slot.id} class="feature-row">
            <span class="feature-label">{slotLabel(slot.id, lang)}</span>
            <span class="effort-choice">
              <select
                class="input"
                data-effort={slot.id}
                value={saved.featureEfforts[slot.id]}
                onChange={(event) => void state.saveInstant({ featureEfforts: { [slot.id]: event.currentTarget.value } })}
              >
                {EFFORTS.map((effort) => (
                  <option key={effort} value={effort}>
                    {t.labels[effort]}
                  </option>
                ))}
              </select>
              {note ? (
                <span class="field-hint effort-note" data-effort-note={slot.id}>
                  {note}
                </span>
              ) : null}
              {usage ? (
                <span class="field-hint effort-usage" data-usage={slot.id}>
                  {usage}
                </span>
              ) : null}
            </span>
          </label>
        );
      })}
      {pending ? <span class="field-hint">{t.pending}</span> : null}
    </fieldset>
  );
}

/**
 * 推理强度和概览分块：多数人不用动，收在一个折叠里，标题写明里面是什么。两项即改即存，不归「保存」管，排在按钮后面。
 * 打开设置页时有一项不是默认值就展开着；之后开合只听用户的，改回默认值也不替他收起来。
 */
function AdvancedBlock({ state, saved }: { readonly state: OptionsState; readonly saved: NonNullable<OptionsState["saved"]["value"]> }) {
  const t = optionsText().ai;
  const open = useRef(saved.analysisChunkMode !== "auto" || FEATURE_MODEL_SLOTS.some(({ id }) => saved.featureEfforts[id] !== "off"));
  return (
    <details class="field" id="advanced" open={open.current}>
      <summary>{t.advanced}</summary>
      {/* 折叠里的内容不归 details 自己的间距管，另包一层来隔开两块。 */}
      <div class="fold-body">
        <EffortBlock state={state} />

        <div>
          <label class="field">
            <span class="field-label">{t.chunk}</span>
            <select class="input" id="analysisChunkMode" value={saved.analysisChunkMode} onChange={(event) => void state.saveInstant({ analysisChunkMode: event.currentTarget.value })}>
              {(Object.keys(ANALYSIS_CHUNK_MODES) as AnalysisChunkMode[]).map((mode) => (
                <option key={mode} value={mode}>
                  {t.chunks[mode]}
                </option>
              ))}
            </select>
            <span class="field-hint">{t.chunkHint}</span>
          </label>
          <AiStatusLine state={state} at="chunk" />
        </div>
      </div>
    </details>
  );
}

export function AiSection({ state }: { readonly state: OptionsState }) {
  const t = optionsText().ai;
  const lang = uiLang.value;
  const form = state.form.value;
  const saved = state.saved.value;
  const [changing,setChanging] = useState(false);
  const k = keyText(lang);
  useEffect(()=>setChanging(false),[saved?.settingsRevision]);
  const busy = state.busy.value;
  const id = useId();
  if (!form || !saved) return null;
  const preset = presetById(form.presetId);
  const custom = form.presetId === CUSTOM_PRESET_ID;
  const hasFeatureModels = FEATURE_MODEL_SLOTS.some(({ id: slot }) => (form.featureModels[slot] ?? "").trim() !== "");
  const working = busy !== null;
  const same = form.presetId === saved.presetId && form.protocol === saved.protocol && originOf(form.aiBaseUrl) === originOf(saved.aiBaseUrl);
  const existing = same && (saved.hasKey || saved.rememberApiKey);
  const enteringKey = !existing || changing;
  const capable = typeof PublicKeyCredential !== "undefined" && typeof chrome.storage.local.setAccessLevel === "function";
  return (
    <section class="card" id="ai-service" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      {enteringKey && <p class="hint">{t.hint}</p>}
      {showsRegionChooser(saved) ? (
        <div class="field">
          <span class="field-label">{t.regionTitle}</span>
          <span class="field-row">
            {REGION_PRESETS.map((region) => (
              <Button key={region.id} onClick={() => state.choosePreset(region.presetId)}>
                {t.regions[region.id]}
              </Button>
            ))}
          </span>
          <span class="field-hint">{t.regionHint}</span>
        </div>
      ) : null}

      <label class="field">
        <span class="field-label">{t.provider}</span>
        <select class="input" id="preset" value={form.presetId} onChange={(event) => state.choosePreset(event.currentTarget.value)}>
          {PRESETS.map((item) => (
            <option key={item.id} value={item.id}>
              {t.presets[item.id]}
            </option>
          ))}
        </select>
        {enteringKey && preset?.docsUrl ? (
          <span class="field-hint">
            {t.docsBefore}
            <a href={preset.docsUrl} target="_blank" rel="noreferrer">
              {t.docsLink(t.presets[preset.id])}
              <Icon name="external" size={13} />
            </a>
            {t.docsAfter}
          </span>
        ) : null}
      </label>

      {custom ? (
        <>
          <label class="field">
            <span class="field-label">{t.protocol}</span>
            <select class="input" id="protocol" value={form.protocol} onChange={(event) => state.editAddress({ protocol: event.currentTarget.value })}>
              {PROTOCOLS.map((value) => (
                <option key={value} value={value}>
                  {t.protocols[value]}
                </option>
              ))}
            </select>
            <span class="field-hint">{t.protocolHint}</span>
          </label>
          <label class="field">
            <span class="field-label">{t.baseUrl}</span>
            <input
              class="input"
              id="aiBaseUrl"
              type="url"
              autocomplete="off"
              spellcheck={false}
              placeholder="https://api.example.com/v1"
              value={form.aiBaseUrl}
              onChange={(event) => state.editAddress({ aiBaseUrl: event.currentTarget.value })}
            />
            <span class="field-hint">{t.baseUrlHint}</span>
          </label>
        </>
      ) : null}

      <div class="field">
        <span class="field-label">{t.apiKey}</span>
        {existing && <div class="key-management">
          <p>
            {saved.endpointUnavailable ? optionsText().data.addressFailure : saved.keyLocked ? k.locked : saved.rememberApiKey ? k.open : t.session}
            {!changing && !saved.endpointUnavailable && <span class="field-hint key-destination">{t.keyDestination}</span>}
          </p>
          <div class="actions">
            {saved.endpointUnavailable&&saved.hasKey&&<Button onClick={()=>void state.manageKey("lock")}>{k.lock}</Button>}
            {!saved.endpointUnavailable&&saved.rememberApiKey && (saved.keyLocked ?
              <Button variant="primary" disabled={working} onClick={()=>void state.manageKey("unlock")}>{k.unlock}</Button> :
              <Button onClick={()=>void state.manageKey("lock")}>{k.lock}</Button>)}
            <Button disabled={working} onClick={()=>{setChanging(!changing);state.resetInput();}}>{changing ? optionsText().cancel : k.change}</Button>
            <Confirmable label={t.clearKey} question={t.clearKeyQuestion} confirmLabel={t.clearKeyConfirm}
              disabled={working} onConfirm={()=>void state.clearKey()} />
          </div>
          {saved.rememberApiKey && !saved.keyLocked && <details class="key-menu">
            <summary>{k.more}</summary>
            <div class="actions">
              <Button disabled={working || !capable} onClick={()=>void state.manageKey("rotate")}>{k.rotate}</Button>
              <Confirmable label={k.once} question={k.onceConfirm} confirmLabel={k.once}
                disabled={working} onConfirm={()=>void state.manageKey("session")} />
            </div>
          </details>}
        </div>}
        {enteringKey && <input class="input" id="aiApiKey" aria-label={t.apiKey} type="password" autocomplete="off"
          spellcheck={false} placeholder="sk-..." disabled={working} value={form.aiApiKey}
          onInput={(event)=>state.editKey(event.currentTarget.value)} />}
        <AiStatusLine state={state} at="key" />
        {enteringKey && !form.rememberApiKey && <span class="field-hint">{t.keyHint}{custom || form.presetId==="ollama" ? t.localKeyHint : null}</span>}
      </div>
      {(enteringKey || !saved.rememberApiKey) && (form.presetId!=="ollama" || form.aiApiKey || saved.hasKey) &&
        <div class="key-management">
          {capable && <label class="check">
            <input id="rememberApiKey" type="checkbox" checked={form.rememberApiKey} disabled={working}
              onChange={(event)=>void state.setRemember(event.currentTarget.checked)} />
            <span>{t.remember}</span>
          </label>}
          <span class="field-hint">
            {capable ? t.rememberHint : k.unavailable}
            {capable && form.rememberApiKey && <> {t.rememberDetails}</>}
          </span>
          <AiStatusLine state={state} at="remember" />
        </div>}

      <div class="field">
        <label class="field-label" for="aiModel">
          {t.model}
        </label>
        <div>
          <span class="field-row">
            <ModelField
              id="aiModel"
              models={state.models.value}
              value={form.aiModel}
              placeholder={t.modelPlaceholder}
              pickLabel={t.modelPick}
              onValue={(aiModel) => state.edit({ aiModel })}
            />
            <Button disabled={working} onClick={() => void state.fetchModels()}>
              {busy === "models" ? t.fetching : t.fetch}
            </Button>
          </span>
          <AiStatusLine state={state} at="model" />
        </div>
      </div>

      <details class="field" id="featureModels" open={hasFeatureModels}>
        <summary>{t.featureModels}</summary>
        <span class="field-hint">{t.featureHint}</span>
        {FEATURE_MODEL_SLOTS.map((slot) => (
          <div key={slot.id} class="feature-row">
            <label class="feature-label" for={`featureModel-${slot.id}`}>
              {slotLabel(slot.id, lang)}
            </label>
            <ModelField
              id={`featureModel-${slot.id}`}
              feature={slot.id}
              models={state.models.value}
              value={form.featureModels[slot.id] ?? ""}
              placeholder={form.aiModel || t.defaultModel}
              pickLabel={t.featurePick(slotLabel(slot.id, lang))}
              onValue={(model) => state.editFeatureModel(slot.id, model)}
            />
          </div>
        ))}
        {FEATURE_FRAME_EXPLAIN ? <ImageProbeButton state={state} /> : null}
      </details>

      <ConsentBox state={state} saved={saved} />

      <div class="actions">
        <Button variant="primary" disabled={working} onClick={() => void state.save()}>
          {busy === "save" ? t.saving : t.save}
        </Button>
        <Button disabled={working} onClick={() => void state.testConnection(false)}>
          {busy === "test" ? t.testing : t.test}
        </Button>
        {hasFeatureModels ? (
          <Button disabled={working} onClick={() => void state.testConnection(true)}>
            {t.testAll}
          </Button>
        ) : null}
      </div>
      <div class="connection-info">
        <p class="hint">{t.hostHint} <strong>{t.testHint}</strong></p>
        <AiStatusLine state={state} at="actions" />
      </div>

      <AdvancedBlock state={state} saved={saved} />
    </section>
  );
}
