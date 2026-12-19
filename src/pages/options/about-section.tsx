// 设置页「关于」一节：装的是哪一版、哪一次构建，以及更新记录、源码、隐私政策和反馈问题的链接。不受构建开关控制，启用前后都有。
import { useEffect, useId, useRef, useState } from "preact/hooks";
import { BUILD_ID } from "../../shared/build-id.ts";
import { ISSUES_URL, PRIVACY_POLICY_URL, RELEASES_URL, SOURCE_URL } from "../../shared/names.ts";
import { IconButton } from "../shared/ui/button.tsx";
import { Icon } from "../shared/ui/icon.tsx";
import { optionsText } from "./text.ts";

export function AboutSection({ version }: { readonly version: string }) {
  const t = optionsText().about;
  const id = useId();
  const values = useRef<HTMLSpanElement>(null);
  const [copy, setCopy] = useState<"idle" | "busy" | "done" | "failed">("idle");
  useEffect(() => {
    if (copy !== "done") return;
    const timer = window.setTimeout(() => setCopy("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [copy]);

  async function copyVersion() {
    if (copy === "busy") return;
    const active = document.activeElement;
    setCopy("busy");
    try {
      // 只复制包内的两个公开字段，不读剪贴板、用户设置或页面内容。
      await navigator.clipboard.writeText(`${version} (${BUILD_ID})`);
      setCopy("done");
    } catch {
      if (values.current && document.activeElement === active) window.getSelection()?.selectAllChildren(values.current);
      setCopy("failed");
    }
  }
  return (
    <section class="card" id="about" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      <dl class="about-facts">
        <dt>{t.version}</dt>
        <dd>
          <span ref={values} class="about-values">
            <span id="aboutVersion">{version}</span>{" "}
            <span class="about-build" id="aboutBuild">{BUILD_ID}</span>
          </span>
          <IconButton icon={copy === "done" ? "check" : "copy"} label={t.copy} onClick={() => void copyVersion()} />
        </dd>
      </dl>
      <p role="status" class={copy === "failed" ? "hint" : "sr-only"}>
        {copy === "failed" ? t.failed : copy === "done" ? t.copied : ""}
      </p>
      <p class="about-links">
        <a id="aboutReleases" href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
          {t.releases}
          <Icon name="external" size={14} />
        </a>
        <a id="aboutSource" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">
          {t.source}
          <Icon name="external" size={14} />
        </a>
        <a id="aboutPrivacy" href={PRIVACY_POLICY_URL} target="_blank" rel="noopener noreferrer">
          {t.privacy}
          <Icon name="external" size={14} />
        </a>
        <a id="aboutIssues" href={ISSUES_URL} target="_blank" rel="noopener noreferrer">
          {t.issues}
          <Icon name="external" size={14} />
        </a>
      </p>
    </section>
  );
}
