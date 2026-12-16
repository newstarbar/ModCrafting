/**
 * The design rules an Agent needs before it writes a BuildSpec.
 *
 * `lintBuild` catches mechanical failures (a bare cube, a floating eave, a flat
 * wall). This is the other half: what makes a build read as hand-made rather than
 * extruded. It is returned by `fabric_build_workspace` so the guidance arrives in
 * the same context as the schema, instead of sitting in a document nobody opens.
 *
 * The observation order is deliberately front-loaded: massing and silhouette decide
 * whether a build reads at all, and no amount of texture work rescues a bad box.
 * Wording and structure are ours; the method is standard architectural analysis.
 */
export const BUILD_GUIDE = {
  order: [
    '剪影：先看轮廓。房子不该是一个盒子——拆成 2–5 个体量（主屋 + 侧翼 + 塔楼 + 门廊），让屋顶有高低。',
    '明暗：屋顶和挑檐要在墙面投下阴影。没有阴影的面就是一块平板，无论贴什么材质。',
    '色相：主材 60%、次材 30%、点缀 10%。木石对比靠明度差，不靠颜色数量。',
    '纵深：墙面至少三层——结构（柱/梁/墙角）凸出 1 格、填充退后、门窗内凹 1 格。',
    '纹理：同一材质换用变体（原木/木板/去皮/台阶）制造细节，不要用随机混色。',
    '细部：最后才加栅栏、灯笼、花盆、烟囱。它们只加分，不救结构。'
  ],
  rules: [
    '台基：建筑不要直接压在地面上。底部 1–2 层用石质材料，比墙体宽 1 格。',
    '层高：可走动的楼层净高至少 3 格；2 格高的房间看起来像箱子。',
    '屋顶：坡屋顶的抬高高度接近墙高（至少 1/3），出檐 1–2 格。平顶必须有女儿墙。',
    '门窗比例：门 2 格高、宽 1–2；窗宽 1、高 2，成对或成列对齐，不要单独一扇。',
    '墙角：用原木或石柱包角，让两个面在转角处断开，避免“贴纸”感。',
    '对齐：同一面墙上的窗、梁、层线共用同一个网格；错 1 格比缺 1 格更明显。'
  ],
  amateur: [
    ['一个方块盒子加一扇门', '拆体量、加坡屋顶、加台基和墙角柱'],
    ['整面墙一种方块', '柱梁凸出 1 格、门窗内凹 1 格、层间加腰线'],
    ['平顶或一层薄顶', '用 roof 生成坡屋顶，抬高 ≥ 墙高 1/3，出檐 1–2'],
    ['窗户随手放', '按 3 格间距成列，同一层同一高度'],
    ['材质越多越好', '3–5 种主材，60-30-10，靠明度差对比'],
    ['屋顶直接扣在墙上', '墙顶加一层楼板/檐口，屋顶压在上面'],
    ['房子悬空或只有四壁', '先做完整台基与地板，再砌墙，最后收顶']
  ],
  workflow: [
    'template 或 generate 拿一份能编译的 spec，不要从空白 JSON 开始。',
    '先定体量与屋顶（box + roof），validate 看 FLOATING / NO_ROOF / ROOF_SHALLOW。',
    '再开门窗、加墙角柱和台基，validate 看 FLAT_WALL / WINDOW 相关提示。',
    '最后用 replace 做风化（chance 0.05–0.2），preview 看四个视图，再 save。'
  ]
} as const

/** One line per generator, so the tool description and `template` agree. */
export const GENERATOR_HINTS: Record<string, string> = {
  cottage: '可入内的小屋：石基、3 格净高、门与两级台阶、对齐窗、坡屋顶、烟囱，室内有床/箱子/工作台/熔炉/书架/桌椅/吊灯/地毯/花盆。参数 width/depth/style/roof/door/chimney。',
  manor: '大型建筑群：石板庭院、北侧大厅、东西两翼、南门墙、路径、水井、灯柱与橡树，三栋建筑均可入内。参数 style。',
  terrain: '可进游戏落地的地形地块：起伏草地、土层与岩层、沙岸池塘、蜿蜒小径、橡树与花。参数 width/depth/seed。',
  tower: '方形塔楼：台基、四层墙、箭窗、平顶女儿墙。参数 width/storeys/style。',
  cone: '圆形塔楼加锥形屋顶：台基、圆筒墙、逐层收窄的锥顶。参数 width/storeys/style。',
  wall: '城墙：双层墙身、步道、女儿墙垛口、可选门洞。参数 length/height/gate。',
  arch: '独立拱门：两端墙墩加半圆拱。参数 length（跨度）。',
  roof: '只生成屋顶与檐口板，用来给已有建筑补顶。参数 width/depth/style/roof。'
}
