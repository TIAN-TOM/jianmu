<h1 align="center">Jianmu</h1>

<p align="center"><strong>Make long videos short.</strong><br>A Chrome extension for Bilibili and YouTube™</p>

<p align="center">
  <a href="https://github.com/TIAN-TOM/jianmu/actions/workflows/ci.yml"><img alt="Checks on main" src="https://github.com/TIAN-TOM/jianmu/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Requires Chrome 116 or later" src="https://img.shields.io/badge/Chrome-116%2B-4285F4?logo=googlechrome&amp;logoColor=white">
</p>

<p align="center"><a href="README.md">简体中文</a> · <a href="#install-and-update">Install</a> · <a href=".github/SUPPORT.md#jianmu-help">Help</a> · <a href="#privacy-and-costs">Privacy</a> · <a href="#contributing">Contribute</a></p>

You have a 52-minute lecture and one question. How did the speaker cut a database query from three seconds to 20 milliseconds? Read the main finding in Jianmu, open the relevant chapter and check the subtitles. If a step is missing, ask a question and follow the timestamp back to the video.

![Choosing 30 seconds in Jianmu brings up the takeaway and two of nine chapters, an estimated 26-second read.](.github/assets/skim-en.png)

<details>
<summary>Watch the 20-second walkthrough</summary>

![Switch from 30 sec to Full, select Key and open the chapter on composite indexes. In Study, ask why the date column comes last and follow the 18:41 citation back to the video.](.github/assets/demo-en.gif)

The right side shows a recording of Jianmu’s side panel. The lecture, channel, subtitles and answers are fictional examples. Both walkthroughs keep the original Chinese subtitles so you can check the quotes.

The yellow sections show where the key chapters fall in the video. Reading time is an estimate based on the text. The 18 minutes and 13 seconds refer to the combined running time of the key chapters.

</details>

> [!NOTE]
> Download the extension from [Releases](https://github.com/TIAN-TOM/jianmu/releases/latest) and follow the [installation steps](#install-and-update). This page describes the `main` branch and may include unreleased features. Check your installed version in **Settings → About**.

## Getting started

| Task | Where to start |
| --- | --- |
| Try it without a key | [Sign in to Bilibili or grant access to YouTube](#platform-access), then open a video with subtitles. Choose **Study** in the side panel. On YouTube, select **Read subtitles**. Select a timestamp to jump to that line in the video. Highlight a passage and use the button next to the selection to save it as a note. |
| Get the gist | Open the side panel, choose **Skim** and select **Generate overview**. Read the main finding, then choose **Summaries** to read through the chapters. |
| Read to a time limit | In **Skim**, choose **30 sec** for the answer and up to two supporting points, **3 min** for a breakdown by topic or **10 min** to follow the video in order and check excerpts. **Full** restores the chapter list. |
| Pick a section | Choose **Key** to read the highlights. **Key (3) · Video 18:13** means those three chapters run for 18 minutes and 13 seconds in the video. The time is hidden if the list is incomplete or chapter boundaries are unclear. Select a timestamp to jump to the video or a chapter title to check the transcript. |
| Find a chapter | In overviews with seven or more chapters, use the magnifying glass to search titles and summaries. When there’s room, the toolbar stays in view as you read. Press Esc to return to your previous view. |
| Find a passage | In **Study**, press `/` to search subtitles. Use `Enter` for the next matching segment and `Shift+Enter` for the previous one. Searching leaves playback alone. Select a timestamp to seek or **Back to current line** to clear the search and follow playback. |
| Keep a quote | Highlight a passage. Choose **Save excerpt** to keep it in your notes or **Copy with link** to paste the quote and timestamped video link into Markdown. Both work without an API key. Choose **Explain with AI** to ask your model about the passage. |
| Find your place | The card beside the player scrolls to the current chapter and highlights it. When you browse elsewhere in a long list, the current title and number stay at the bottom. Select them to find your place without seeking. |
| Translate or explain | **Explain this frame** sends the current frame and nearby subtitles to a model that can read images. You can also compare translations with the original or tidy punctuation and obvious transcription errors. |
| Work in batches | **Generate all in this window** handles videos in the current window. In **Watch Later overview**, read Bilibili’s official summaries without using your API quota. You can then confirm a paid request for key takeaways. Choose **Recommended first** to sort rated videos on this device. Filters and exports keep the original model ratings. The order on Bilibili stays the same. |

From the one-hour mark, timestamps show hours, minutes and seconds. To find a note you saved at `3:58:00`, search for either `3:58:00` or `238:00`.

Jianmu uses the title and chapter headings to organise the three-minute view. Tutorials highlight steps and troubleshooting, interviews separate views from disagreements, and news reports flag uncertain claims. Lessons, reviews and documentaries have their own sections too. Ambiguous videos keep the general layout. Existing overviews use local data. New overviews use the same requests with a short instruction tailored to the material. Check important claims against the video.

Reading time is an estimate based on about 200 English words or 300 Chinese characters a minute. It excludes playback and any transcript you open. Short summaries stay short, and a long takeaway stays intact even if it runs over the target. Switching uses the overview and subtitles already on your device. Search and exports still cover the full chapter list.

[Compare the three views](.github/assets/reading-depth-en.png). The 10-minute view uses existing overview quotes first. For chapters without a suitable quote, it can show a related transcript segment if the outline is complete and the subtitle version matches. A match in wording alone does not verify a claim.

For very long videos, Jianmu keeps up to 500 chapters and 250 quotes on this device. The takeaway draws on up to 100 chapters and 50 quotes. For longer lists, Jianmu keeps the first and last entries, gives priority to explicit corrections and conditions, and samples the rest across the video. The card, side panel and exported study notes flag material that may be incomplete.

Jianmu checks percentages and durations in the takeaway against figures of the same kind in the chapters and quotes. It can compare seconds with milliseconds, for example. If a figure doesn’t match, you’ll see a reminder to check the video. This runs on your device. A matching number alone can’t tell you whether it refers to the right thing.

### What the stars mean

A key chapter might explain the result, show the steps or spell out a limitation. A tutorial can earn two stars and still have a key chapter if its summary covers all three steps clearly. If no chapters stand out, you can read all the summaries. Updating Jianmu leaves existing overviews and their key chapters intact.

The player card puts the finding and a practical detail first. Collapse it to see the current chapter number and title. Exported study notes start with the takeaway, highlights and timestamps. The advice on what to revisit comes last.

**After reading the overview, what would you gain by watching the video?** Open the rating to see what the footage adds, what evidence it contains, how much information it covers and where the useful parts are. Jianmu leaves the video unrated when the material is insufficient. Check important claims against the original sources.

You can give a video one to five stars on the card or in the side panel. Jianmu uses ratings you gave other videos from the same channel or in a recognised genre to adjust your recommendation on this device. The adjustment is capped at one star in either direction. The original model score stays visible. Change or remove a rating at any time. Under **Skim and Study** in Settings, open **How ratings affect recommendations** to see the estimated effect of each genre and the number of channels Jianmu can match. You can also clear all your ratings there.

<details>
<summary>See the player card, a personal rating and an answer with citations</summary>

Select an image to see it at full size. The card shows chapter four of nine. The viewer has given the lecture five stars and the model has given it four.

<p align="center"><img src=".github/assets/card-en.png" width="360" alt="The player card highlights the chapter starting at 17:48 and shows 4/9 below the list."></p>
<p align="center">
  <img src=".github/assets/rating-en.png" width="48%" alt="The viewer’s five stars and the model’s four stars appear separately.">
  <img src=".github/assets/study-qa-en.png" width="48%" alt="The answer links to two timestamps and quotes the original Chinese subtitles.">
</p>

</details>

## Install and update

Jianmu uses the Chrome side panel and requires Chrome 116 or later. You don’t need a Jianmu account.

Version 0.1.0 was tested by hand on real video pages in Chrome 159 on macOS 27.

### Install

1. Under **Assets** on the [release page](https://github.com/TIAN-TOM/jianmu/releases/latest), select `jianmu-<version>.zip` and its matching `.sha256` file. [Verify the package](.github/SUPPORT.md#verify-the-package) before installing. Skip **Source code (zip)**. It can download with the same filename, but Chrome can’t load it directly.
2. Unzip the package into a folder you’ll keep, with `manifest.json` at the top level.
3. Open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked** and choose that folder. See [Chrome’s installation guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked).
4. Open Jianmu from Chrome’s Extensions menu. Read the notice, scroll down if needed and select **Turn on Jianmu**. You can pin the icon to your toolbar. Right-click it to open Watch Later or manage the player card.
5. You can read subtitles, save excerpts and rate videos without a model. For overviews and answers, choose a service and model in Settings, enter an API key if required, review the data notice, give consent and save.

<details>
<summary>Package it from source</summary>

You’ll need Git, Node.js 24.12 or later, npm 11.10 or later and the `zip` command. Run these commands in a terminal, then look in `dist/` for `jianmu-<version>.zip` and its matching `.sha256` file and continue from step 2 above.

```bash
git clone https://github.com/TIAN-TOM/jianmu.git
cd jianmu
npm ci
npm run package
```

</details>

### Platform access

**Bilibili** requires you to sign in to read platform subtitles, official summaries and Watch Later. When you’re signed out, Jianmu reads basic video details such as the title and duration. It skips content identified as paid or exclusive to supporters. It doesn’t download audio or video.

**YouTube** requires separate access. Choose **Turn on for YouTube** in the side panel or Settings and grant access. Using **Read subtitles** leaves the transcript panel open. When generating an overview, Jianmu only closes a panel it opened from the description for that task. If there’s no transcript, it tries subtitles already loaded by the player. It may turn captions on briefly and then restore your setting. It doesn’t fetch subtitle files directly from YouTube. If subtitles are missing, you can import your own SRT or VTT file.

### Update without losing your data

**Before updating from 0.1.0, make sure you can retrieve or replace your API key.** Version 0.1.1 removes the old unencrypted copy. Backups exclude keys. Enter your key again after the update.

Export a backup first and keep the original subtitle files separately. Version 0.1.1 encrypts study material automatically and checks the migration on the next browser startup. Check its status in Settings. If verification fails, keep your profile and avoid downgrading, uninstalling or clearing data. Chrome can decrypt the records automatically, so anyone with access to the full profile may still read them. Exported JSON, Markdown and subtitle files are unencrypted.

Copy the new package contents over the existing files in the same folder. **Keep the extension installed.** Removing it deletes local data. Jianmu reloads when it detects the new files, waiting for any generation, export, restore or data clearing to finish. Reopen the side panel afterwards. Enter your session key again or unlock your encrypted key.

Jianmu doesn’t check for updates. To receive notifications, select **Watch → Custom → Releases** on GitHub.

## Privacy and costs

Jianmu has no developer-operated server. Your browser stores your notes, overviews, Q&A history, settings and caches locally. Your last 500 video ratings stay on this device and are never uploaded or included in backups. Clearing the cache keeps your ratings. Clearing all data removes them. Read the [privacy policy](PRIVACY.md#english) for details.

- You give separate consent before using a model. Depending on the feature, Jianmu sends your chosen service the subtitles, video details, questions, relevant official summaries or a frame you ask it to explain. The extension uses that frame once and doesn’t save it. Bring your own API key for cloud services and pay the provider directly. Leave the key blank for a local service that doesn’t require one.
- The default is session-only storage. **If you ask version 0.1.0 to remember your key, it stores an unencrypted copy on this device.** In 0.1.1, choose “Encrypt and save with a passkey” on supported devices to unlock after restarting Chrome. Your provider may sync the passkey. If you lose it, enter your API key again. Unlocking or re-entering a key skips videos already open.
- **Summarise on open** is off by default. Once enabled, it queues videos above your duration threshold, including background tabs and YouTube videos you’ve granted access to. The threshold starts at ten minutes. The service receives the subtitles, title, duration, creator or channel name and description. Opening more tabs can use more of your quota.
- Translation is manual. Once started, translation and subtitle tidying continue in the background after you close the side panel. They use your quota until they finish or you stop them.

<details>
<summary>Interface language, model output and translation direction</summary>

In **Settings → Appearance**, choose English, Simplified Chinese or Traditional Chinese. The default follows your browser. Chinese locales for Taiwan, Hong Kong and Macao use Traditional Chinese with Taiwanese wording. Other Chinese locales use Simplified Chinese. Other languages default to English. Existing results keep their language until you regenerate them.

With English selected, English subtitles translate into Simplified Chinese and other languages into English. With either Chinese option selected, Chinese subtitles translate into English and other languages into the selected form of Chinese.

</details>

## Contributing

Run `npm run quality` for the offline summary evaluation. It checks coverage, annotated errors, reading efficiency, video categories and request usage. See the [evaluation guide in Chinese](tests/quality/README.md).

Run `npm run check` for type checks, unit tests, the build and public repository checks. Browser tests use fictional videos and local fixtures. See the [contribution guide](.github/CONTRIBUTING.md#contributing-to-jianmu) for changes and bug reports. Please report security issues privately using the [security policy](SECURITY.md#security-policy).

Jianmu uses TypeScript and Preact. Site adapters read the video and subtitles. Both platforms share the overview, Q&A and task logic. Each video and part has its own identifier. Subtitle fingerprints help detect when the source of a result changes. Activation, website access and consent to send data to a model are separate checks. The [architecture notes](notes/architecture.md) explain the trade-offs in Chinese.

[Product requirements](notes/product-prd.md) · [Manual checks](notes/manual-checklist.md) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/TIAN-TOM/jianmu/issues/new/choose)

## Licence and acknowledgements

Jianmu uses the [MIT licence](LICENSE).

YouTube is a trademark of Google LLC. 哔哩哔哩 and bilibili are trademarks of their respective owners. Jianmu is an independent project with no affiliation to, authorisation from or endorsement by Google, YouTube or Bilibili.

Jianmu started from [Digest for Bilibili](https://github.com/biuworks/bilibili-digest), which in turn builds on [youtube-digest](https://github.com/zarazhangrui/youtube-digest).
