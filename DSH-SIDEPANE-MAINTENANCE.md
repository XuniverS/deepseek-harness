> 分支模型已更新：`master` 为集成分支，`dev` 为开发分支，详见 `DSH-AGENT-GUIDE.md`。本文件中 `dsh-sidepane` 的流程仅作历史参考。

# DSH 二开维护手册（侧窗格 / 项目图谱）

本文以 `DSH_MAIN_WORKTREE`、`DSH_FEATURE_WORKTREE` 和 `DSH_BUILD_TOOLS` 表示主工作树、开发工作树和构建工具目录。请按本机布局设置这些环境变量。 `DSH_ARCHIVE_DIR` 指向本机的安装包归档目录。

本仓库是 `github.com/deepseek-ai/deepseek-harness` 的本地 fork，用于长期维护「两窗格 + 项目图谱」定制。
日常同步上游时，**只允许在 `dsh-sidepane` 分支上操作**，`master` 仅作为上游镜像。

## 分支模型

- `master`：只跟随 `origin/master`，不做任何本地提交。
- `dsh-sidepane`：二开分支，承载全部定制提交。所有构建都从这个分支出。
- 每次合并前打一个轻量备份 tag：`pre-sync-YYYYMMDD-HHMM`。

## 构建工具链（固定，不依赖临时目录）

```bash
export DSH_TOOLS="$DSH_BUILD_TOOLS"
export PATH="$DSH_TOOLS/node_modules/.bin:$PATH"   # node 24.22.3 + pnpm 11.28.5
export ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
export ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
export DSH_DESKTOP_NPM_REGISTRY="https://registry.npmmirror.com"
node -v   # 必须是 v24.22.3
```

## 每日同步流程

```bash
cd "$DSH_MAIN_WORKTREE"

# 0. 工作区必须干净；若有未提交改动，先提交到 dsh-sidepane，不要丢弃
git status --porcelain

# 1. 拉上游（公开仓库，无需登录）
git fetch origin master
git fetch origin master:master        # 只更新 master 引用，不切换分支

# 2. 判断是否有新提交
git log --oneline dsh-sidepane..origin/master

# 3. 备份 + 合并
git tag "pre-sync-$(date +%Y%m%d-%H%M)"
git merge --no-ff origin/master

# 4. 冲突处理见下节；解决后提交
git add -A && git commit

# 5. 校验定制仍在（全部为 true 才继续）
grep -q "PaneDeck" packages/client/ui-conversation/src/client/skeleton/ConversationPanel.tsx
grep -q "paneDeck" packages/client/ui-conversation/src/client/apply.ts
grep -q "parentSession: request.sessionId" packages/api/session-controller/src/commands.ts
grep -q "productName: 'DSH'" apps/desktop/scripts/electron-builder-config.mjs

# 6. 类型检查 + 单测
pnpm exec tsc -b packages/client/ui-conversation/tsconfig.client.json
pnpm exec tsc -p tsconfig.client.json
pnpm exec vitest run packages/client/ui-conversation

# 7. 打包（不要先跑 prepare:desktop，会因缺 .env.macos 失败）
pnpm run package:desktop:mac:arm64:unsigned > /tmp/dsh-daily-package.log 2>&1
tail -5 /tmp/dsh-daily-package.log   # 看到 "DMG:" 行才算成功

# 8. 校验产物
APP="apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/mac-arm64/DSH.app"
codesign --verify --deep --strict "$APP"

# 9. 安装（用户级目录，不碰官方 /Applications/DeepSeek Harness.app）
ditto "$APP" "$HOME/Applications/DSH.app"

# 10. 归档 DMG 到项目交付目录
STAMP=$(date +%Y-%m-%d)
mkdir -p "${DSH_ARCHIVE_DIR:?set the release archive directory}/$STAMP"
cp apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/deepseek-harness-*-mac-arm64-unsigned.dmg \
   "${DSH_ARCHIVE_DIR:?set the release archive directory}/$STAMP/"
```

打包约 12–18 分钟。构建期间不要改动仓库。

## 冲突处理原则（重要）

冲突文件中，**定制 hunk 一律保留我方（ours）**，其余接受上游（theirs）。重点文件：

| 文件 | 必须保留的定制 |
|---|---|
| `packages/client/ui-conversation/src/client/skeleton/ConversationPanel.tsx` | 渲染 `<PaneDeck>`，不再直接 `renderSlot('main.conversation')` |
| `packages/client/ui-conversation/src/client/apply.ts` | `paneDeck` 实例、`conversation.panes` locale、`main` slot 的 `inject`、`side-chat` / `close-pane` 两条 header action |
| `packages/api/session-controller/src/commands.ts` | fork meta 写入 `parentSession: request.sessionId`（`origin` 保持 undefined） |
| `apps/desktop/scripts/electron-builder-config.mjs` | `productName: 'DSH'` |
| `packages/api/session-controller/tests/session-fork.host.spec.ts` | fork 断言父会话 id |
| `packages/client/ui-conversation/src/client/panes/*` | 新增文件，上游不应出现同名；若上游新增同名目录，重命名我方文件并同步 import |
| `packages/client/ui-conversation/tests/pane-graph.client.spec.ts` | 图谱/路径/布局测试 |

**绝对不要**：
- 把 `PaneDeck` 改回单窗格、或恢复 `ConversationPanel` 直出 slot；
- 删除 `parentSession` 的 fork 血缘（否则项目图谱断链）；
- 把 `productName` 改回 `DeepSeek Harness`（会与官方包混淆）；
- 给二开版配置官方 `publish` / `app-update.yml`（electron-updater 会用官方整包覆盖二开）；
- 执行 `git push --force`、`git reset --hard` 丢掉提交；
- 删除用户会话目录或 `~/.dsh` 数据。

## 失败处理

- 合并冲突无法判断 → `git merge --abort`，保留旧版应用，报告冲突文件与上游提交，不安装。
- 类型检查 / 单测 / 打包失败 → 保留下日志（`/tmp/dsh-daily-package.log`），不安装，报告首个错误。
- 安装后应用无法启动 → 用 `pre-sync-*` tag 回滚源码，重新打包；旧版应用仍在 `~/Applications/DSH.app` 的上一份 DMG 归档里。

## 版本与更新

本构建是 **unsigned 本地构建**，打包脚本在 unsigned 时 `publish: null`，不会生成 `app-update.yml`，因此**不会接收官方自动更新**。上游同步只能通过上面的 `git fetch + merge + 重打包` 完成，这是刻意设计，避免官方整包覆盖二开。
