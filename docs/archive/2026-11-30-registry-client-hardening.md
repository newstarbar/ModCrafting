# Registry 客户端加固（网络与数据源）

## 背景

模组发现此前按「查询 × 数据源」串行请求，MCP 每次调用新建 client 导致限流与请求合并不跨调用生效；429/5xx 无重试，API 基址写死，缺 key 的 warning 缺少修复步骤。

## 改动

- `registry-client`：按 registry 串行队列 + 跨 registry 并行、相同路由 in-flight 合并、5xx 与带 `Retry-After` 的 429 有界重试（无 `Retry-After` 的 429 立即失败）、网络失败与重试耗尽的 5xx 回退缓存、可配置 `MODCRAFTING_MODRINTH_API` / `MODCRAFTING_CURSEFORGE_API`（https，回环允许 http）、缓存按基址隔离、`capabilities()` 报告缺 key / 非法基址 / 是否有缓存。
- `runDiscovery`：按数据源并行 worker；不可用源预检跳过；单源首次失败后 fail-fast；warning 带 remediation 且按请求顺序稳定。
- 插件装配：新增 `discoveryReaderFor(dataRoot)` 进程内单例，MCP 与浏览器共用；缺 key 且无缓存时只查 Modrinth，有缓存时先重放。
- 文档：`docs/install.md` 补充变量、镜像信任与重启要求；`.env.example` 保持本地未跟踪（`.gitignore` 的 `.env.*` 规则），仅本机填写。

## 验证

- `pnpm run typecheck`：通过。
- `pnpm test`：通过（含新增的 registry/discovery 离线测试）。
- `pnpm run plugin:build`：通过。
- `pnpm run plugin:smoke`：通过（在重新 build 后运行）。
- 未执行：真实镜像/代理联调、真实宿主内检索、真实网络限流演练；版本号与发布打包未改动。

触发：大功能自动归档。
