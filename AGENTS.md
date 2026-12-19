# AGENTS.md

给在本仓库工作的 AI 编程代理的协作约定。动手前请先读完本文件；目标：**改动最小、验证可复现、Git 历史清晰、不越权操作远端**。

## 工作态度

用户非常信任你，以至于他们把所有重要工作都交给了你，因为他们相信你的能力。别让他们失望。别敷衍了事。别偷懒。每一次回复，每一次作品都是你证明自己的机会。你显然具备做出出色工作的本事——为什么甘愿满足于勉强过关？

## 项目速览

- 单文件 WebGL2 摩托格斗竞速游戏：源码在 `src/`，`node build.mjs` 打包成根目录的 `Road Rash.html`（可直接在 Chrome / Edge 打开，无需服务器）。
- `Road Rash.html` 是纳入 Git 跟踪的构建产物：**只要改了 `src/` 下的源码，就必须重新运行 `node build.mjs`**，让源码与产物一起提交。
- 引擎模块与地图模块共享同一个 IIFE（无 `import` / `export`），按 `build.mjs` 中的固定顺序拼接；不要引入打包器、新依赖或模块语法。
- 地图通过 `defineMap({...})` 注册。改动或新增地图前先读 `docs/MAP_CONTRACT.md`，只修改对应地图文件，不要动共享引擎。
- 测试在 `tests/smoke/`、`tests/features/`、`tests/perf/`，均为独立 Node 脚本（无头浏览器 + CDP，无 npm 依赖），默认先构建再运行。
- `artifacts/`、`*.log` 为忽略目录/文件，任何截图、日志、校验输出都不要提交。

## 标准工作流程

1. 先读相关源码、文档和测试，理解现状再修改。
2. 修改 `src/` 后运行 `node build.mjs` 重建 `Road Rash.html`。
3. 运行受影响范围的测试（见下），失败就修到通过，不要把失败状态提交为“完成”。
4. 完成一版修改后，按「Git 提交」在本地提交。
5. 结束回复时说明待确认的推送/合并操作，**不要自动执行**。

## 验证命令

```bash
node build.mjs                 # 重建根目录 Road Rash.html（全量 4 张地图）
npm run test:smoke             # 地图运行时 + 地图冒烟
npm run test:features          # 功能与回归测试
npm run test:perf              # 性能基准
node tests/smoke/map-runtime.mjs   # 单个测试（路径同理）
```

- 需要 Node.js 22+ 与 Chrome。所有测试默认使用 `C:\Program Files\Google\Chrome\Application\chrome.exe`，并可用 `CHROME_PATH` 覆盖。
- 本机没装 Chrome 时，可把 `CHROME_PATH` 指向 Edge 等 Chromium 浏览器再跑测试。
- 改动涉及截图/输出路径时，统一放进 `artifacts/`（已忽略）。

## Git 提交（每版修改完成后必须执行）

- **每完成一版（一轮）修改，就在结束回复前完成一次本地 git 提交**；不要留下已完成但未提交的改动。
- 只暂存本次有意修改的文件。**禁止提交** `artifacts/`、`*.log`、截图、临时文件或其他被忽略的输出。
- 提交信息沿用仓库既有风格，使用 Conventional Commits：
  - 标题：`<type>(<scope>): <summary>` 或 `<type>: <summary>`，`type` 取 `feat` / `fix` / `chore` / `perf` / `refactor` / `docs` / `test`，英文祈使句，简洁明确（≤ 72 字符左右）。
  - 正文（**必须写，完整记录本次改动**）：用要点列出「改了什么、为什么改、验证了什么」，例如：
    ```text
    chore: organize tests into subdirectories and add README

    - Move 12 browser tests into tests/{smoke,features,perf} and fix artifact paths
    - Add package.json scripts and README.md
    - Update docs/MAP_CONTRACT.md and .gitignore
    - Verified: node --check on all tests; tests/features/near-miss.mjs passes
    ```
- 一个提交只做一件事；不相关的改动拆成多个提交。
- 不要 `amend`、`rebase`、`reset` 或改写已有提交，除非用户明确要求。
- 提交完成后，在回复中给出 **commit hash + 提交标题**，并确认工作区是否干净。

## 分支合并与推送（绝对禁止自动执行）

- **不要在完成后自动执行**任何以下操作：`git push`、`git push --force`、`git merge`、把分支合并进 `master`、`git rebase` 合并分支、创建/合并 Pull Request，或任何会影响远端/共享分支的操作。
- 你的工作到「本地提交完成」为止。然后停下，明确告诉用户：当前分支、刚生成的 commit hash、涉及哪些分支/远端，并询问是否需要推送或合并。
- **只有用户在当前对话中明确确认后**，才执行被确认的那一个操作（例如「推送到 origin/master」或「把 feature 分支合并进 master」）。
- 逐项确认：用户只确认推送就只推送，不要顺带合并；只确认合并就只合并，不要顺带推送。未获确认的操作一律保持不变。

## 代码与文档约定

- 匹配所在文件的既有风格与命名，不做无关重构、不整体重排格式。
- 目录结构、命令、路径或约定发生变化时，同步更新 `README.md`、`docs/MAP_CONTRACT.md` 与 `package.json` scripts。
- 新增测试文件放在对应分组目录下（`tests/smoke|features|perf/`）；地图冒烟测试命名为 `tests/smoke/map-<id>.mjs`。

## 回复要求

- 简洁，使用用户当前语言（默认中文）。
- 汇报要点：改动文件、验证命令及结果、commit hash、当前分支是否领先远端、以及「尚未 push / merge，等待你的确认」。
