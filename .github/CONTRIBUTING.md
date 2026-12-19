# 参与简幕

[English](#contributing-to-jianmu)

简幕是一个人业余维护的项目。会尽量回复 issue 和 PR，但不保证时间。参与讨论前，请阅读[社区行为准则](CODE_OF_CONDUCT.md)。

## 报问题、提建议

- 安装、字幕和升级遇到问题时，可以先看[常见问题](SUPPORT.md)。
- 用 [issue 表单](https://github.com/TIAN-TOM/jianmu/issues/new/choose)提交问题或建议。
- 报错时可以在简幕设置的「关于」里复制版本和构建号。同一版本的不同构建可能表现不同。
- 安全问题请通过[私密漏洞报告](https://github.com/TIAN-TOM/jianmu/security/advisories/new)提交。报告范围和所需信息见[安全策略](../SECURITY.md)。
- 公开内容和截图请隐去密钥、Cookie、账号信息和私人内容。需要举例时，请用自造数据或公开样例。

## 改代码

1. 先开 issue 说清想改什么、为什么，等回复再动手，免得做了用不上。拼写和文档错误可以直接开 PR。
2. 公开文字里只说明平台接口能做什么。测试样例请自己造。真实字幕、账户资料和备份留在本机。
3. 每个 PR 只改一件事，使用功能分支。新增或升级依赖时，在 PR 说明里写明依赖和用途。提交标题用 Conventional Commits，英文类型后接中文动宾短语，例如 `fix(字幕): 修正长视频的时间显示`。末尾不加句号。见[提交检查](../scripts/check-commits.mjs)。
4. 准备好 Git、Node.js 24.12 或更高版本、npm 11.10 或更高版本。完整的打包检查还需要 `zip` 和 `unzip`。提交前在仓库根目录运行以下检查。

   ```bash
   npm ci
   npm run check
   ```

5. 改了界面，在 PR 里附上前后截图。维护者在 CI 通过后 squash 合并，代码改动还要先处理第一轮自动审查意见。

### 按改动选择测试

`npm run check` 不启动浏览器。下列测试可按需单独运行，和 [CI](workflows/ci.yml) 一样用自造样例，无需视频账号或 API 密钥。

| 改了哪里 | 运行什么 |
| --- | --- |
| 摘要取材或速读排序 | `npm run quality` 会按组汇总覆盖率和模拟用量，详见[评测说明](../tests/quality/README.md)。 |
| 侧边栏、播放页卡片、设置或稍后再看 | `npm run test:pages` 会把结果写入 `e2e/artifacts/pages-report.json`。 |
| 打包或站点交互 | `npm run test:e2e` 验证发行包的主流程。`npm run test:e2e:youtube` 用日用构建验证 YouTube。 |

后两项需要 `openssl`，并把环境变量 `CHROME_PATH` 设为 [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) 的可执行文件路径。测试会创建临时浏览器资料，在本机模拟视频站点和模型服务。

浏览器测试会改写 `build/`，请依次运行。手动查看改动时，先运行 `npm run build`，再用单独的 Chrome 个人资料[加载](../README.md#安装) `build/` 文件夹。要打发行包时运行 `npm run package`。

提交的代码按本仓库的 [MIT 许可](../LICENSE)发布。

---

# Contributing to Jianmu

Jianmu is maintained by one person in their spare time. Issues and pull requests get a reply when time allows, with no set turnaround. Please read the [code of conduct](CODE_OF_CONDUCT.md#jianmu-code-of-conduct) before joining a discussion.

## Reporting problems and asking for features

- For help with installation, subtitles or updates, see [Jianmu help](SUPPORT.md#jianmu-help).
- Use the [issue forms](https://github.com/TIAN-TOM/jianmu/issues/new/choose) to report a bug, request a feature or ask a question.
- For bug reports, copy the version and build ID from **Settings → About**. Builds with the same version number can behave differently.
- For security issues, submit a [private vulnerability report](https://github.com/TIAN-TOM/jianmu/security/advisories/new). See the [security policy](../SECURITY.md#security-policy) for scope and what to include.
- Remove credentials, cookies, account details and private content from text and screenshots. Use synthetic data or public examples.

## Changing the code

1. Open an issue first to say what you want to change and why, and wait for a reply before starting, so the work doesn't go to waste. Typo and documentation fixes can go straight to a pull request.
2. Describe platform interfaces by what they do. Use synthetic test data and keep real subtitles, account data and backups on your machine.
3. Use a feature branch for each change. Explain any new or upgraded dependency in the pull request. Follow Conventional Commits with an English type and a Chinese verb phrase, for example `fix(字幕): 修正长视频的时间显示`. Leave off the final full stop. See the [commit check](../scripts/check-commits.mjs).
4. You’ll need Git, Node.js 24.12 or later and npm 11.10 or later. Install `zip` and `unzip` for the full packaging checks. Run these checks from the repository root before committing.

   ```bash
   npm ci
   npm run check
   ```

5. Include before and after screenshots for visible changes. The maintainer squash-merges once CI passes and, for code changes, the first round of automated review is resolved.

### Choosing a test

`npm run check` runs without a browser. You can also run the tests relevant to your change. Like [CI](workflows/ci.yml), they use sample data and need no video account or API key.

| What changed | What to run |
| --- | --- |
| Summary coverage or chapter selection | `npm run quality` reports coverage and simulated usage by sample group. See the [evaluation guide in Chinese](../tests/quality/README.md). |
| Side panel, player card, settings or Watch Later | `npm run test:pages` writes the results to `e2e/artifacts/pages-report.json`. |
| Packaging or site interactions | `npm run test:e2e` checks the main flow in the release package. `npm run test:e2e:youtube` checks YouTube in the daily build. |

For the browser tests in the last two rows, install `openssl` and set `CHROME_PATH` to the [Chrome for Testing](https://googlechromelabs.github.io/chrome-for-testing/) executable. The tests create a temporary profile and use local stand-ins for the video sites and model services.

Run the browser tests one at a time because each rewrites `build/`. To try your changes, run `npm run build` and [load the unpacked extension](../README.en.md#install) from `build/` in a separate Chrome profile. Run `npm run package` for a release package.

Contributions are released under the repository's [MIT licence](../LICENSE).
