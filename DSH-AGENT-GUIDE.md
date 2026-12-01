# DSH 个人仓库维护指南

个人远端 `origin` 指向 `XuniverS/deepseek-harness`，官方远端 `upstream` 指向 `deepseek-ai/deepseek-harness`。仅向个人远端发布。

| 分支 | 用途 |
| --- | --- |
| `upstream/dsh-master` | 官方 master 的纯净快照。仅随官方快进。 |
| `feature/conversation-references` | 个人侧聊、引用和图谱功能。开发目录为 `deepseek-harness-dev`。 |
| `integration/...` | 从最新个人 master 建立，在此合并双方提交、处理冲突和验证。 |
| `master` | 已验证的发布历史。主工作树 `deepseek-harness` 只快进到通过检查的集成提交。 |

## 同步和发布

1. 核对两个工作树的状态、远端 URL 和在途集成，获取两个远端的最新引用。保留未提交开发和未发布提交。若远端个人 master 已有新的提交，将它纳入本轮集成。
2. 用 `git merge-base --is-ancestor refs/heads/upstream/dsh-master refs/remotes/upstream/master` 核验官方历史可快进。在官方镜像分支上执行 `merge --ff-only refs/remotes/upstream/master`，或以旧 SHA 为前提原子更新本地镜像引用。
3. 从个人主线新建本轮集成分支，合并镜像、已提交的个人功能和远端个人改动。逐项处理冲突。保留上游修复、侧聊 fork 血缘、会话标题路径、递归分栏、引用原文与派生会话之间的跳转及独立的 DSH 应用标识。
4. 使用固定工具链运行改动范围内的单测、Web 行为测试、构建和类型检查。用隔离的测试项目验证两次连续划词、2/3/4 列、打开来源、刷新后高亮及有向无环图。
5. 在干净的主工作树执行 `git merge --ff-only integration/<本轮名称>`。若工作期间个人远端发生变更，重新集成并验证。使用普通快进推送，尽可能一次 `git push --atomic origin master feature/conversation-references refs/heads/upstream/dsh-master:refs/heads/upstream/dsh-master`；核对远端三个 SHA。若功能分支正由其他人开发，保留对方工作，先整合已发布的功能分支提交。
6. 只从已验证并发布的 master 打包安装，详见 [本地更新手册](DSH-SIDEPANE-MAINTENANCE.md)。一次运行中断后，分别核对官方镜像、两端 master 与已安装版本对应的提交，继续未完成的阶段。
