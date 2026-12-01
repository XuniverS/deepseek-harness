# DSH 本地更新

本文以 `DSH_MAIN_WORKTREE`、`DSH_FEATURE_WORKTREE` 和 `DSH_BUILD_TOOLS` 表示主工作树、开发工作树和构建工具目录。请按本机布局设置这些环境变量。

分支和推送步骤见 [个人仓库维护指南](DSH-AGENT-GUIDE.md)。本机主工作树位于 `$DSH_MAIN_WORKTREE`，打包目标为 macOS arm64，用户级安装位置为 `~/Applications/DSH.app`。

## 隔离构建公开包

选择已推送到个人远端 `master` 的完整程序源码 SHA，记录为 `source_sha`。在没有用户名、公司或项目私有标识的临时路径建立全新克隆。例如：

```sh
release_root=$(mktemp -d /private/tmp/dsh-release.XXXXXXXX)
release_source="$release_root/source"
git clone --no-checkout https://github.com/XuniverS/deepseek-harness.git "$release_source" &&
git -C "$release_source" merge-base --is-ancestor "$source_sha" refs/remotes/origin/master &&
git -C "$release_source" checkout --detach "$source_sha" &&
test "$(git -C "$release_source" rev-parse HEAD)" = "$source_sha" &&
test -z "$(git -C "$release_source" status --porcelain)"
```

在本机实际用户环境执行 `before_build=$(python3 "$DSH_BUILD_TOOLS/begin-update.py")` 采集个人配置基线。将基线和备份保留在私有目录。给构建子进程单独提供空的用户目录、DSH profile、agents、Electron 用户数据、包管理器配置和临时目录。由最小环境启动，仅传入隔离路径、符合仓库版本要求的 Node 和 pnpm、系统工具以及本轮必需的公开依赖源。日常 shell 中的模型密钥、GitHub 登录凭据、私有注册表配置和代理认证信息均留在构建环境之外。

在上述隔离环境的 `source` 目录中从锁文件安装依赖并构建。依赖、原生模块和客户端资源都在本轮生成。不要从现有工作树复制 `node_modules`、桌面构建目录、旧 App 或预生成的 Web 资源。

```sh
pnpm install --frozen-lockfile && pnpm run package:desktop:mac:arm64:unsigned
```

保留输出中的打包记录，核对源码 SHA、架构、版本和 ad hoc 签名。核验磁盘映像、只读挂载其中的 DSH.app，并与本轮独立输出的 App 核对应用身份和载荷摘要。使用空的桌面用户目录验证启动，保留开源许可证及第三方声明。

## 执行本机校验安装

有实际应用更新时，在正常用户环境中把隔离构建输出的 App、同批 DMG、源码 SHA 和上一步的构建前基线交给本机安装流程。同批 DMG 留在安装工具期望的输出目录，工具会校验其中的 App 与安装候选一致。在安装前先用独立配置副本预演。以下命令沿用本轮的 `release_source`、`source_sha` 和 `before_build`。

```sh
local_candidate="$release_source/apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/mac-arm64/DSH.app"
python3 "$DSH_BUILD_TOOLS/install-verified.py" "$local_candidate" "$source_sha" "$before_build"
```

若本机已运行相同程序源码内容，此次只补发公开安装包，可直接验证隔离产物、比较构建前后的个人配置并发布。公开发布另存一份私有发布收据，保留既有安装收据和正在运行的 App。

## 个人配置和安装

1. 确认实际运行的 DSH 可执行文件和它的数据根目录，同时检查自定义位置。分别记录 DSH 家目录、模型与提供商配置、凭证、skills、插件、上下文与会话、工作区、用户保存的 Electron 状态和操作系统偏好。私有备份及比对清单存放于本机受限目录；日志只记计数、摘要或异常类别。
2. 在退出旧应用前建立基线和可恢复备份。正常退出并等待进程落盘，核对个人配置和会话状态。数据库按一致的快照或逻辑内容比对，单独处理正常的日志、缓存和运行时间戳。不要覆盖用户并行编辑。
3. 在目标盘的临时目录暂存且验签，保留旧应用，再整体替换用户级 DSH.app。核对替换前后的用户数据。系统级官方应用和数据目录均不作为安装目标。
4. 按安装包的绝对路径启动，核验实际可执行文件及运行状态，再比对重启前后的个人配置和会话。若发现非预期变化，保留证据、备份和旧应用，区分用户的新修改后再恢复。将通过验证的提交 SHA 和应用指纹记入本地交付记录，供下次检查续跑。

## 向 GitHub Releases 发布 Mac 安装包

每次桌面版本更新，发布上述隔离构建中已验证的 Apple 芯片 DMG。若同时更新本地 App，两者须来自同一批构建。仓库根目录下的 `release-assets/DSH-mac-arm64.dmg` 是公开附件的本地路径。将本轮通过公开发布检查的 DMG 放到这里，同时生成只有该文件一项的校验清单。

```sh
(cd release-assets && shasum -a 256 DSH-mac-arm64.dmg > SHA256SUMS.txt && shasum -a 256 -c SHA256SUMS.txt)
```

1. 从本轮打包记录读取完整程序源码 SHA，对照包内应用的构建记录和 DMG 哈希，并确认该提交属于已推送的个人 `master`。仅文档更新可能让 `master` 走在实际打包提交前面。检查 DMG、应用资源和发布说明适合公开，确认其中没有个人配置、凭证、会话历史、私有依赖或个人绝对路径。运行 `hdiutil verify release-assets/DSH-mac-arm64.dmg`，验签并使用独立用户配置试启动。
2. 每个程序源码 SHA 使用一个标签 `desktop-mac-arm64-<源码 SHA 前 12 位>`。使远端标签指向已核验的完整源码 SHA。首次创建可按下方命令执行。若标签已存在，先核对其指向；不同 SHA 的标签须保留并调查。
3. 在 `XuniverS/deepseek-harness` 创建草稿，上传 `DSH-mac-arm64.dmg` 和 `SHA256SUMS.txt`。准备纯文本发布说明，列出改动、支持的 Mac 架构、完整程序源码 SHA、DMG 的 SHA-256、ad hoc 签名及未经 Apple 公证的状态。草稿只包含这两个已审核的附件。
4. 将草稿中的附件重新下载到空临时目录，核对文件名、清单、DMG 哈希与本轮本机保存的产物。全部通过后将草稿发布为 Latest。通过下方首页固定地址再次下载并校验，把完整程序源码 SHA、标签、公开 Release URL 和校验和写入单独的本机发布收据。

以下命令以 `source_sha` 表示已核验的完整源码 SHA，以 `notes_file` 表示本轮发布说明文件。仅在对应步骤尚未完成时执行。

```sh
repo=XuniverS/deepseek-harness
tag="desktop-mac-arm64-$(printf '%.12s' "$source_sha")"
git tag "$tag" "$source_sha"
git push origin "refs/tags/$tag"

gh release create "$tag" --repo "$repo" --verify-tag --draft --title "DSH for Mac · $tag" --notes-file "$notes_file" \
  release-assets/DSH-mac-arm64.dmg release-assets/SHA256SUMS.txt

review_dir=$(mktemp -d)
gh release download "$tag" --repo "$repo" --dir "$review_dir" --pattern 'DSH-mac-arm64.dmg' --pattern 'SHA256SUMS.txt'
cmp release-assets/SHA256SUMS.txt "$review_dir/SHA256SUMS.txt" && (cd "$review_dir" && shasum -a 256 -c SHA256SUMS.txt)
```

核对通过后执行 `gh release edit "$tag" --repo "$repo" --draft=false --latest`。首页地址会随 Latest 切换，新版本沿用相同附件名称。[DMG 固定地址](https://github.com/XuniverS/deepseek-harness/releases/latest/download/DSH-mac-arm64.dmg) · [SHA-256 固定地址](https://github.com/XuniverS/deepseek-harness/releases/latest/download/SHA256SUMS.txt)

如果中断，先用 `gh release view "$tag" --repo "$repo" --json isDraft,assets,url` 检查状态。草稿可用 `gh release upload` 补齐缺失附件，再重新下载核对。如果已经公开，核对标签、附件摘要及 Latest 的实际指向即可续办后续步骤。发现已经公开的文件同名而哈希不同，应保留原版本，调查差异后以新提交和标签发布修复版。
