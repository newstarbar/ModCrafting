---
description: 在游戏中检查模组效果。
argument-hint: 想检查的功能，可附工程路径
---

使用 `fabric-game-validation` 和 `modcrafting-start`，结合 $ARGUMENTS、当前工程和上文需求检查游戏效果；已有信息不要重复询问。先确认 `mod_build` 成功，再通过 `mc_client`（`action: "run"` → `action: "status"`, `waitMs: 25000`, `brief: true`）等待 `canRunTests === true`（纯服务端验证可用 `mc_test` `mode: "auto"` / `"headless"`）。配套组件由插件自动应用；版本不匹配时给出更新完整包并重启的处理方式，不探测旧接口或绕过宿主拒绝。自动测试仅允许 ModCrafting Test World，并包含准备、操作、结果检查和清理。通过 `mc_test` 等待结束，以“已通过 / 未通过 / 暂时无法验证”说明功能结果及具体原因；原始 verdict、清理和报告路径保留为详情。截图（`mc_observe`）或发送命令（`mc_control`）成功不等于功能通过，不使用普通存档、不改功能迎合测试、不发布。
