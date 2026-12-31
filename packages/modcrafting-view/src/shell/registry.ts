/**
 * Panel registry: the single place that says which panels exist and what they
 * are called.
 *
 * The id list itself lives in `core/src/panels.ts`, because the MCP session tool
 * and `mod_workbench` validate against it too. This file attaches labels,
 * scopes, and layout hints; `Record<PanelId, PanelMeta>` makes a missing entry
 * a compile error rather than a blank tab at runtime.
 */

import { PANEL_IDS, isPanelId, type PanelId } from '../../../modcrafting-core/src/panels.ts'
import type { PanelMeta, PanelScope } from './types.ts'

/** Declaration order drives the sidebar, so it is the shared list, not a copy. */
export const PANEL_ORDER: readonly PanelId[] = PANEL_IDS

/** Navigation groups, outermost first. A scope with no panels renders nothing. */
export const SCOPE_ORDER: readonly PanelScope[] = ['global', 'mod', 'modpack', 'instance']

export const SCOPE_LABELS: Record<PanelScope, string> = {
  global: '工作流',
  mod: '模组工坊',
  modpack: '整合包',
  instance: '运行与测试'
}

export const PANEL_META: Record<PanelId, PanelMeta> = {
  overview: { label: '总览', icon: '⌂', scope: 'global', requiresProject: false, hint: '查看模组架构、Java 源码/Mixin/资产映射与环境健康度。' },
  source: { label: '源码之旅', icon: '◎', scope: 'global', requiresProject: false, hint: '用白话故事看懂 Minecraft 的运行方式，并实时看到 Agent 正在研究哪段源码、准备怎样修改。' },
  atlas: { label: '源码图谱', icon: '▦', scope: 'global', requiresProject: false, hint: '把本机的 Minecraft 游戏包和你的模组画成一层层卡片：点开看每个要素是什么、和谁有关，并实时看到 Agent 正在看哪里、要改什么。' },
  plan: { label: '规划', icon: '✦', scope: 'global', requiresProject: false, hint: '插件专属交互式开发规划台：审阅双版本方案、勾选里程碑、章节批注与批准。' },
  reports: { label: '报告', icon: '▤', scope: 'global', requiresProject: false, hint: '统一查看游戏测试断言报告、构建诊断、实机截图画廊、帧序列与崩溃日志。' },
  film: { label: '过程回放', icon: '◈', scope: 'global', requiresProject: false, hint: '按真实时间顺序回放整个开发过程：写代码、源码阅读、贴图/模型/建筑动态制作、实机片段与报告速览，自动过滤静止与启动画面。' },
  activity: { label: '协作', icon: '◷', scope: 'global', requiresProject: false, hint: '管理待 AI 处理的反馈队列与 Agent/浏览器/文件监听的实时协作时间线。' },
  textures: { label: '贴图与音频', icon: '▩', scope: 'mod', requiresProject: true, hint: '统一编辑全目录原生 PNG 贴图（Item/Block/Entity/GUI/Icon）、AI 图生像素与 OGG 音频试听。' },
  model: { label: '3D 模型', icon: '⬡', scope: 'mod', requiresProject: true, hint: '实时 Three.js 预览和编辑原生 MC 3D 模型、Blockstate 变体与体素模型。' },
  recipe: { label: '配方与语言', icon: '▦', scope: 'mod', requiresProject: true, hint: '编辑合成/烧炼配方与中英双语翻译矩阵（自动标出缺失键）。' },
  build: { label: '构建', icon: '⚒', scope: 'mod', requiresProject: true, hint: '使用受控 Gradle Daemon 快速编译，并自动解析 javac / Mixin / 映射诊断。' },
  game: { label: '实机运行', icon: '▶', scope: 'instance', requiresProject: true, hint: '启动独立测试世界、热重载资源、JDWP 代码热替换、执行命令与手动接管。' },
  tests: { label: '测试工坊', icon: '✓', scope: 'instance', requiresProject: true, hint: '可视化组装测试动作与断言、选择 Live/Headless 通道、截取干净画面与动态帧序列。' },
  // Legacy / auxiliary authoring tools (tucked under collapsible section in sidebar, routes stay 100% live)
  content: { label: '模板内容', icon: '◇', scope: 'mod', requiresProject: true, legacy: true, hint: '可选的声明式基础物品/方块/实体模板向导；Code-First 模组推荐直接由 AI 编写 Java。' },
  paint: { label: 'GUI 画板', icon: '▧', scope: 'mod', requiresProject: true, legacy: true, hint: '传统 GUI 纹理画板（已合并进「贴图与音频」，保留兼容入口）。' },
  gui: { label: '界面布局', icon: '▣', scope: 'mod', requiresProject: true, legacy: true, hint: '可视化拖拽生成基础 Screen/HUD 模板；复杂手写界面请直接编辑 Java 源码。' },
  replay: { label: '搭建回放', icon: '◔', scope: 'mod', requiresProject: true, legacy: true, hint: '回放 .modcrafting/builds 中保存的建筑结构（启用 --toolsets=build 时由 mc_build_workspace 生成）。' },
  quest: {
    label: '任务书',
    icon: '⚑',
    scope: 'modpack',
    requiresProject: false,
    hint: '读取整合包的 config/ftbquests/quests。没有任务书时，请先安装 FTB Quests 并在游戏里创建第一个章节。'
  },
  pack: {
    label: '整合包',
    icon: '◫',
    scope: 'modpack',
    requiresProject: false,
    hint: '创建或读取 pack.json，加入条目，求解依赖并导出 .mrpack 或 Prism 实例。'
  },
  discover: {
    label: '发现模组',
    icon: '⌕',
    scope: 'modpack',
    requiresProject: false,
    hint: '描述整合包想做什么，工具会同时检索 Modrinth 与 CurseForge，并给出覆盖度与缺口。'
  },
  baseline: {
    label: '通用底座',
    icon: '▤',
    scope: 'modpack',
    requiresProject: false,
    hint: '选择性能、画面与操作底座；每一项都会按目标加载器与版本现查可用性。'
  },
  bridge: {
    label: '桥接',
    icon: '⇄',
    scope: 'modpack',
    requiresProject: false,
    hint: '为两个互不认识的模组生成可编译的 Fabric 桥接工程；适配器是唯一需要补完的地方。'
  },
  transform: {
    label: '改造',
    icon: '⚗',
    scope: 'modpack',
    requiresProject: false,
    hint: 'L1 资源覆盖与 L2 伴生 Mod 默认可用；L3/L4 需要许可证允许修改，并对本次操作明确确认。不可再分发的产物只能留在本地。'
  }
}

export function panelLabel(id: string): string {
  return isPanelId(id) ? PANEL_META[id].label : id
}

export function panelEntries(): Array<{ id: PanelId; meta: PanelMeta }> {
  return PANEL_ORDER.map((id) => ({ id, meta: PANEL_META[id] }))
}

/**
 * Panels that make sense for the current workspace kind.
 *
 * A modpack contains authored member projects, so it sees the mod panels too.
 * A single-mod workspace hides pack-only panels unless the user toggles modpack mode.
 */
export function visiblePanels(kind: 'mod' | 'modpack' | undefined): Array<{ id: PanelId; meta: PanelMeta }> {
  const usable = kind ?? 'mod'
  const included: readonly PanelScope[] = usable === 'modpack'
    ? ['global', 'mod', 'modpack', 'instance']
    : ['global', 'mod', 'instance']
  return panelEntries().filter((entry) => included.includes(entry.meta.scope))
}

/** Primary sidebar groups (excluding auxiliary/legacy items, which render in a collapsed drawer). */
export function panelGroups(kind: 'mod' | 'modpack' | undefined, options: { includeLegacy?: boolean } = { includeLegacy: true }): Array<{ scope: PanelScope; label: string; entries: Array<{ id: PanelId; meta: PanelMeta }> }> {
  const visible = visiblePanels(kind).filter((entry) => options.includeLegacy !== false || !entry.meta.legacy)
  return SCOPE_ORDER
    .map((scope) => ({
      scope,
      label: SCOPE_LABELS[scope],
      entries: visible.filter((entry) => entry.meta.scope === scope)
    }))
    .filter((group) => group.entries.length > 0)
}

export function legacyPanels(kind: 'mod' | 'modpack' | undefined): Array<{ id: PanelId; meta: PanelMeta }> {
  return visiblePanels(kind).filter((entry) => entry.meta.legacy)
}
