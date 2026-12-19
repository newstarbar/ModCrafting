/**
 * Curated, original explanations for the source-journey page.
 *
 * These stories are written for someone who has never opened Minecraft's code.
 * They describe behaviour in everyday language first and only then point at a
 * symbol in the player's own decompiled source. No Minecraft source text is
 * stored here; the selectors below are names, not excerpts.
 *
 * Source selectors are written for Minecraft 1.21.4. A selector may carry
 * separate Mojmap and Yarn names because the same idea is printed differently
 * depending on the project's mapping.
 */

export type SourceMapping = 'mojmap' | 'yarn'

export interface SymbolSelector {
  className: string
  member?: string
  memberKind?: 'method' | 'constructor'
  /** 1-based source order when a type has several methods with the same name. */
  occurrence?: number
}

export interface SourceAnchor {
  /** Target versions these selectors were written for; the local resolver validates them at read time. */
  targetVersions: readonly string[]
  mojmap?: SymbolSelector
  yarn?: SymbolSelector
  /** A plain-language label for what the selected symbol is. */
  label: string
}

export interface StationTerm {
  name: string
  meaning: string
}

export type StationVisual =
  | 'loop' | 'tick' | 'spark' | 'render'
  | 'hand' | 'packet' | 'judge' | 'block'
  | 'name' | 'registry' | 'item' | 'creative' | 'hook'

export interface SourceStation {
  id: string
  /** Large, everyday heading. */
  title: string
  /** One or two sentences that a beginner can follow without Java. */
  summary: string
  detail: string
  visual: StationVisual
  terms: StationTerm[]
  aliases: string[]
  source?: SourceAnchor
  /** Shown instead of a source jump when the idea lives in data or project code. */
  noSourceReason?: string
  lab?: 'frame' | 'use-block'
  /** What a mod author can attach to at this point. */
  modHook?: string
}

export interface SourceJourney {
  id: string
  title: string
  subtitle: string
  blurb: string
  minutes: number
  accent: 'sun' | 'ember' | 'leaf'
  stations: SourceStation[]
}

const MC = '1.21.4' as const
const targeted = [MC] as const

export const SOURCE_JOURNEYS: readonly SourceJourney[] = [
  {
    id: 'one-tick',
    title: '一帧 Minecraft 发生了什么',
    subtitle: '世界不是“动起来”的，它是一小步一小步被推着走的',
    blurb: '从游戏醒来，到世界更新，再到画面出现。看懂这一圈，你就知道模组的代码通常应该站在哪里。',
    minutes: 5,
    accent: 'sun',
    stations: [
      {
        id: 'wake',
        title: '世界不会自己动',
        summary: '游戏醒来一次，只做一小口工作：收一下你的操作，推一下世界，再画一张新画面。然后马上再来一遍。',
        detail: '把这一圈想成翻页动画。每翻一页，世界只前进一点点；一秒翻大约二十页，画面大约六十页。你看到的一切连续动作，都是很多张“下一页”接起来的结果。',
        visual: 'loop',
        terms: [
          { name: 'tick · 游戏刻', meaning: '推进一次世界的最小节拍，正常速度下每秒约 20 次。' },
          { name: 'frame · 帧', meaning: '屏幕上画出的一张完整画面。' }
        ],
        aliases: ['游戏循环', 'game loop', '一帧', '帧', '主循环', '游戏怎么运行'],
        lab: 'frame',
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.client.Minecraft' },
          yarn: { className: 'net.minecraft.client.MinecraftClient' },
          label: '游戏客户端的总入口'
        }
      },
      {
        id: 'advance',
        title: '先让时间往前走',
        summary: '世界每次醒来，都会检查时间、天气、方块和生物，把该发生的推进一小步。',
        detail: '服务端的世界像一位负责记账的人：它决定雨下在哪里、作物长了多少、哪只生物该动一下。它不需要画出画面，只需要让世界的“账本”一直对得上。',
        visual: 'tick',
        terms: [
          { name: 'ServerLevel · 服务端世界', meaning: '真正决定世界状态的那一份世界。' },
          { name: 'world tick · 世界推进', meaning: '让时间、天气、实体等按规则各走一步。' }
        ],
        aliases: ['世界更新', 'tick世界', '服务端世界', '时间流逝', 'server level'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.server.level.ServerLevel', member: 'tick', memberKind: 'method' },
          yarn: { className: 'net.minecraft.server.world.ServerWorld', member: 'tick', memberKind: 'method' },
          label: '服务端世界每次醒来的入口'
        }
      },
      {
        id: 'spark',
        title: '每个东西轮到自己',
        summary: '箱子要记得自己开了没有，熔炉要算烧到哪一步，生物要决定往哪走。它们都在这一小步里轮到自己。',
        detail: '方块本身只是一格“长什么样”，像熔炉这种还要记事儿的方块，会额外带一个小助手。世界每推进一步，这些小助手就有机会更新自己的状态。',
        visual: 'spark',
        terms: [
          { name: 'BlockEntity · 方块实体', meaning: '替箱子、熔炉这类需要记事的方块保存状态的小助手，也叫“方块实体”。' },
          { name: 'Entity · 实体', meaning: '会移动或有自己行为的对象，比如生物、掉落物和玩家。' }
        ],
        aliases: ['方块实体', 'block entity', '熔炉', '箱子', '实体更新', 'blockentity'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.world.level.block.entity.BlockEntity' },
          yarn: { className: 'net.minecraft.block.entity.BlockEntity' },
          label: '需要记事的方块共同使用的基类'
        }
      },
      {
        id: 'draw',
        title: '再把这一刻画出来',
        summary: '世界算完这一步后，客户端才把眼前能看到的东西画成一张新画面。',
        detail: '画面只负责“让你看见”，并不决定箱子里到底有什么。所以你在游戏里看到的东西不对，有可能是世界状态错了，也可能只是画的那一层没写好——这是排查模组问题的第一条分岔路。',
        visual: 'render',
        terms: [
          { name: 'render · 渲染', meaning: '把游戏里的世界画到屏幕上的过程。' },
          { name: 'GameRenderer · 游戏渲染器', meaning: '组织并执行这一帧画面绘制的入口。' }
        ],
        aliases: ['渲染', '画面', 'render', 'draw', '显示'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.client.renderer.GameRenderer' },
          yarn: { className: 'net.minecraft.client.render.GameRenderer' },
          label: '客户端绘制画面的组织者'
        }
      },
      {
        id: 'hook',
        title: '模组从哪里加入',
        summary: '想改变世界里的规则，就挂到“推进世界”那一步；只想改变看起来的样子，就去改“画出来”那一步。',
        detail: '这解释了为什么同样是“让方块发光”，有的模组需要等服务端更新状态，有的只要在客户端画得亮一点。选错层，单人也许多半正常，一到多人游戏就会两边不一致。',
        visual: 'hook',
        terms: [
          { name: '客户端 / 服务端', meaning: '客户端负责操作和画面；服务端负责真正改变世界。单人游戏里两者也各做各的事，只是住在同一个程序里。' }
        ],
        aliases: ['模组接入', 'tick事件', '注册事件', 'mod hook'],
        noSourceReason: '这一站说的是你自己的模组可以接在哪里，不是原版里的某一个方法。',
        modHook: '服务端规则挂世界推进与方块更新；显示效果挂客户端渲染；只改外观的资源不需要每帧运行代码。'
      }
    ]
  },
  {
    id: 'right-click',
    title: '右键一个方块之后',
    subtitle: '一次按键，怎样走完“我想用一下”到“世界真的变了”',
    blurb: '沿着一次右键走一遍，就能明白客户端和服务端为什么经常“各说各话”，以及模组应该在哪一站拦下它。',
    minutes: 6,
    accent: 'ember',
    stations: [
      {
        id: 'hand',
        title: '手先按下，世界还没变',
        summary: '你右键时，客户端先知道“玩家想用手里的东西了”。但这还只是一个请求，不是世界已经改变。',
        detail: '客户端离你的手最近，所以它先接住操作。它可以先播放一点本地动画，却不能自己宣布“方块被打开了”。真正的决定要等负责记账的服务端点头。',
        visual: 'hand',
        terms: [
          { name: '客户端预测', meaning: '客户端先按自己的理解做一点反应，让操作看起来不卡；最终仍以服务端结果为准。' }
        ],
        aliases: ['右键', '按键', '使用物品', 'startUseItem', 'doItemUse', '玩家输入'],
        lab: 'use-block',
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.client.Minecraft', member: 'startUseItem', memberKind: 'method' },
          yarn: { className: 'net.minecraft.client.MinecraftClient', member: 'doItemUse', memberKind: 'method' },
          label: '客户端开始一次“使用”动作'
        }
      },
      {
        id: 'packet',
        title: '这句话要送到服务端',
        summary: '客户端把“我在哪个位置、对着哪个方块、用的是哪只手”打包成一句话，寄给服务端。',
        detail: '这句话只描述你想做什么，不直接改世界。像寄信一样，它要写清楚对象和位置；服务端收到后，还要自己核对一遍。',
        visual: 'packet',
        terms: [
          { name: 'packet · 数据包', meaning: '客户端和服务端之间传递的一条消息。' },
          { name: 'BlockHitResult · 命中结果', meaning: '瞄准方块时记录下来的方块、方向和具体位置。' }
        ],
        aliases: ['数据包', '服务器包', 'use item on', '交互包', 'packet'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.network.protocol.game.ServerboundUseItemOnPacket' },
          yarn: { className: 'net.minecraft.network.packet.c2s.play.PlayerInteractBlockC2SPacket' },
          label: '客户端寄给服务端的“对这个方块用一下”'
        }
      },
      {
        id: 'judge',
        title: '服务端先问：合理吗',
        summary: '服务端收到请求后，会看距离、看方块还在不在、看你现在是不是真的能做这个动作，然后才交给规则去处理。',
        detail: '这不是故意刁难，而是多人游戏的基础：别人发来的话不能全信。位置太远、方块已经被挖掉、玩家正在做别的事，这里都会把请求挡下来。',
        visual: 'judge',
        terms: [
          { name: 'ServerPlayerGameMode · 服务端玩家交互', meaning: '服务端替某个玩家执行“用方块、挖方块”这类动作的地方。' }
        ],
        aliases: ['服务端验证', '防作弊', '距离检查', 'useItemOn', 'interactBlock'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.server.level.ServerPlayerGameMode', member: 'useItemOn', memberKind: 'method' },
          yarn: { className: 'net.minecraft.server.network.ServerPlayerInteractionManager', member: 'interactBlock', memberKind: 'method' },
          label: '服务端处理一次方块使用'
        }
      },
      {
        id: 'choice',
        title: '真正做决定的是方块',
        summary: '请求通过后，轮到你点中的那个方块自己回答：“我接受这次使用，接下来发生什么。”',
        detail: '箱子会打开，按钮会按下去，草方块可能只是被你手里的锄头变成耕地。方块不同，回答就不同。你写一个自定义方块，主要就是在写这个回答。',
        visual: 'block',
        terms: [
          { name: 'Block · 方块', meaning: '世界里一格方块的行为和外观定义；具体方块可以覆盖默认回应。' }
        ],
        aliases: ['方块交互', 'onUse', 'useWithoutItem', '右键方块', 'block'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.world.level.block.Block' },
          yarn: { className: 'net.minecraft.block.Block' },
          label: '具体方块定义各自行为的地方'
        }
      },
      {
        id: 'hook',
        title: '模组从哪里加入',
        summary: '想做一个“右键会做事”的方块，就给它写自己的回应；想改所有方块的通用规则，才去接更早的交互步骤。',
        detail: '如果只是想让新方块右键时打招呼或打开自己的界面，优先改方块的回应；只有当你需要在不属于你的方块上也生效时，才去碰更早的入口。这样别的模组也更不容易和你打架。',
        visual: 'hook',
        terms: [
          { name: 'Mixin', meaning: '一种在加载时改写已有类行为的技术；威力大，也更容易和别的模组互相影响，所以要先找有没有正当的扩展点。' }
        ],
        aliases: ['右键事件', 'UseBlockCallback', '交互事件', '方块右键', 'mixin交互'],
        noSourceReason: '这一站对应的是你的模组要写的代码，不在原版源码里。',
        modHook: '先覆盖自己方块的右键回应；需要影响别人的方块时，再考虑加载器提供的交互事件。'
      }
    ]
  },
  {
    id: 'an-item',
    title: '一个物品怎样来到你手里',
    subtitle: '从一串名字，到总册里的一行，再到创造栏和背包',
    blurb: '注册、属性、外观经常被混在一起。跟着一个物品走一遍，分清哪些归代码管，哪些只是一张图和一个名字。',
    minutes: 5,
    accent: 'leaf',
    stations: [
      {
        id: 'name',
        title: '先给它一个名字',
        summary: '游戏里的每样东西都要有一张不会重复的身份证，比如“你的模组名:星星糖”。',
        detail: '名字分成两半：冒号前面说明它属于谁，冒号后面说明它是什么。只用普通字符串很容易拼错，所以游戏提供了一个专门表示这种名字的小类型。',
        visual: 'name',
        terms: [
          { name: 'ResourceLocation / Identifier', meaning: 'Minecraft 里“命名空间:路径”形式的名字类型。不同映射下类名不同，含义相同。' }
        ],
        aliases: ['命名空间', 'ResourceLocation', 'Identifier', '注册名', '物品id'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.resources.ResourceLocation' },
          yarn: { className: 'net.minecraft.util.Identifier' },
          label: '游戏里各种名字共用的类型'
        }
      },
      {
        id: 'registry',
        title: '把名字登记到总册',
        summary: '光有名字还不够，物品还得在游戏的总登记册里占一行。这样别的代码拿着名字，才能找到它。',
        detail: '你可以把总册想成图书馆的目录：书在书架上，目录告诉所有人去哪里找。物品、方块、声音、药效效果都各有各的目录，它们合起来就是游戏认识的全部种类。',
        visual: 'registry',
        terms: [
          { name: 'registry · 注册表', meaning: '一张“名字 → 具体种类”的总表。原版的那几张通常叫 BuiltInRegistries，Yarn 里叫 Registries。' }
        ],
        aliases: ['注册', '注册表', 'Registries', 'BuiltInRegistries', 'register', '登记物品', '物品登记', '注册物品', '添加物品', '自定义物品', '新物品'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.core.registries.BuiltInRegistries' },
          yarn: { className: 'net.minecraft.registry.Registries' },
          label: '原版各类注册表集中摆放的地方'
        }
      },
      {
        id: 'temper',
        title: '告诉游戏它是什么脾气',
        summary: '登记时还要说明：这是不是一个能堆到 64 个的东西？能不能吃？用一下会不会有特别的动作？',
        detail: '同样是“一个物品”，苹果、剑和药水脾气完全不同，差别就写在这里。很多“这个物品怎么不听话”的问题，其实不是注册没成功，而是属性没有设成你想要的。',
        visual: 'item',
        terms: [
          { name: 'Item.Properties · 物品属性', meaning: '创建物品时设置堆叠数量、食物、稀有度等脾气的地方。' }
        ],
        aliases: ['物品属性', 'Item.Properties', '堆叠', '食物', 'Item'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.world.item.Item' },
          yarn: { className: 'net.minecraft.item.Item' },
          label: '普通物品共同的行为定义'
        }
      },
      {
        id: 'shelf',
        title: '让它被看见、被叫出名字',
        summary: '物品还要在创造栏里露个脸，并且有图案和语言文件里的名字；缺了它们，登记成功也可能找不到或显示成怪名字。',
        detail: '创造栏决定它摆在哪一页，图案决定背包里长什么样，语言文件决定鼠标悬停时写什么。这些大多不在 Java 代码里，而是工程里的数据文件。所以“游戏里看不到”不一定是代码写错。',
        visual: 'creative',
        terms: [
          { name: 'CreativeModeTabs / ItemGroups', meaning: '创造模式物品栏里的各个分类页，决定新物品默认出现在哪一页。' },
          { name: 'assets · 资源文件', meaning: '模型、贴图、语言这些让物品“有样子、有名字”的文件。' }
        ],
        aliases: ['创造栏', '创造模式', 'CreativeModeTabs', 'ItemGroups', '模型', '贴图', '语言文件'],
        source: {
          targetVersions: targeted,
          mojmap: { className: 'net.minecraft.world.item.CreativeModeTabs' },
          yarn: { className: 'net.minecraft.item.ItemGroups' },
          label: '创造模式物品栏的分类定义'
        }
      },
      {
        id: 'hook',
        title: '模组从哪里加入',
        summary: '你的物品要同时拿到三样东西：自己的名字、在注册表里的一行、配套的属性和外观文件。少一样，它就可能“存在但看不见”或“看得见但不能用”。',
        detail: '注册通常发生得很早，必须赶在游戏开始使用这些总册之前。这也是为什么模组入口看起来总是先登记一堆东西，之后才去处理玩法。',
        visual: 'hook',
        terms: [
          { name: 'mod id · 模组标识', meaning: '模组自己那半名字，比如 mymod。所有内容都用“mymod:xxx”来避免和别人重名。' }
        ],
        aliases: ['注册物品', '自定义物品', '新物品', '添加物品', 'mod物品'],
        noSourceReason: '这一站属于你模组里的注册代码和资源文件，原版没有对应的单个方法。',
        modHook: '用你自己的 mod id 创建物品，在初始化时登记并设置属性，再补齐创造栏入口、物品模型、贴图和中英文名称。'
      }
    ]
  }
]

export function findSourceJourney(id: string): SourceJourney | undefined {
  return SOURCE_JOURNEYS.find((journey) => journey.id === id)
}

export function findSourceStation(journeyId: string, stationId: string): { journey: SourceJourney; station: SourceStation; index: number } | undefined {
  const journey = findSourceJourney(journeyId)
  const index = journey?.stations.findIndex((station) => station.id === stationId) ?? -1
  if (!journey || index < 0) return undefined
  return { journey, station: journey.stations[index], index }
}

export interface AtlasSearchHit {
  journeyId: string
  stationId: string
  journeyTitle: string
  stationTitle: string
  summary: string
  score: number
}

/** Search story titles, plain summaries and hand-written everyday aliases. */
export function searchSourceAtlas(query: string): AtlasSearchHit[] {
  const normal = query.trim().toLowerCase()
  if (!normal) return []
  const hits: AtlasSearchHit[] = []
  for (const journey of SOURCE_JOURNEYS) {
    for (const station of journey.stations) {
      let score = 0
      const fields: Array<[string, number]> = [
        [station.title, 90],
        [journey.title, 70],
        [station.summary, 45],
        [station.detail, 20],
        [[...station.aliases, ...station.terms.flatMap((term) => [term.name, term.meaning])].join(' '), 55]
      ]
      for (const [text, weight] of fields) {
        const lower = text.toLowerCase()
        if (lower === normal) score = Math.max(score, weight + 25)
        else if (lower.includes(normal)) score = Math.max(score, weight)
        else if (normal.split(/\s+/).every((part) => lower.includes(part))) score = Math.max(score, weight - 15)
      }
      if (score > 0) hits.push({
        journeyId: journey.id,
        stationId: station.id,
        journeyTitle: journey.title,
        stationTitle: station.title,
        summary: station.summary,
        score
      })
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12)
}
