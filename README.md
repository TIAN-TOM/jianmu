<h1 align="center">简幕</h1>

<p align="center"><strong>用更短的时间，看懂长视频。</strong><br>适用于哔哩哔哩和 YouTube™ 的 Chrome 扩展</p>

<p align="center">
  <a href="https://github.com/TIAN-TOM/jianmu/actions/workflows/ci.yml"><img alt="主线检查" src="https://github.com/TIAN-TOM/jianmu/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT 许可" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="需要 Chrome 116 或更新版本" src="https://img.shields.io/badge/Chrome-116%2B-4285F4?logo=googlechrome&amp;logoColor=white">
</p>

<p align="center"><a href="README.en.md">English</a> · <a href="#安装和更新">安装和更新</a> · <a href="#隐私和费用">隐私和费用</a> · <a href="#参与开发">参与开发</a></p>

一堂课有 52 分 40 秒，你想知道讲者怎么把一次查询从 3 秒缩短到 20 毫秒。在简幕里先读结论和章节摘要，点开关键步骤看字幕。有疑问就直接提问，沿着回答里的时间点回到原片。

![简幕速读示例。9 章公开课中，3 章重点片段共 18 分 13 秒。右边的侧边栏列出每章的时间和摘要。](.github/assets/skim.png)

<details>
<summary>展开看 18 秒操作演示</summary>

![切到重点，展开联合索引一章，提问为什么把时间列放在最后，再点引用回到原片的 18 分 41 秒。](.github/assets/demo-zh.gif)

演示用的是简幕的实际界面，课程、频道、字幕和回答均为自造样例。黄色区段表示重点章节在原片中的位置。合计时长指这些片段的播放时间。

</details>

> [!NOTE]
> 首个版本尚未发布。现在可以[从源码安装](#安装和更新)。正式安装包会放在 [Releases](https://github.com/TIAN-TOM/jianmu/releases)，首发范围以[产品需求说明](notes/product-prd.md)为准。

## 怎么用

| 使用场景 | 怎么操作 |
| --- | --- |
| 读懂全片 | 打开侧边栏，选「速读」并点「生成概览」。先看结论和具体收获，再点「连读摘要」通读各章。 |
| 只看重点 | 目录里有「重点」时，点它就能只读重点摘要。时间边界明确时会显示合计时长。点时间跳转，点章节名核对原文。 |
| 边听边查 | 在「精读」里跟着播放看字幕。可以搜索、划词解释、提问，或保存带时间点的笔记。简幕会校验引用，证据不足时如实说明。 |
| 跟随播放 | 播放页右侧的卡片会跟着进度高亮当前章。手动翻动长目录后，点下方的章序回到当前章，播放位置不变。 |
| 看图和翻译 | 点「解释当前画面」将当前帧和相邻字幕交给支持图片的模型。也可以翻译字幕、对照原文，或给自动字幕补标点、校正明显的同音错字。 |
| 批量处理 | 「本窗口全部生成」按批次处理当前窗口中的视频。B 站稍后再看支持读取官方材料、按星级分组和导出，原列表保持不变。 |

超长视频在本机最多保留 500 章和 250 条金句。写结论时，简幕会沿着时间线选取最多 100 章和 50 条金句，保留首尾。卡片、侧边栏和学习稿都会提醒你哪些材料可能不完整。

### 星级怎么读

星级说明**读过摘要以后，回看原片还能得到什么**。展开「评分依据」查看原片补充的细节、论据支撑、信息密度和有用内容的分布。材料不足时会标出来。模型的判断不能代替事实核查。

你可以在卡片或侧边栏给视频打 1 至 5 星。简幕只参考你主动评过的其他视频，按可识别的类型和频道在本机调整推荐分，最多加减 1 星。模型原分保留。你可以改分或撤销。在设置的「速读和精读」里，展开「评分如何影响推荐」可以查看各类型的影响和可匹配的频道数，也可以单独清空个人评分。

<details>
<summary>查看播放页卡片、个人评分和引用问答的截图</summary>

点开图片可看原图。示例中播放器到了第 4 章。手动打的 5 星和模型给出的 4 星分开显示。

<p align="center"><img src=".github/assets/card.png" width="360" alt="播放页卡片高亮 17 分 48 秒开始的章节，章序显示 4/9。"></p>
<p align="center">
  <img src=".github/assets/rating.png" width="48%" alt="侧边栏里，用户给公开课打了 5 星，原有的 4 星观看建议仍然可见。">
  <img src=".github/assets/study-qa.png" width="48%" alt="问答抽屉提供带时间点的回答和两条可跳转的字幕原文。">
</p>

</details>

## 安装和更新

简幕使用 Chrome 的侧边栏，需要 Chrome 116 或更新版本。无需注册简幕账号。

实机验证过的 Chrome 版本会在首发前列出。<!-- 待定：实机验证过的 Chrome 版本 -->

### 现在从源码安装

准备好 Git、Node.js 24.12 或更高版本、npm 11.10 或更高版本，以及 `zip` 命令。在终端运行下面四行命令。

```bash
git clone https://github.com/TIAN-TOM/jianmu.git
cd jianmu
npm ci
npm run package
```

在 `dist/` 中找到 `jianmu-<版本>.zip` 和同名的 `.sha256` 文件。首发后，也可以从 [Releases](https://github.com/TIAN-TOM/jianmu/releases) 直接下载这两个文件。使用 macOS 时，在这两个文件所在的目录运行 `shasum -a 256 -c jianmu-*.zip.sha256`，确认文件名后面显示 `OK`。

1. 确认校验通过后，将 zip 解压到固定文件夹，确保 `manifest.json` 就在这个文件夹的第一层。
2. 打开 `chrome://extensions`，开启「开发者模式」，选择「加载已解压的扩展程序」并选中该文件夹。可参照 [Chrome 安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world?hl=zh-cn#load-unpacked)。
3. 从 Chrome 扩展菜单打开简幕，看完说明后点「启用简幕」。可以把图标固定在工具栏上，右键打开稍后再看或管理播放页卡片。
4. 先试试读取字幕、记笔记或给视频评分。要生成概览和回答，在设置中选择服务商和模型，填入自己的 API 密钥，阅读并同意数据说明，然后保存。

### 两个平台有什么区别

**B 站**需要登录后才能读取平台字幕、官方总结和稍后再看。未登录时只读标题、时长等视频信息。简幕不下载音视频，确认是付费或充电专属内容时会跳过。

**YouTube** 需要先在侧边栏或设置里点「在 YouTube 上启用」并授权。手动点「读取字幕」后，文字稿面板会保持打开。生成概览时，简幕只收起自己为这次任务从简介打开的面板。没有文字稿时，简幕尝试读取播放器已加载的字幕，必要时短暂打开字幕并恢复原来的开关状态。简幕不自行向 YouTube 请求字幕文件。字幕缺失时也可以导入自己的 SRT 或 VTT 文件。

### 更新时保留数据

用新包的内容覆盖原来的文件夹，保留原路径。**请勿先移除扩展**，移除会删除本机数据。简幕检测到新版文件后会自动重载。生成、导出、恢复备份或清除数据还在进行时，会等操作结束。重载后重新打开侧边栏，未选择记住的 API 密钥需要重填。

简幕不主动检查新版本。可在本仓库的 **Watch → Custom** 中勾选 **Releases** 接收通知。

## 隐私和费用

简幕没有开发者服务器。浏览器在本机保存笔记、概览、问答、设置和缓存。个人评分只保留最近 500 个视频，不上传、不进备份。清除缓存会保留评分，清除全部数据会删除评分。详见[隐私政策](PRIVACY.md)。

- 使用模型前需另行同意数据说明。按使用的功能，简幕会将字幕、视频资料、问题、相关官方总结或主动选择解释的画面发给你指定的服务。画面只用一次，不保存。云端服务需自备 API 密钥，费用由你和服务商结算。无需密钥的本机服务可以留空。
- 密钥默认只保留到本次会话结束。选「在这台电脑上记住密钥」会在本机保存未加密的副本，请避免在共用电脑上启用。
- 「打开就出结论」默认关闭。开启后，超过设定时长的视频会自动排队，包括后台标签页和启用后可访问的 YouTube 视频。默认门槛为 10 分钟。字幕、标题、时长、UP 主或频道名、简介会发给所选服务。标签页越多，可能使用的额度越多。
- 外语字幕不会自动翻译。手动开始翻译或整理后，即使关掉侧边栏，任务也会在后台使用额度，直到完成或手动停止。

<details>
<summary>界面语言、输出语言和翻译方向</summary>

在设置的「外观」里选择简体中文、繁體中文或 English。默认跟随浏览器。台湾、香港、澳门的中文界面使用繁体，其他中文界面使用简体，其余使用英文。繁体采用台湾用词。切换语言会保留已有结果，重新生成才会换语言。

界面选中文时，中文字幕译成英文，其他语言译成所选中文。界面选英文时，英文字幕译成简体中文，其他语言译成英文。

</details>

## 参与开发

`npm run check` 会跑类型检查、单元测试、构建和公开仓库检查。浏览器测试使用自造内容。[贡献说明](.github/CONTRIBUTING.md)介绍如何提交改动和反馈问题。安全问题请按[安全策略](SECURITY.md)私下报告。

简幕用 TypeScript 和 Preact 实现。站点适配层负责读取视频与字幕，两个站点共用概览、问答和任务管理。视频与分 P 有独立标识，字幕指纹用来判断引用的资料是否已经变化。启用确认、网站授权和向模型发送数据的同意分别检查。更多取舍见[架构设计](notes/architecture.md)。

[产品需求](notes/product-prd.md) · [手动验收](notes/manual-checklist.md) · [更新记录](CHANGELOG.md) · [反馈问题](https://github.com/TIAN-TOM/jianmu/issues/new/choose)

## 许可和致谢

简幕采用 [MIT 许可](LICENSE)。

YouTube 是 Google LLC 的商标。哔哩哔哩和 bilibili 是其权利人的商标。简幕是个人开发的独立工具，与 Google、YouTube 和哔哩哔哩没有关联，也没有获得它们的授权或认可。

简幕起步于 [Digest for Bilibili](https://github.com/biuworks/bilibili-digest)，它又源自 [youtube-digest](https://github.com/zarazhangrui/youtube-digest)。
