#!/usr/bin/env python3
"""
Export Moonwood Hollow (temp/scripts/forest_glade.py) into the promo scene.

Outputs a generated TypeScript module with merged, face-culled voxel geometry
for the full 64x64 glade and for a close-up chunk around the spirit tree mouth,
plus a 64x64 heightfield and the breakable cover cells that seal the hollow.

Run: python -I scripts/build-moonwood.py
"""
import base64
import contextlib
import io
import math
import runpy
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GEN = Path("D:/MC/ModCrafting/temp/scripts/forest_glade.py")
OUT = ROOT / "src/lib/moonwoodData.ts"

# Scene origin: centre of the spirit tree's base block (32,29), at ground level 11.
OX, OY, OZ = 32.5, 11.0, 29.5
Q = 16  # position quantum per block

# ---------------------------------------------------------------------------
# Colours (sRGB hex, tuned to the offline preview palette + block additions)
# ---------------------------------------------------------------------------
COLORS = {
    "grass_block": "#7fa858", "moss_block": "#6a8a3e", "podzol": "#75604a",
    "dirt": "#8a6752", "coarse_dirt": "#82695a", "rooted_dirt": "#8a6242",
    "mud": "#453a32", "stone": "#7f7f7f", "tuff": "#6b6b5f",
    "cobblestone": "#777777", "mossy_cobblestone": "#69785a",
    "stone_bricks": "#8a8a86", "chiseled_stone_bricks": "#85857f",
    "cracked_stone_bricks": "#736f6a", "mossy_stone_bricks": "#6f7f5e",
    "mossy_stone_brick_wall": "#6f7f5e", "gravel": "#8a8580",
    "sand": "#d8cd9a", "clay": "#a0a5b0", "water": "#5a97d2",
    "dirt_path": "#96784d", "oak_log": "#9a7444", "dark_oak_log": "#5a4028",
    "stripped_dark_oak_log": "#6d563e", "spruce_log": "#6b4f2a",
    "cherry_log": "#7a4a3a", "pale_oak_log": "#c8c2b4",
    "oak_leaves": "#5c8a3c", "dark_oak_leaves": "#4b7230",
    "azalea_leaves": "#6a8f3e", "flowering_azalea_leaves": "#d98bb0",
    "cherry_leaves": "#e8a7c0", "pale_oak_leaves": "#c2ccb8",
    "spruce_leaves": "#4d6b46", "shroomlight": "#f0a33a",
    "glow_lichen": "#7fb069", "sea_lantern": "#bfe8e0",
    "end_rod": "#f2f2e8", "candle": "#e8d48a", "lantern": "#f0cf72",
    "soul_lantern": "#5ad0d0", "chain": "#4a4a4a", "beacon": "#8ee0e8",
    "iron_block": "#d8d8d8", "light_blue_stained_glass": "#a8d8f0",
    "calcite": "#d8d4ca", "smooth_quartz": "#e8e4d8",
    "white_concrete": "#e9e7e1", "green_concrete": "#3e6a2a",
    "green_terracotta": "#4a6a3a", "red_mushroom_block": "#b04a3a",
    "brown_mushroom_block": "#8a6a45", "mushroom_stem": "#c8b8a0",
    "moss_carpet": "#6d8f3f", "pale_moss_carpet": "#9aa88a",
    "short_grass": "#6f9b43", "tall_grass": "#6f9b43", "fern": "#4f7a32",
    "large_fern": "#4f7a32", "lily_of_the_valley": "#e8f0e0",
    "azure_bluet": "#d8e8f0", "oxeye_daisy": "#f0f0e0",
    "cornflower": "#6a86d8", "blue_orchid": "#4ab8e8", "allium": "#c86ad8",
    "white_tulip": "#f0f0e0", "poppy": "#c84a3a", "dandelion": "#e8d040",
    "pink_petals": "#e8a7c0", "sea_pickle": "#8a9a4a",
    "spore_blossom": "#e89ab8", "sweet_berry_bush": "#4f6a32",
    "azalea": "#5a7d34", "flowering_azalea": "#d98bb0",
    "brown_mushroom": "#8a6a45", "red_mushroom": "#b04a3a",
    "sugar_cane": "#8ab85a", "cave_vines": "#5a8a3a",
    "cave_vines_plant": "#5a8a3a", "vine": "#4a7a32",
    "hanging_roots": "#6a4a2a", "pale_hanging_moss": "#9aa88a",
    "open_eyeblossom": "#e8e0c8", "closed_eyeblossom": "#a89a80",
    "soul_campfire": "#58c8c8", "campfire": "#d8a050", "oak_fence": "#7a5533",
}

LEAVES = {"oak_leaves", "dark_oak_leaves", "azalea_leaves",
          "flowering_azalea_leaves", "cherry_leaves", "pale_oak_leaves",
          "spruce_leaves"}
LOGS = {"oak_log", "dark_oak_log", "stripped_dark_oak_log", "spruce_log",
        "cherry_log", "pale_oak_log", "mushroom_stem"}
GLOW_FULL = {"shroomlight", "sea_lantern", "beacon"}
GLOW_SMALL = {"end_rod", "candle", "lantern", "soul_lantern", "glow_lichen"}
EXCLUDE_RENDER = {"light"}
PARTIAL_PLANTS = {
    "short_grass", "tall_grass", "fern", "large_fern", "lily_of_the_valley",
    "azure_bluet", "oxeye_daisy", "cornflower", "blue_orchid", "allium",
    "white_tulip", "poppy", "dandelion", "pink_petals", "sea_pickle",
    "spore_blossom", "sweet_berry_bush", "azalea", "flowering_azalea",
    "brown_mushroom", "red_mushroom", "sugar_cane", "cave_vines",
    "cave_vines_plant", "vine", "pale_hanging_moss", "hanging_roots",
    "open_eyeblossom", "closed_eyeblossom",
}
CARPETS = {"moss_carpet", "pale_moss_carpet"}
THIN = {"chain", "oak_fence"}
TRANSLUCENT = {"water", "light_blue_stained_glass"}

PLANT_HEIGHT = {
    "short_grass": 0.62, "tall_grass": 0.92, "fern": 0.7, "large_fern": 0.95,
    "lily_of_the_valley": 0.55, "azure_bluet": 0.5, "oxeye_daisy": 0.55,
    "cornflower": 0.55, "blue_orchid": 0.5, "allium": 0.6,
    "white_tulip": 0.55, "poppy": 0.5, "dandelion": 0.5,
    "pink_petals": 0.14, "sea_pickle": 0.35, "spore_blossom": 0.4,
    "sweet_berry_bush": 0.6, "azalea": 0.8, "flowering_azalea": 0.8,
    "brown_mushroom": 0.35, "red_mushroom": 0.4, "sugar_cane": 0.95,
    "cave_vines": 0.9, "cave_vines_plant": 0.9, "vine": 0.95,
    "pale_hanging_moss": 0.9, "hanging_roots": 0.85,
    "open_eyeblossom": 0.4, "closed_eyeblossom": 0.4,
}

# ---------------------------------------------------------------------------
# Generator
# ---------------------------------------------------------------------------
with contextlib.redirect_stdout(io.StringIO()):
    g = runpy.run_path(str(GEN))
    g["main"]()
BLOCKS = g["blocks"]
GROUND = g["ground_y"]
W, H, D = g["W"], g["H"], g["D"]

# The breakable bark plug sealing the spirit-tree hollow (local coords).
COVER = [(x, y, z) for x in range(31, 34) for y in range(11, 16) for z in (31,)]


def h01(*args):
    n = 0
    for i, v in enumerate(args):
        n = (n * 1000003 + (v * 374761393 + i * 668265263)) & 0xFFFFFFFFFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFFFFFFFFFF
    n ^= n >> 16
    return (n & 0xFFFFFFFF) / 0xFFFFFFFF


def short_name(block):
    return block[0].split(":", 1)[1]


def lookup(x, y, z):
    return BLOCKS.get((x, y, z))


def is_opaque(name):
    return (name not in PARTIAL_PLANTS and name not in CARPETS
            and name not in THIN and name not in TRANSLUCENT
            and name not in GLOW_SMALL and name not in EXCLUDE_RENDER
            and name != "water")


def occludes(x, y, z):
    cell = BLOCKS.get((x, y, z))
    return cell is not None and is_opaque(short_name(cell))


def base_color(name):
    if name in COLORS:
        return COLORS[name]
    if "leaves" in name:
        return "#4f7a32"
    if "coral" in name:
        return "#c86a8a"
    if "mushroom" in name:
        return "#8a6a45"
    if "_log" in name or "_wood" in name:
        return "#7a5533"
    if "stone" in name or "deepslate" in name:
        return "#777777"
    if "glass" in name:
        return "#a8d8f0"
    if "concrete" in name:
        return "#c0c0c0"
    return "#b8b8b8"


def hex_rgb(value):
    value = value.lstrip("#")
    return tuple(int(value[i:i + 2], 16) for i in (0, 2, 4))


# face order: +X, -X, +Y, -Y, +Z, -Z
FACE_SHADE = [0.93, 0.86, 1.0, 0.62, 0.97, 0.82]
FACE_NORMAL = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)]
# quad corners per face (CCW from outside), in unit-cube coords
FACE_CORNERS = [
    [(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)],  # +X
    [(0, 0, 1), (0, 1, 1), (0, 1, 0), (0, 0, 0)],  # -X
    [(0, 1, 1), (1, 1, 1), (1, 1, 0), (0, 1, 0)],  # +Y
    [(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)],  # -Y
    [(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)],  # +Z
    [(1, 0, 0), (0, 0, 0), (0, 1, 0), (1, 1, 0)],  # -Z
]
# tangent axes per face (for AO): (axis of corner sign 1, axis of corner sign 2)
FACE_TANGENTS = [(1, 2), (1, 2), (0, 2), (0, 2), (0, 1), (0, 1)]

AO_LEVELS = [0.55, 0.7, 0.85, 1.0]


def add_face(groups, group, x, y, z, rgb, name, face, u_variant, ao=True,
             dims=(1, 1, 1)):
    pos, nor, col, uv, idx = groups[group]
    nx, ny, nz = FACE_NORMAL[face]
    shade = FACE_SHADE[face]
    variance = 0.92 + h01(int(round(x * 4)), int(round(y * 4)), int(round(z * 4)), face + 7) * 0.14
    base_index = len(pos) // 3
    corner_uv = [(0, 0), (1, 0), (1, 1), (0, 1)]
    for corner, c in enumerate(FACE_CORNERS[face]):
        px = x + c[0] * dims[0]
        py = y + c[1] * dims[1]
        pz = z + c[2] * dims[2]
        factor = shade * variance
        if ao:
            t1, t2 = FACE_TANGENTS[face]
            signs = [0, 0, 0]
            signs[t1] = 1 if c[t1] else -1
            signs[t2] = 1 if c[t2] else -1

            def cell(dx, dy, dz):
                return occludes(int(x) + nx + dx, int(y) + ny + dy, int(z) + nz + dz)

            if face in (0, 1):
                s1 = cell(0, signs[1], 0)
                s2 = cell(0, 0, signs[2])
                co = cell(0, signs[1], signs[2])
            elif face in (2, 3):
                s1 = cell(signs[0], 0, 0)
                s2 = cell(0, 0, signs[2])
                co = cell(signs[0], 0, signs[2])
            else:
                s1 = cell(signs[0], 0, 0)
                s2 = cell(0, signs[1], 0)
                co = cell(signs[0], signs[1], 0)
            level = 0 if (s1 and s2) else 3 - (int(s1) + int(s2) + int(co))
            factor *= AO_LEVELS[level]
        pos.extend((int(round((px - OX) * Q)), int(round((py - OY) * Q)),
                    int(round((pz - OZ) * Q))))
        nor.extend((nx * 127, ny * 127, nz * 127))
        col.extend((min(255, int(rgb[0] * factor)),
                    min(255, int(rgb[1] * factor)),
                    min(255, int(rgb[2] * factor))))
        u, v = corner_uv[(corner + u_variant) % 4]
        uv.extend((int(u * 255), int(v * 255)))
    if u_variant % 2 == 0:
        idx.extend((base_index, base_index + 1, base_index + 2,
                    base_index, base_index + 2, base_index + 3))
    else:
        idx.extend((base_index, base_index + 1, base_index + 3,
                    base_index + 2, base_index + 3, base_index + 1))


def add_quad(groups, group, verts, rgb, uvs=None):
    pos, nor, col, uv, idx = groups[group]
    base_index = len(pos) // 3
    for i, (p, n, u, v) in enumerate(verts):
        pos.extend((int(round((p[0] - OX) * Q)), int(round((p[1] - OY) * Q)),
                    int(round((p[2] - OZ) * Q))))
        nor.extend((int(round(n[0] * 127)), int(round(n[1] * 127)), int(round(n[2] * 127))))
        col.extend((min(255, int(rgb[0])), min(255, int(rgb[1])), min(255, int(rgb[2]))))
        uv.extend((int(u * 255), int(v * 255)))
    idx.extend((base_index, base_index + 1, base_index + 2,
                base_index, base_index + 2, base_index + 3))


def new_groups():
    return {name: ([], [], [], [], []) for name in
            ("solid", "log", "leaf", "plant", "carpet", "glow", "glass", "water")}


def add_block(groups, x, y, z, cell):
    name = short_name(cell)
    if name in EXCLUDE_RENDER:
        return
    rgb = hex_rgb(base_color(name))

    if name in LEAVES:
        for face in range(6):
            nx, ny, nz = FACE_NORMAL[face]
            if occludes(x + nx, y + ny, z + nz):
                continue
            add_face(groups, "leaf", x, y, z, rgb, name, face, int(h01(x, y, z) * 4))
        return

    if name in LOGS:
        for face in range(6):
            nx, ny, nz = FACE_NORMAL[face]
            if occludes(x + nx, y + ny, z + nz):
                continue
            add_face(groups, "log", x, y, z, rgb, name, face, int(h01(x, y, z, 3) * 4))
        return

    if name in GLOW_FULL:
        for face in range(6):
            nx, ny, nz = FACE_NORMAL[face]
            if occludes(x + nx, y + ny, z + nz):
                continue
            add_face(groups, "glow", x, y, z, rgb, name, face, 0, ao=False)
        return

    if name in GLOW_SMALL:
        size = {"end_rod": 0.16, "candle": 0.16, "lantern": 0.3,
                "soul_lantern": 0.3, "glow_lichen": 0.2}[name]
        height = {"end_rod": 0.9, "candle": 0.28, "lantern": 0.55,
                  "soul_lantern": 0.5, "glow_lichen": 0.16}[name]
        cx, cz = x + 0.5, z + 0.5
        y0 = y + (1 - height) * 0.5 if name in ("lantern", "soul_lantern") else y + 0.03
        for face in range(6):
            add_face(groups, "glow", cx - size / 2, y0, cz - size / 2,
                     rgb, name, face, 0, ao=False, dims=(size, height, size))
        return

    if name in PARTIAL_PLANTS:
        height = PLANT_HEIGHT.get(name, 0.6)
        cx, cz = x + 0.5, z + 0.5
        width = 0.36 if name not in ("tall_grass", "large_fern") else 0.3
        tint = 0.9 + h01(x, y, z, 5) * 0.2
        rgb2 = tuple(min(255, int(c * tint)) for c in rgb)
        for angle in (0.0, math.pi / 2):
            dx, dz = math.cos(angle) * width, math.sin(angle) * width
            n = (-math.sin(angle), 0, math.cos(angle))
            verts = [
                ((cx - dx, y + 0.02, cz - dz), n, 0, 0),
                ((cx + dx, y + 0.02, cz + dz), n, 1, 0),
                ((cx + dx, y + height, cz + dz), n, 1, 1),
                ((cx - dx, y + height, cz - dz), n, 0, 1),
            ]
            add_quad(groups, "plant", verts, rgb2)
        return

    if name in CARPETS:
        top = y + 0.08 if name == "moss_carpet" else y + 0.1
        cx, cz = x + 0.5, z + 0.5
        verts = [
            ((cx - 0.5, top, cz - 0.5), (0, 1, 0), 0, 0),
            ((cx + 0.5, top, cz - 0.5), (0, 1, 0), 1, 0),
            ((cx + 0.5, top, cz + 0.5), (0, 1, 0), 1, 1),
            ((cx - 0.5, top, cz + 0.5), (0, 1, 0), 0, 1),
        ]
        add_quad(groups, "carpet", verts, rgb)
        return

    if name in THIN:
        w = 0.06 if name == "chain" else 0.1
        for face in range(6):
            add_face(groups, "solid", x + 0.5 - w, y, z + 0.5 - w,
                     rgb, name, face, 0, ao=False, dims=(w * 2, 1, w * 2))
        return

    if name == "water":
        above = lookup(x, y + 1, z)
        if above is not None and short_name(above) == "water":
            return
        cx, cz = x + 0.5, z + 0.5
        top = y + 0.88
        verts = [
            ((cx - 0.5, top, cz - 0.5), (0, 1, 0), 0, 0),
            ((cx + 0.5, top, cz - 0.5), (0, 1, 0), 1, 0),
            ((cx + 0.5, top, cz + 0.5), (0, 1, 0), 1, 1),
            ((cx - 0.5, top, cz + 0.5), (0, 1, 0), 0, 1),
        ]
        add_quad(groups, "water", verts, rgb)
        return

    if name == "light_blue_stained_glass":
        for face in range(6):
            nx, ny, nz = FACE_NORMAL[face]
            if occludes(x + nx, y + ny, z + nz):
                continue
            add_face(groups, "glass", x, y, z, rgb, name, face, 0, ao=False)
        return

    # generic full cube
    for face in range(6):
        nx, ny, nz = FACE_NORMAL[face]
        if occludes(x + nx, y + ny, z + nz):
            continue
        add_face(groups, "solid", x, y, z, rgb, name, face, int(h01(x, y, z, 9) * 4))


def build(bounds=None):
    groups = new_groups()
    min_x, min_y, min_z, max_x, max_y, max_z = bounds or (-1e9, -1e9, -1e9, 1e9, 1e9, 1e9)
    count = 0
    for (x, y, z), cell in BLOCKS.items():
        if not (min_x <= x <= max_x and min_y <= y <= max_y and min_z <= z <= max_z):
            continue
        count += 1
        add_block(groups, x, y, z, cell)
    return groups, count


def encode_groups(groups):
    out = []
    for name, (pos, nor, col, uv, idx) in groups.items():
        if not idx:
            out.append(f'  {name}: {{ positions: "", normals: "", colors: "", uvs: "", indices: "", count: 0 }},')
            continue
        pos_b = base64.b64encode(struct.pack("<%dh" % len(pos), *pos)).decode()
        nor_b = base64.b64encode(struct.pack("<%db" % len(nor), *nor)).decode()
        col_b = base64.b64encode(bytes(min(255, max(0, c)) for c in col)).decode()
        uv_b = base64.b64encode(bytes(min(255, max(0, c)) for c in uv)).decode()
        idx_b = base64.b64encode(struct.pack("<%dI" % len(idx), *idx)).decode()
        out.append(
            f'  {name}: {{ positions: "{pos_b}", normals: "{nor_b}", '
            f'colors: "{col_b}", uvs: "{uv_b}", indices: "{idx_b}", count: {len(idx)} }},'
        )
    return "\n".join(out)


full, full_count = build()
# Close-up chunk around the mouth: 22x29x18 local cells.
mouth, mouth_count = build((22, 8, 26, 43, 36, 43))

print("full blocks", full_count, "faces",
      sum(len(v[4]) // 6 for v in full.values()))
print("mouth blocks", mouth_count, "faces",
      sum(len(v[4]) // 6 for v in mouth.values()))

heights = []
for x in range(W):
    for z in range(D):
        heights.append(max(-128, min(127, GROUND[(x, z)] + 1 - 11)))
height_b64 = base64.b64encode(struct.pack("<%db" % len(heights), *heights)).decode()

cover_rows = []
for (x, y, z) in COVER:
    tint = 0.9 + h01(x, y, z, 11) * 0.16
    r, gg, b = hex_rgb("#463222")
    cover_rows.append(
        '  { x: %.1f, y: %.1f, z: %.1f, color: "#%02x%02x%02x" },' % (
            x - OX, y - OY, z - OZ,
            min(255, int(r * tint)), min(255, int(gg * tint)), min(255, int(b * tint)))
    )

ts = f'''// AUTO-GENERATED by scripts/build-moonwood.py — do not edit by hand.
// Moonwood Hollow (64x64, 63351 blocks) merged voxel geometry, scene origin at
// the spirit tree base. Positions are int16 in 1/{Q} block units; normals int8;
// colours uint8 sRGB; UVs uint8; indices uint32. Decode with moonwood.ts.
export type MoonwoodGroup = {{
  positions: string;
  normals: string;
  colors: string;
  uvs: string;
  indices: string;
  count: number;
}};

export const MOONWOOD_ORIGIN = [{OX}, {OY}, {OZ}] as const;
export const MOONWOOD_SIZE = [{W}, {H}, {D}] as const;
export const MOONWOOD_QUANT = {Q};

export const MOONWOOD_FULL: Record<string, MoonwoodGroup> = {{
{encode_groups(full)}
}};

export const MOONWOOD_MOUTH: Record<string, MoonwoodGroup> = {{
{encode_groups(mouth)}
}};

export const MOONWOOD_HEIGHTS = "{height_b64}";

export const MOONWOOD_COVER = [
{chr(10).join(cover_rows)}
] as const;
'''

OUT.write_text(ts, encoding="utf-8")
print("wrote", OUT, OUT.stat().st_size, "bytes")
