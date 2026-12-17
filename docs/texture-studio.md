# 独立贴图工作台

为只需要修改贴图、不希望接触构建、游戏、配方或模型代码的用户提供的独立入口。它不是完整插件的模块化版本，而是同一仓库中一套更小的服务端与页面，共用 Core 的贴图实现。

## 使用

```powershell
pnpm run texture:build
```

产物位于 `temp/texture-plugin/modcrafting-texture`，是一个独立插件目录（插件名 `modcrafting-texture`），可与完整版同时安装。入口文件：

- `.codex-plugin/plugin.json`、`.mcp.json`
- `dist/texture-server.js`
- `skills/texture-authoring/SKILL.md`

MCP 只注册两个工具：

- `mod_texture`：`list`、`read`、`save`、`prompt`、`import`、`preview`，与完整版共用实现；不支持 `bind`。
- `texture_workbench`：传入已有 Fabric 工程目录，返回并打开贴图专用工作台链接。

## 能改什么

- 浏览器工作台只有贴图页面，复用 `NativeTextureStudio` 和 `TextureStudio`，关闭音频页签和“绑定到物品”。
- 保存只通过 Core 的贴图写入函数，目标限定在 `assets/<modid>/textures/`，继续使用 revision 冲突检查和备份。
- 服务端没有会话、构建、游戏、内容、模型、整合包或通用文件写入操作；不存在的操作无法通过参数绕过。
- 本地 HTTP 只监听 `127.0.0.1`，检查 Host/Origin，并要求链接中的随机令牌。源图上传只保存到插件自己的数据目录。

测试 `scripts/test/harness-texture-studio.test.ts` 会在保存前后对整个工程做哈希对比，确认除贴图目录外没有任何文件变化；同时构建产物并验证 MCP 工具列表与工作台链接可用。
