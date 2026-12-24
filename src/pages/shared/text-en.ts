// 几个页面共用的界面文案，英文这份。形状由简体那份（text-zh.ts）定，少一条、多一条或者函数签名不一样，类型检查就报错。
// 模块顶层只放字面量和函数。
import { plural } from "../../core/output-lang.ts";
import type { SharedText } from "./text-zh.ts";

export const SHARED_EN: SharedText = {
  close: "Close",
  back: "Back",
  serviceSaid: "Message from the service",
  jumpTo: (time) => `Jump to ${time}`,

  modes: { label: "Mode", skim: "Skim", study: "Study" },

  chapters: {
    search: "Search all chapter titles and summaries",
    searchHint: "Find a chapter",
    found: (count, total) => `${count} of ${total} chapters`,
    empty: "No matching chapters",
    all: (count) => `All (${count})`,
    highlights: (count) => `Key (${count})`,
    watchTime: (minutes, seconds) => minutes === 0 ? `${seconds}s total` : seconds === 0 ? `${minutes}m total` : `${minutes}m ${seconds}s total`,
    footage: (time) => `Key chapters cover ${time} of the video`,
    digest: "Summaries",
    titles: "Titles only",
    label: "Chapters",
    key: "Key chapter",
    heading: (count, keyCount) => (keyCount > 0 && keyCount < count ? `${plural(count, "chapter", "chapters")}, ${keyCount} highlighted` : plural(count, "chapter", "chapters")),
    total: (time) => `${time} long`,
  },

  verdict: {
    rewatch: "Rewatch value",
    why: "Why this rating?",
    criteria: {
      detail: ["Extra detail", "Little", "Examples", "Full process"],
      evidence: ["Support for claims", "Limited", "Partial", "Substantial"],
      density: ["Information density", "Low", "Moderate", "High"],
      spread: ["Worth revisiting", "One or two parts", "Several parts", "Throughout"],
    },
    evidenceNote: "Based on the material provided. Claims haven’t been independently verified.",
    stars: (stars: number, name: string) => `Rewatch value: ${stars} out of 5 stars, ${name}`,
    label: "Key takeaway",
    stale: "Based on old subtitles",
    incomplete: "Incomplete",
    basis: {
      transcript: "Based on the subtitles",
      "official-summary": "Based on Bilibili’s official summary, without reading the full subtitles",
      "title-description": "Based on the title and description",
      "legacy-unknown": "Source unknown (older version)",
    },
  },

  activation: {
    protection:"Jianmu encrypts your study data on this device. You don’t need a separate password. Anyone who can use this browser profile can still read that data. Locking your API key only limits access to the model service.",
    intro: "On sites you enable, Jianmu reads video details, subtitles and playback status so you can check summaries against the original video. YouTube requires separate permission.",
    full: "What Jianmu reads, why, and how long it's kept",
    sections: { read: "What it reads", purpose: "What it's used for", store: "What's stored on this computer" },
    title: "What Jianmu reads",
    titleUpdated: "What else Jianmu needs to read",
    confirm: "Turn on Jianmu",
    confirmUpdated: "Keep using Jianmu",
    saving: "Turning on…",
    footnote: "Enabling Jianmu allows it to read data from video sites. Sending content to a model service requires separate consent.",
    showFull: "See the full notice",
  },

  stale: {
    title: "Jianmu needs to reload",
    impact: "This page needs the new version of Jianmu, but the old version is still running. Reloading Jianmu keeps your notes and overviews. If you didn’t select “Encrypt and save with a passkey”, you’ll need to enter your API key again.",
    reload: "Reload Jianmu",
    note: "Reloading closes any open Jianmu pages. You can reopen them afterwards.",
  },

  autoPaused: {
    reasons: {
      quota: "No API credit left. Summarise on open is paused.",
      key: "Automatic summaries paused. Your API key was rejected. Update it, then select “Resume”.",
      "local-origin": "Your local service refused access. Summarise on open is paused.",
    },
    resume: "Resume",
  },

  setup: {
    login: "Sign in to Bilibili and retry, or import subtitles. No API key needed.",
    notice: {
      key: "Re-enter your API key. You can save it with a passkey.",
      consent: "Read subtitles now. Accept the data notice for overviews and Q&A.",
      none: "Subtitles don’t need AI. Set it up for overviews and Q&A.",
    },
    reason: {
      key: "Enter your API key again in settings first",
      consent: "Agree to the data notice in settings first",
      none: "Set up an AI service in settings first",
    },
    card: {
      key: "Your API key was cleared. Enter it again. To keep it for next time, select “Encrypt and save with a passkey”.",
      consent: "To generate an overview, agree to the data notice in settings first.",
      none: "To generate an overview, set up an AI service in settings.",
    },
    action: {
      key: "Re-enter API key",
      consent: "Review data notice",
      none: "Set up AI service",
    },
  },
};
