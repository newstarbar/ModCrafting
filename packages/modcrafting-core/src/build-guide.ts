/**
 * The design rules an Agent needs before it writes a BuildSpec.
 *
 * `lintBuild` catches mechanical failures (a bare cube, a floating eave, a flat
 * wall). This is the other half: what makes a build read as designed rather than
 * extruded. It is returned by `mc_build_workspace` so the guidance arrives in
 * the same context as the schema, instead of sitting in a document nobody opens.
 *
 * Method distilled from our own study of open architecture/procedural references
 * (see BUILD_REFERENCES): massing and silhouette first, then roof bands and
 * eave shadow, then wall depth, palette, texture, and only last decoration.
 * All wording and implementation here are original; no third-party art, text or
 * code is bundled, and the cited sources were used as research only.
 */
export const BUILD_GUIDE = {
  order: [
    '剪影：先拆成 2–5 个体量（主屋 + 侧翼/门廊/塔楼），让屋顶有高低和交叉；正面入口要在 3 秒内读出来。',
    '屋顶：用“四条带”——屋脊压顶（ridge）、檐口饰带（eave）、山墙填充（gable）、檐底封板（soffit）。没有出檐和檐口对比，坡顶会像一块三角形纸板。',
    '明暗：屋檐向外挑 1–2 格，门窗比墙面退 1 格，柱梁比墙面凸 1 格；先靠几何产生阴影，再谈贴什么材质。',
    '台基：底部做 2 层石质台基/墙裙，外沿比墙体宽 1 格；台上再铺室内地板，入口用 2 级台阶接地面。',
    '色相：主材 60%、次材 30%、点缀 10%，整体 3–5 种材质、同一冷暖倾向；屋面必须与墙材有明显明度差。',
    '纹理：同一材质用原木/木板/去皮/台阶/墙裙做层次，不要用随机混色（风化概率 0.05–0.2，只落在台基或檐下）。',
    '细部：最后才加窗侧板、门头雨棚、烟囱、灯笼、盆栽。它们只加分，不救体量；每面墙留一个视觉焦点即可。'
  ],
  rules: [
    '层高：可走动的楼层净高至少 3 格；2 格高的房间看起来像箱子。',
    '台基：建筑不要直接压在地面上；底面 2 层中至少一半是石质方块，且台基比墙体宽 1 格。',
    '屋面比例：坡屋顶抬高接近半跨（至少墙高 1/3），出檐 1–2 格；平顶必须做女儿墙收边。',
    '四带：ridgeBlock 压住屋脊，eaveBlock 单独做檐口，endBlock 填山墙三角；同一屋面不要只用一个方块从头铺到尾。',
    '门窗比例：门 2 格高，宽 1–2，带门框/雨棚/台阶；窗宽 1、高 2，按 3 格节奏成列并共用同一 y，两侧可加窗侧板。',
    '墙角：用原木或石柱包角，让两个面在转角处断开；高墙每 4–5 格加一根凸出的扶壁/壁柱。',
    '对齐：同一面墙上的窗、梁、层线共用同一个网格；错 1 格比缺 1 格更明显。',
    '层次：塔楼/多层建筑用分层的腰线（trim）切开每层；不要让 7 格以上的宽立面只贴一种方块。',
    '桥与景观：桥要有真正的桥拱或桥墩，栏杆柱和灯位按 4 格节奏对齐；地形边缘收坡，树木/小径与主入口对齐。'
  ],
  amateur: [
    ['一个方块盒子加一扇门', '拆体量：主屋 + 交叉山墙/门廊/塔楼，加坡屋顶'],
    ['整面墙一种方块', '底部做墙裙、立柱/壁柱凸出 1 格、门窗内凹 1 格、层间加腰线'],
    ['平顶或一层薄顶', '用 roof 生成坡屋顶，抬高 ≥ 墙高 1/3，出檐 1–2；平顶加女儿墙'],
    ['屋顶和墙一个颜色', '屋面选明度更低/更高的台阶或砖，另配 ridgeBlock 与 eaveBlock'],
    ['窗户随手放', '按 3 格间距成列，同一层同一高度；窗侧加窗侧板，下面用墙裙/腰线收边'],
    ['材质越多越好', '3–5 种主材，60-30-10，靠明度差对比'],
    ['屋顶直接扣在墙上', '墙顶加一层楼板/檐口板，再让屋顶压上去；柱子顶到檐口'],
    ['房子悬空或只有四壁', '先做完整台基与地板，再砌墙，最后收顶'],
    ['装饰堆在入口', '入口只留门、两级台阶、两侧灯与一顶雨棚；其余留给窗列与转角']
  ],
  workflow: [
    'template 或 generate 拿一份能编译的 spec，不要从空白 JSON 开始。馆藏预设：cottage、lodge、pagoda、bridge、tower、cone、manor、wall、arch、roof、terrain。',
    '先定体量与屋顶（box + roof + ridgeBlock/eaveBlock/endBlock），validate 看 FLOATING / NO_ROOF / ROOF_FLUSH / ROOF_SHALLOW。',
    '再开门窗、加墙角柱、墙裙和台基，validate 看 FLAT_WALL / WINDOW_MISALIGNED / NO_PLINTH / ROOF_BLENDS。',
    '最后用 replace 做台基风化（chance 0.05–0.2），preview 依次看 iso/front/side/sheet，确认剪影和阴影后再 save。'
  ]
} as const

/**
 * Open references used to derive the method above. Licences were checked via
 * the GitHub API on 2026-12-24. We copied no art, text or source from them:
 * CC0/MIT/Unlicense work was read for ideas, LGPL/GPL projects were used only
 * as general background, and vanilla assets are referenced from the user's own
 * game installation, never redistributed in this repository.
 */
export const BUILD_REFERENCES = [
  { name: 'GDMC / GDPC', url: 'https://github.com/avdstaaij/gdpc', license: 'MIT', use: 'Competition-style site-aware procedural settlement design; concepts only.' },
  { name: 'Procedural Structures Mod', url: 'https://github.com/RikkTheGaijin/procedural-structures-mod', license: 'CC0-1.0', use: 'Parametric primitive catalogue (spiral towers, domes, bridges, floating islands, themed palettes); concepts only.' },
  { name: 'Craftmatic architecture notes', url: 'https://github.com/tribixbite/craftmatic', license: 'MIT (code); bundled Faithful textures CC-BY-SA and NOT used', use: 'Generation pipeline order foundation → walls → floors → stairs → rooms → roof → chimney → decorators → landscape; concepts only.' },
  { name: 'GeckoLib', url: 'https://github.com/bernie-g/geckolib', license: 'MIT', use: 'Keyframe clips, easing and layered animation state for the creature animation model; concepts only.' },
  { name: 'ItemTransformHelper (fork)', url: 'https://github.com/ThexXTURBOXx/ItemTransformHelper', license: 'Unlicense', use: 'Basis for exposing display transforms for hand-held item models; values cross-checked against vanilla item/handheld.json.' },
  { name: 'pixel-style-texture-generation', url: 'https://github.com/Perarisu/pixel-style-texture-generation', license: 'MIT', use: 'Cell voting, lighting/value selection and centering checks for pixel icons; concepts only.' },
  { name: 'minecraft-numen building-design notes', url: 'https://github.com/Dwinovo/minecraft-numen', license: 'LGPL-3.0', use: 'Research/background on roof bands, pitch and furnishing proportions; no text, code or assets copied.' },
  { name: 'Blockbench', url: 'https://github.com/JannisX11/blockbench', license: 'GPL-3.0', use: 'Background on box-UV/model conventions only; no code or assets used.' }
] as const

/** One line per generator, so the tool description and `template` agree. */
export const GENERATOR_HINTS: Record<string, string> = {
  cottage: '可入内的小屋：双层石台基、墙裙、转角柱、带窗侧板的对齐窗、门框+雨棚+两级台阶、屋脊/檐口/山墙三带坡屋顶、烟囱、两侧灯笼，室内有床/箱子/工作台/熔炉/书架/桌椅/吊灯/地毯/花盆。参数 width/depth/style(medieval|rustic|classic|modern|nordic|eastern|desert)/roof/door/chimney。',
  lodge: '十字山墙门廊木屋：主山墙 + 正面较矮的交叉山墙、双柱门廊与石阶、长凳、窗侧板、檐口三带屋顶、烟囱与更宽的室内家具。参数 width/depth/style/chimney。',
  pagoda: '多层东方塔阁：逐层收窄的方塔身、腰线、壁柱、对齐窗、每层四坡屋顶（屋脊/檐口带 + 翘角）、层间平台与塔刹。tiers 会按 width 自动限制，保证每层仍有可站立墙面。参数 width/tiers/style。',
  bridge: '拱桥：按圆弧填充的真实桥拱、拱环点缀、桥面、两侧栏杆与成列灯笼柱。参数 length/width/style/lamps。',
  manor: '大型建筑群：石板庭院、北侧大厅、东西两翼、南门墙、小径、水井、灯柱与橡树，三栋建筑均可入内并带三带坡屋顶。参数 style。',
  terrain: '可进游戏落地的地形地块：起伏草地、土层与岩层、沙岸池塘、蜿蜒小径、橡树与花。参数 width/depth/seed。',
  tower: '方形塔楼：双层台基、墙裙、分层腰线与壁柱、对齐箭窗、门框与台阶、平顶女儿墙+城垛。参数 width/storeys/style。',
  cone: '圆形塔楼加锥形屋顶：台基、圆筒墙、扶壁、分层腰线、交替斜向箭窗、檐口环与带脊尖的锥顶。参数 width/storeys/style。',
  wall: '城墙：双层墙身、墙裙、扶壁、对齐箭窗、步道、城垛垛口、门洞与门楼灯笼。参数 length/height/gate。',
  arch: '独立拱门：双层石墩、半圆拱、拱环点缀与立体拱顶石。参数 length（跨度）/height。',
  roof: '只生成带屋脊/檐口/山墙三带的屋顶与檐口板（平顶自带女儿墙），用来给已有建筑补顶。参数 width/depth/style/roof/baseY。'
}
