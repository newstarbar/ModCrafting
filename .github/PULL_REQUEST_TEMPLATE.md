## 问题

<!-- 改之前是什么行为，为什么不对。附 Issue 链接（如有）。 -->

## 改动

<!-- 做了什么，涉及哪些模块。 -->

## 验证

<!-- 实际执行了哪些命令，结果如何。没跑的项目明确写“未验证”。 -->

- [ ] `pnpm run typecheck`
- [ ] `pnpm test`
- [ ] `pnpm run plugin:smoke`
- [ ] `pnpm run cli:test`
- [ ] `pnpm run hosts:check`
- [ ] `pnpm run claude:check`

## 边界

<!-- 这次没覆盖什么，需要后续确认什么。真实游戏玩法 / 宿主登录聊天 / 真实网络调用请单独说明。 -->

## 检查项

- [ ] 基于 `release` 分支
- [ ] 不含 `.env`、API Key、个人路径、`node_modules/`、`temp/`、`runtime/` 或本地存档
- [ ] 涉及宿主矩阵时已运行 `pnpm run hosts:matrix`
- [ ] 涉及版本号时已同步根 `package.json`、插件 `plugin.json` 与 `compatibility.json`
