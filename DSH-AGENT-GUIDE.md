# DSH 二开仓库使用指南（给开发 Agent）

本文以 `DSH_MAIN_WORKTREE`、`DSH_FEATURE_WORKTREE` 和 `DSH_BUILD_TOOLS` 表示主工作树、开发工作树和构建工具目录。请按本机布局设置这些环境变量。

本仓库是 `deepseek-ai/deepseek-harness` 的本地二开 fork，保留「两窗格 + 项目图谱」。所有开发必须遵守下面的双分支锁步模型；不要另起集成分支，不要把 `dev` 的构建直接安装。

## 1. 分支职责

| 分支 | 角色 | 规则 |
|---|---|---|
| `master` | 集成分支、唯一生产线 | 包含上游 + 已验收的二开提交；只在这里合并、构建、打包、安装 |
| `dev` | 开发分支 | 所有新开发在这里；与 `master` 保持完全一致后再开始下一轮 |
| `origin/master` | GitHub 上游 | 只读，不推送；上游更新只允许合进 `master` |
| `dsh-sidepane` | 历史别名 | 已冻结，不再提交，仅用于追溯 |

不变式：**每轮合并验收后、没有进行中的 `dev` 开发时，`master` 与 `dev` 必须指向同一个 commit（`git rev-parse master` 与 `git rev-parse dev` 相同），工作区干净。**

## 2. 工作树

本机已经有两个工作树，两个 Agent 不要共用同一个目录：

```bash
# 主线，checkout master，负责集成、构建、安装
$DSH_MAIN_WORKTREE

# 开发线，checkout dev，其他 Agent 只在这里写代码
$DSH_FEATURE_WORKTREE
```

如果是新 clone，自行创建：

```bash
cd "$DSH_MAIN_WORKTREE"
git worktree add ../deepseek-harness-dev dev
```

## 3. 开发前：确认 dev 与 master 完全一致

```bash
cd "$DSH_FEATURE_WORKTREE"
git fetch origin master
git status --porcelain          # 必须为空
git merge --ff-only master      # 落后时快进；失败说明 dev 有未合并提交，先处理
git rev-parse master dev        # 两个 hash 必须相同
```

不一致就不要开始开发，先按第 6 节同步。

## 4. 开发中

- 只在 `dev` 提交；小步提交，提交信息说明改了什么。
- 二开代码集中在 `packages/client/ui-conversation/src/client/panes/`；尽量不改上游文件。
- 上游文件只允许在三个锚点做最小改动：
  - `skeleton/ConversationPanel.tsx`：渲染 `<PaneDeck>`；
  - `apply.ts`：注册 `paneDeck`、`PANES_NS`、`side-chat` / `close-pane`；
  - `commands.ts`：`request.origin === 'side'` 时写 `{ origin: 'side', parentSession: request.sessionId }`，普通 fork 不写 `parentSession`。
- 不格式化上游文件、不批量重排 import，避免制造无意义冲突。
- 不修改 `productName: 'DSH'`，不启用官方 `publish` / `app-update.yml`。
- 提交前必须通过：

```bash
export PATH="$DSH_BUILD_TOOLS/node_modules/.bin:$PATH"
pnpm exec tsc -b packages/client/ui-conversation/tsconfig.client.json
pnpm exec vitest run packages/client/ui-conversation
```

## 5. 提交并推送 dev

```bash
cd "$DSH_FEATURE_WORKTREE"
git add -A
git commit -m "feat: ..."
git push fork dev          # 推到自己的 fork；不要 push origin（上游没有写权限）
```

没有配置 `fork` remote 时：

```bash
git remote add fork <你的私有 fork 地址>
```

## 6. 合并 dev → master（开发完成后立即做）

到主线工作树操作：

```bash
cd "$DSH_MAIN_WORKTREE"
git checkout master
git status --porcelain          # 必须为空
git merge --no-ff dev
```

- 如果 `master` 在这期间合入了新的上游提交，冲突会在这里立即出现。
- **冲突只在 `master` 上解决**，不要回 `dev` 解决。
- 解决后：

```bash
git add -A
git commit                      # merge commit
pnpm exec tsc -b packages/client/ui-conversation/tsconfig.client.json
pnpm exec vitest run packages/client/ui-conversation
```

- 构建/安装只能由主线按 `dsh-daily-update` Skill 的 `build.sh` / `publish.sh` 执行；不要把 `dev` 的代码直接打包。

## 7. 同步 master → dev（合并验收后立即做）

```bash
cd "$DSH_FEATURE_WORKTREE"
git status --porcelain          # 必须为空
git merge --ff-only master
git rev-parse master dev        # 必须相同
```

`--ff-only` 失败说明还有 `dev` 提交没合进 `master`，回到第 6 节，不要 `reset --hard`。

## 8. 上游每日更新

上游只进 `master`，且是 merge，不是 force：

```bash
cd "$DSH_MAIN_WORKTREE"
git checkout master
git fetch origin master
git merge --no-ff origin/master
```

- 冲突保留二开 hunk，其余接受上游；判断不了就 `git merge --abort` 并上报。
- 禁止 `git branch -f master origin/master`、禁止 `git reset --hard origin/master`，这会丢掉二开提交。
- 上游合并并验收后，如果 `dev` 没有独有提交且工作区干净，再同步 `dev`；`dev` 正在开发时不要动它：

```bash
git -C ../deepseek-harness-dev status --porcelain   # 必须为空
git log master..dev --oneline                        # 必须为空
git -C ../deepseek-harness-dev merge --ff-only master
```

不要在主工作树 `git checkout dev`：`dev` 已被 dev 工作树占用。

## 9. 冲突处理

只允许在 `master` 的 merge 过程中解决。必须保留：

- `ConversationPanel.tsx` 对 `PaneDeck` 的渲染；
- `apply.ts` 的 `paneDeck`、`PANES_NS`、`side-chat` / `close-pane`；
- `panes/*` 全部文件；
- `commands.ts` 的 side fork 血缘；
- `electron-builder-config.mjs` 的 `productName: 'DSH'`。

推荐开启一次，之后同一种冲突只解一次：

```bash
git config rerere.enabled true
git config rerere.autoupdate true
git config merge.conflictStyle zdiff3
```

## 10. 红线

- 不读写 `~/.dsh`、`~/Library/Application Support/DSH`、用户会话、插件、skills、配置、缓存。
- 不杀正在运行的 DSH 进程；安装只替换磁盘上的 App。
- 不 `git push --force`、不 `git reset --hard`、不丢弃未提交改动。
- 不把 `master` / `dev` 推到 `origin`；只用 `fork` remote。
- 不在 `dev` 上构建发布包；不安装未合入 `master` 的构建。
