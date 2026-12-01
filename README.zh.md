# DeepSeek Harness

[English](README.md) | 中文

DeepSeek Harness（`dsh`）是由 [DeepSeek AI](https://deepseek.com) 开发的开源 agent harness（智能体框架）。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

这个分支给桌面端加入了多层侧聊。选中一段文字即可在新的一栏中提问，也可以在侧聊中再次划词，继续深入。项目图谱把每个会话与它的来源相连，界面可选两栏、三栏或四栏。

<a id="download-for-mac"></a>

## 下载 Mac 版

[**下载适用于 Apple 芯片 Mac 的 DSH（.dmg）**](https://github.com/XuniverS/deepseek-harness/releases/latest/download/DSH-mac-arm64.dmg)

打开磁盘映像，将 **DSH.app** 拖入「应用程序」，再打开已安装的 App。

此构建使用 ad hoc 签名，未经 Apple 公证。如果 macOS 在首次打开时提示无法验证开发者，请确认 DSH 来自本仓库。信任此版本后，可在「系统设置 → 隐私与安全性」中仅对 DSH 选择「仍要打开」。保留系统的安全检查。[Apple 关于打开下载 App 的说明](https://support.apple.com/102445)

**如需校验下载文件**，将校验文件存放在 DMG 所在文件夹。在该文件夹中运行以下命令，确认输出为 `DSH-mac-arm64.dmg: OK`。[SHA-256 校验文件](https://github.com/XuniverS/deepseek-harness/releases/latest/download/SHA256SUMS.txt)

```sh
shasum -a 256 -c SHA256SUMS.txt
```

如需使用自己的模型，打开「设置 → 模型 → 添加模型提供商」，选择第三方服务或填写自定义 OpenAI 兼容端点，并配置相应凭证。[模型配置指南](docs/user/guide/providers.zh.md)

## 开发者预览

DeepSeek Harness 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

### 通过 `npm` 运行

如需使用 DeepSeek AI 官方发布的版本，安装 `Node.js` 后运行：

```sh
npx @deepseek-ai/dsh web
```

该命令默认会在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

<a id="run-from-source"></a>

### 从源码运行

如需从本分支源码运行：

```sh
git clone https://github.com/XuniverS/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 会准备仓库产物。`pnpm dsh web` 会直接使用这些已构建产物，不会重新构建。

## 社区与支持

- 通过 [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions) 提交反馈或 bug 报告。
- 为你的插件仓库添加 [`dsh-plugin`](https://github.com/topics/dsh-plugin) 话题，便于被发现。
- 欢迎加入 DeepSeek Harness 企微群！扫描下方二维码填写入群问卷，小助手会定期发送入群邀请。

<table>
  <thead>
    <tr>
      <th align="center">入群问卷</th>
      <th align="center">微信公众号</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td align="center"><a href="https://trtgsjkv6r.feishu.cn/share/base/form/shrcnIt5twSVdLGD52KJBckGCgg"><img src="https://cdn.deepseek.com/harness/readme/community-wecom-survey.png" alt="DeepSeek Harness 入群问卷二维码" width="180" height="180"></a></td>
      <td align="center"><img src="https://cdn.deepseek.com/harness/readme/community-wechat-official-account.png" alt="DeepSeek Harness 团队微信公众号二维码" width="180" height="180"></td>
    </tr>
  </tbody>
</table>

## 参与贡献

参见 [CONTRIBUTING.md](CONTRIBUTING.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`pnpm run dev:web` 会在一个终端里完成构建、启动，并在源码修改时重建 client bundle；`make help` 列出 Web 与 Desktop 对应的 Make target。完整表格见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
