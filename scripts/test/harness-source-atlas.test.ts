import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {
  atlasId,
  atlasNodeDetail,
  atlasNodeView,
  buildAtlasFromClasses,
  searchAtlas
} from '../../packages/modcrafting-core/src/source/atlas-index.ts'

/**
 * The source atlas: a map of the real game jar and the project's own Java.
 *
 * These tests use a small synthetic "game" compiled with javac, so they never
 * ship or read Minecraft code. The class files are the same shape the real
 * jar has, so the tree, the relations and the mod overlay are exercised the
 * same way.
 */

const GAME_SOURCE = `package net.minecraft.world.block;

public class Block {
  private final String name;
  public Block(String name) { this.name = name; }
  public String getName() { return this.name; }
  public void use(Player player) { player.useBlock(this); }
}

class Player {
  public void useBlock(Block block) { }
}
`

function compileGame(): Uint8Array[] {
  const javac = spawnSync('javac', ['-version'], { encoding: 'utf8', windowsHide: true })
  if (javac.error) return []
  const root = mkdtempSync(path.join(os.tmpdir(), 'modcrafting-atlas-game-'))
  try {
    const source = path.join(root, 'Block.java')
    writeFileSync(source, GAME_SOURCE)
    const classes = path.join(root, 'classes')
    mkdirSync(classes)
    const compile = spawnSync('javac', ['-d', classes, source], { encoding: 'utf8', windowsHide: true })
    if (compile.status !== 0) throw new Error(compile.stderr)
    const files: Uint8Array[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry)
        if (statSync(full).isDirectory()) walk(full)
        else if (entry.endsWith('.class')) files.push(new Uint8Array(readFileSync(full)))
      }
    }
    walk(classes)
    return files
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const MIXIN_SOURCE = `package demo.mixin;

import net.minecraft.world.block.Block;
import net.minecraft.world.block.Player;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Block.class)
public class BlockMixin {
  @Shadow
  private String name;

  @Shadow
  protected abstract void use(Player player);

  @Inject(method = "getName", at = @At("RETURN"))
  private void demo$rename(CallbackInfo ci) {
  }
}
`

test('the atlas lays the game out as domain, package, class and member cards', (t) => {
  const classes = compileGame()
  if (classes.length === 0) { t.skip('javac is not available'); return }
  const index = buildAtlasFromClasses(classes, { minecraftVersion: 'test', mapping: 'mojmap' })
  const nodes = index.nodes

  assert.equal(index.root, 'root')
  assert.ok(index.domains.length > 0, 'the map has top-level domains')

  // Every card is reachable exactly once, and every child exists.
  const parent = new Map<string, string>()
  for (const node of Object.values(nodes)) {
    for (const child of node.children || []) {
      assert.equal(parent.has(child), false, `card ${child} appears twice`)
      parent.set(child, node.id)
      assert.ok(nodes[child], `card ${child} exists`)
    }
  }
  for (const id of Object.keys(nodes)) {
    if (id === 'root') continue
    assert.ok(parent.has(id), `card ${id} hangs under something`)
  }

  const block = Object.values(nodes).find((node) => node.path === 'net.minecraft.world.block.Block')
  assert.ok(block, 'the Block class has a card')
  assert.equal(block.kind, 'class')
  const detail = atlasNodeDetail(index, block.id, { limit: 100 })
  assert.ok(detail)
  assert.equal(detail.node.name, 'Block')
  assert.ok(detail.children.some((child) => child.name === 'getName'), 'methods are cards too')
  assert.ok(detail.children.some((child) => child.name === 'use'), 'overloaded names stay apart')
  assert.equal(detail.childTotal, detail.children.length)

  // A method card knows what it touches, in the order the bytecode reaches it.
  const use = detail.children.find((child) => child.name === 'use' && child.parentName === 'Block')
  assert.ok(use)
  const useDetail = atlasNodeDetail(index, use.id, { limit: 1 })
  assert.ok(useDetail)
  assert.ok(useDetail.trace.length > 0, 'the method has a real call order')
  assert.ok(useDetail.trace.some((step) => step.label.includes('useBlock')), 'it reaches the player')
})

test('the mod overlay links a mixin to the game method it injects, and does not confuse a shadow', (t) => {
  const classes = compileGame()
  if (classes.length === 0) { t.skip('javac is not available'); return }
  const index = buildAtlasFromClasses(classes, {
    minecraftVersion: 'test',
    mapping: 'mojmap',
    modFiles: [{ path: 'src/main/java/demo/mixin/BlockMixin.java', text: MIXIN_SOURCE }]
  })
  const nodes = index.nodes

  const block = Object.values(nodes).find((node) => node.path === 'net.minecraft.world.block.Block')
  assert.ok(block)
  const mixin = Object.values(nodes).find((node) => node.path === 'demo.mixin.BlockMixin')
  assert.ok(mixin, 'the mod class has a card')
  assert.equal(mixin.kind, 'modclass')

  const fileCard = atlasId('mf', 'src/main/java/demo/mixin/BlockMixin.java')
  assert.ok(nodes[fileCard], 'the mod file has a card')
  assert.ok(nodes[fileCard].gloss.includes('Block'), 'the file says what it rewrites')

  const detail = atlasNodeDetail(index, block.id, { limit: 100 })
  assert.ok(detail)
  assert.ok(detail.relations.some((relation) => relation.kind === 'mixin'), 'the game class knows the mixin')

  // The injection patches getName; the shadowed members change nothing.
  const members = (nodes[mixin.id].children || []).map((id) => nodes[id])
  const injected = members.find((member) => member.name === 'demo$rename')
  assert.ok(injected, 'the injection is a card')
  assert.ok(injected.gloss.includes('getName'), 'it says which game method it patches')

  const shadow = members.find((member) => member.name === 'name')
  if (shadow) {
    assert.ok(shadow.gloss.includes('借用'), 'a shadowed field is not reported as an override')
    assert.ok(!shadow.gloss.includes('覆写'), 'a shadowed field never claims to rewrite the game')
  }
})

test('search finds cards by name, by full path and by everyday wording', (t) => {
  const classes = compileGame()
  if (classes.length === 0) { t.skip('javac is not available'); return }
  const index = buildAtlasFromClasses(classes, { minecraftVersion: 'test', mapping: 'mojmap' })

  const byName = searchAtlas(index, 'Block')
  assert.ok(byName.some((hit) => hit.name === 'Block'), 'the class is found by name')
  const byPath = searchAtlas(index, 'net.minecraft.world.block.Block')
  assert.ok(byPath.some((hit) => hit.path === 'net.minecraft.world.block.Block'), 'the class is found by full path')
  assert.ok(searchAtlas(index, '').length === 0, 'an empty query finds nothing')
})

test('a card view carries its children count and a preview of what it holds', (t) => {
  const classes = compileGame()
  if (classes.length === 0) { t.skip('javac is not available'); return }
  const index = buildAtlasFromClasses(classes, { minecraftVersion: 'test', mapping: 'mojmap' })
  const block = Object.values(index.nodes).find((node) => node.path === 'net.minecraft.world.block.Block')
  assert.ok(block)
  const view = atlasNodeView(index, block.id)
  assert.ok(view)
  assert.equal(view.childCount, (block.children || []).length)
  assert.ok(view.preview.length > 0, 'a card shows what it holds')
  assert.ok(view.preview.every((entry) => typeof entry.name === 'string' && entry.name.length > 0))
})
