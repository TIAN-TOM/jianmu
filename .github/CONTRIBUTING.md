# 参与简幕

[English](#contributing-to-jianmu)

简幕是一个人业余维护的项目。会尽量回复 issue 和 PR，但不保证时间。

## 报问题、提建议

- 用 [issue 表单](https://github.com/TIAN-TOM/jianmu/issues/new/choose)提交问题或建议。
- 报错时可以在简幕设置的「关于」里复制版本和构建号。同一版本的不同构建可能表现不同。
- 安全问题请通过[私密漏洞报告](https://github.com/TIAN-TOM/jianmu/security/advisories/new)提交。报告范围和所需信息见[安全策略](../SECURITY.md)。
- 公开内容和截图请隐去密钥、Cookie、账号信息和私人内容。需要举例时，请用自造数据或公开样例。

## 改代码

1. 先开 issue 说清想改什么、为什么，等回复再动手，免得做了用不上。拼写和文档错误可以直接开 PR。
2. 公开文字里只说明平台接口能做什么。测试样例请自己造。真实字幕、账户资料和备份留在本机。
3. 每个 PR 只改一件事，使用功能分支。新增或升级依赖时，在 PR 说明里写明依赖和用途。提交标题用 Conventional Commits，英文类型后接中文动宾短语。提交前在本机运行以下检查。

   ```bash
   npm ci
   npm run check
   ```

4. 改了界面，在 PR 里附上前后截图。维护者在 CI 通过后 squash 合并，代码改动还要先处理第一轮自动审查意见。

提交的代码按本仓库的 [MIT 许可](../LICENSE)发布。

---

# Contributing to Jianmu

Jianmu is maintained by one person in their spare time. Issues and pull requests get a reply when time allows, with no set turnaround.

## Reporting problems and asking for features

- Use the [issue forms](https://github.com/TIAN-TOM/jianmu/issues/new/choose) to report a bug, request a feature or ask a question.
- For bug reports, copy the version and build ID from **Settings → About**. Builds with the same version number can behave differently.
- For security issues, submit a [private vulnerability report](https://github.com/TIAN-TOM/jianmu/security/advisories/new). See the [security policy](../SECURITY.md#security-policy) for scope and what to include.
- Remove credentials, cookies, account details and private content from text and screenshots. Use synthetic data or public examples.

## Changing the code

1. Open an issue first to say what you want to change and why, and wait for a reply before starting, so the work doesn't go to waste. Typo and documentation fixes can go straight to a pull request.
2. Describe platform interfaces by what they do. Use synthetic test data and keep real subtitles, account data and backups on your machine.
3. Use a feature branch for each change. Explain any new or upgraded dependency in the pull request. Follow Conventional Commits with an English type and a Chinese verb phrase for the subject. Run the checks locally before you push.

   ```bash
   npm ci
   npm run check
   ```

4. Include before and after screenshots for visible changes. The maintainer squash-merges once CI passes and, for code changes, the first round of automated review is resolved.

Contributions are released under the repository's [MIT licence](../LICENSE).
