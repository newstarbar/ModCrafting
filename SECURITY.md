# 安全策略

## 报告漏洞

请**不要**通过公开 Issue 报告安全问题。用 GitHub 的私密报告通道：

https://github.com/newstarbar/ModCrafting/security/advisories/new

如果该通道不可用，请发邮件到仓库所有者（见 GitHub 个人主页），主题写明 `[ModCrafting Security]`。

报告里请包含：受影响的版本或 commit、复现步骤、影响范围，以及你希望的披露时间。我们会在确认后回复处理计划；修复发布前请勿公开细节。

## 支持范围

只维护 `release` 分支上的最新发布版本。旧 Desktop 线（`v1.0.x`）不再接收安全修复。

## 关注的安全边界

ModCrafting 在本机运行，以下几处是主要攻击面：

| 区域 | 边界 |
|---|---|
| 浏览器工作台 | 只监听 loopback；一次性 token 与 Origin 校验；按 session 隔离草稿、日志和报告 |
| MCP 服务 | stdio 通信，仅依赖 Node 内置模块；不监听外部端口 |
| 安装器 | 写宿主配置前备份为 `.bak`；只增删 `modcrafting-fabric` 一个条目；SHA-256 逐文件校验；不确定的父目录失败关闭 |
| 下载与解压 | 离线包与 bundle 走校验和；ZIP 解压防护路径穿越 |
| 游戏桥接 | 只连接本机测试实例；session 归属校验，不使用全局“最近实例” |
| 分级改造 L3/L4 | 需要许可证允许修改且逐次确认；拒绝与回滚写入审计日志 |

## 不在范围内

- 需要用户先在本机执行任意代码才能触发的问题。
- 第三方宿主（Claude Code、Codex、Cursor、Qoder 等）自身的安全问题，请报告给对应项目。
- 未在受支持版本上复现的问题。
