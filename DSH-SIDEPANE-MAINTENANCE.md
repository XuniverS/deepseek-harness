# DSH 本地更新

本文以 `DSH_MAIN_WORKTREE`、`DSH_FEATURE_WORKTREE` 和 `DSH_BUILD_TOOLS` 表示主工作树、开发工作树和构建工具目录。请按本机布局设置这些环境变量。

分支和推送步骤见 [个人仓库维护指南](DSH-AGENT-GUIDE.md)。本机主工作树位于 `$DSH_MAIN_WORKTREE`，打包目标为 macOS arm64，用户级安装位置为 `~/Applications/DSH.app`。

## 构建

在主工作树使用 `$DSH_BUILD_TOOLS/node_modules/.bin` 中的 Node、pnpm，并核对当前仓库的版本约束。执行 `pnpm run package:desktop:mac:arm64:unsigned`。使用本轮构建输出的 DMG 和 DSH.app，核验磁盘映像、macOS 架构、应用身份、版本与 ad hoc 签名。安装前先在临时用户数据目录验证启动。保留开源许可证及第三方声明。

## 执行本机校验安装

在主工作树打包前采集个人配置基线，将清单路径传给安装工具。工具会核对应用内的构建 SHA 和签名，检查打包期间的用户数据，并在真实安装前用独立配置副本预演。

```sh
release_tools="${DSH_BUILD_TOOLS:-$(dirname "$(git rev-parse --show-toplevel)")/dsh-build-tools}"
before_build="$(python3 "$release_tools/begin-update.py")" || exit 1
PATH="$release_tools/node_modules/.bin:$PATH" pnpm run package:desktop:mac:arm64:unsigned || exit 1
app=apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/mac-arm64/DSH.app
python3 "$release_tools/install-verified.py" "$app" "$(git rev-parse master)" "$before_build"
```

## 个人配置和安装

1. 确认实际运行的 DSH 可执行文件和它的数据根目录，同时检查自定义位置。分别记录 DSH 家目录、模型与提供商配置、凭证、skills、插件、上下文与会话、工作区、用户保存的 Electron 状态和操作系统偏好。私有备份及比对清单存放于本机受限目录；日志只记计数、摘要或异常类别。
2. 在退出旧应用前建立基线和可恢复备份。正常退出并等待进程落盘，核对个人配置和会话状态。数据库按一致的快照或逻辑内容比对，单独处理正常的日志、缓存和运行时间戳。不要覆盖用户并行编辑。
3. 在目标盘的临时目录暂存且验签，保留旧应用，再整体替换用户级 DSH.app。核对替换前后的用户数据。系统级官方应用和数据目录均不作为安装目标。
4. 按安装包的绝对路径启动，核验实际可执行文件及运行状态，再比对重启前后的个人配置和会话。若发现非预期变化，保留证据、备份和旧应用，区分用户的新修改后再恢复。将通过验证的提交 SHA 和应用指纹记入本地交付记录，供下次检查续跑。
