// 几个页面共用的界面文案，英文这份。形状由简体那份（text-zh.ts）定，少一条、多一条或者函数签名不一样，类型检查就报错。
// 模块顶层只放字面量和函数。
import { plural } from "../../core/output-lang.ts";
import type { SharedText } from "./text-zh.ts";

export const SHARED_EN: SharedText = {
  close: "Close",
  back: "Back",
  serviceSaid: "What the service said",
  jumpTo: (time) => `Jump to ${time}`,

  modes: { label: "Mode", skim: "Skim", study: "Study" },

  chapters: {
    search: "Search all chapter titles and summaries",
    searchHint: "Find a chapter",
    found: (count, total) => `${count} of ${total} chapters`,
    empty: "No matching chapters",
    all: (count) => `All (${count})`,
    highlights: (count) => `Key (${count})`,
    original: "Video",
    footage: (time) => `${time} of video in key chapters`,
    digest: "Summaries",
    titles: "Titles only",
    label: "Chapters",
    key: "Key chapter",
    heading: (count, keyCount) => (keyCount > 0 ? `${plural(count, "chapter", "chapters")}, ${keyCount} key` : plural(count, "chapter", "chapters")),
    total: (time) => `${time} long`,
  },

  verdict: {
    why: "Why this rating?",
    criteria: {
      detail: ["Extra detail", "Little", "Examples", "Full process"],
      evidence: ["Support for claims", "Limited", "Partial", "Substantial"],
      density: ["Information density", "Low", "Moderate", "High"],
      spread: ["Worth revisiting", "One or two parts", "Several parts", "Throughout"],
    },
    evidenceNote: "Based on the material provided. Claims haven’t been independently verified.",
    stars: (stars: number, name: string) => `${stars} out of 5 stars, ${name}`,
    label: "Key takeaway",
    stale: "Based on old subtitles",
    incomplete: "Incomplete",
    basis: {
      transcript: "Based on the subtitles",
      "official-summary": "Based on Bilibili's official summary, without reading the subtitles",
      "title-description": "Based on the title and description",
      "legacy-unknown": "Basis unknown (older version)",
    },
  },

  activation: {
    protection:"Study data is encrypted automatically on this device. Anyone with access to this browser profile can still read it. Locking the API key only restricts model access.",
    intro: "Jianmu reads video details, subtitles and playback on enabled sites to help you study and check summaries. Subtitles and notes stay on this device. Only after separate consent will it send content to your chosen AI service as configured.",
    full: "What Jianmu reads, why and for how long",
    sections: { read: "What it reads", purpose: "What it's used for", store: "What's stored on this computer" },
    title: "See what Jianmu reads first",
    titleUpdated: "Jianmu needs to read something new",
    confirm: "Turn on Jianmu",
    confirmUpdated: "Keep using Jianmu",
    saving: "Turning on…",
    footnote: "Turning it on only reads and processes things on this computer. Sending anything to a model service needs your separate consent in settings.",
    showFull: "See the full notice",
  },

  stale: {
    title: "Jianmu needs to reload",
    impact: "Jianmu's files were updated, but the background is still running the old version, so this page can't be used yet. Your notes and overviews are kept when you reload. If you didn't tick “Encrypt and save with a passkey”, you'll need to enter the key again.",
    reload: "Reload Jianmu",
    note: "Open Jianmu pages will close. Just open them again.",
  },

  autoPaused: {
    reasons: {
      quota: "Out of API credit, so Summarise on open is paused.",
      key: "Summarise on open paused because your API key was rejected. Update the key, then select Resume in Settings.",
      "local-origin": "The local service refused the extension's requests, so Summarise on open is paused.",
    },
    resume: "Resume",
  },

  setup: {
    login: "Sign in to Bilibili and retry, or import subtitles. Neither requires an API key.",
    notice: {
      key: "Enter your API key again or save it with a passkey.",
      consent: "Subtitles work without setup. Overviews and Q&A need you to agree to the data notice in settings first",
      none: "Subtitles work without setup. Overviews and Q&A need an AI service set up first",
    },
    reason: {
      key: "Enter your API key again in settings first",
      consent: "Agree to the data notice in settings first",
      none: "Set up an AI service in settings first",
    },
    card: {
      key: "Enter your API key again or save it with a passkey.",
      consent: "To generate an overview, agree to the data notice in settings first.",
      none: "No AI service is set up yet. To generate an overview, add a provider and API key first.",
    },
    action: {
      key: "Re-enter API key",
      consent: "Review data notice",
      none: "Set up AI service",
    },
  },
};
