# 命令清单

所有命令从仓库根目录运行，完整脚本定义以 `package.json` 为准。环境要求：Node.js ≥ 22.15、pnpm 10.34.7；构建 Observer / Builder、候选包及运行游戏需系统 JDK 21。

## 开发与测试

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm run build              # 构建自包含 MCP 插件 + Fabric-Bench CLI
pnpm run dev                # 构建后启动本地浏览器工作台（--web-only）
pnpm run typecheck          # plugin + widget + view 三段类型检查
pnpm test                   # Core / 工作台 / 游戏协议 / 整合包 / 分发回归
pnpm run plugin:validate    # 插件清单、路径边界与版本一致性校验
pnpm run plugin:smoke       # 隔离目录 stdio MCP 协议、内联卡片、--plan 冒烟
pnpm run bench:fabric       # 离线 Fabric-Bench 夹具套件
```

## 宿主、CLI 与校验

```powershell
pnpm run cli:test           # 26 宿主安装/幂等/卸载/TOML/ZIP 单测
pnpm run cli:pack:check     # npm pack --dry-run 白名单检查
pnpm run hosts:matrix       # 按 hosts.mjs 重生成 README / install.md / hosts.md
pnpm run hosts:check        # 校验宿主矩阵无漂移
pnpm run hosts:test         # 宿主矩阵与 Agent Packs 测试
pnpm run claude:stage       # 同步 Claude Code 薄插件与 marketplace 清单
pnpm run claude:check       # 校验 Claude 清单无漂移
pnpm run workbuddy:stage    # 需先 plugin:stage；生成 WorkBuddy 插件/专家包
pnpm run workbuddy:validate
pnpm run workbuddy:smoke
pnpm run agent-packs:stage  # 生成 11 宿主 Agent Packs
pnpm run agent-packs:validate
```

## 候选包、发布与多目标探针

```powershell
pnpm run candidate:build    # 需 JDK 21 与 JAVA_HOME；构建 Observer/Builder 与完整候选包
pnpm run plugin:qoder -- --source 'ABSOLUTE_CANDIDATE_PLUGIN_DIR'
pnpm run plugin:stage
pnpm run bundle:stage       # 产出含 bundle.json 指纹的统一运行时包
pnpm run release:npm        # 生成 modcrafting / modcrafting-mcp / modcrafting-skills .tgz
pnpm run release:offline    # 生成离线安装 ZIP
pnpm run release:qq -- --tag vX.Y.Z  # 生成 QQ 群公告、群资源包与待上传目录（见 docs/qq-group.md）
pnpm run release:package -- --help
pnpm run versions:sync      # 同步多目标 catalog.json
pnpm run versions:check
pnpm run golden:check       # 资源方言与 1.21.4 基线测试
pnpm run probe:target -- --target fabric@1.21.4
pnpm run docs:sync-fabric   # 更新 resources/agent-knowledge/fabric 快照
```

## 交付边界

本地 Stage、候选与发布打包命令只写 `temp/` 或显式 `--output-root`，不修改宿主配置、不打 tag、不推送、不发布。唯一修改宿主配置的入口是用户显式运行的 `modcrafting install`。详见 [RELEASE.md](../RELEASE.md) 与 [分发产物](distribution.md)。
