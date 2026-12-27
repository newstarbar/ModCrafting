import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  collectCompiledClasses,
  ensureHeadlessHarness,
  executeGameTest,
  hotswapViaJdwp,
  pickLoopbackPort,
  scaffoldCodeFirstMod,
  SystemToolchainProvider,
  writeJdwpInitScript,
  type GameAssertion,
  type GameTestSpec
} from '../../packages/modcrafting-core/src/index.ts'

const repoRoot = path.resolve(import.meta.dirname, '../..')

function makeSpec(assertion: GameAssertion): GameTestSpec {
  return {
    version: 2,
    id: 'observer_v2_unlocked',
    featureType: 'player_interaction',
    subject: {},
    setup: [],
    actions: [{ type: 'wait', ms: 10 }],
    assertions: [assertion],
    cleanup: []
  }
}

test('Observer V2 unlocks fresh-cursor HUD/render/combat traces, command_result, and live server entity tags', async () => {
  let snapCount = 0
  const adapter = (overrides: { before?: Record<string, unknown>; after?: Record<string, unknown>; commandResult?: number } = {}) => ({
    snapshot: async () => {
      snapCount += 1
      const isBefore = snapCount <= 2
      const base: Record<string, unknown> = {
        ok: true,
        requestId: `req_${snapCount}`,
        observedAt: 1000 + snapCount * 50,
        worldName: 'ModCrafting Test World',
        entityTagSource: 'integrated_server',
        traceCursors: { hudTrace: isBefore ? 10 : 12, renderTrace: isBefore ? 5 : 6, combatTrace: isBefore ? 2 : 3 },
        hudTrace: isBefore
          ? [{ sequence: 9, text: 'stale banner' }]
          : [{ sequence: 9, text: 'stale banner' }, { sequence: 11, text: 'Mana: 85/100' }],
        renderTrace: isBefore ? [] : [{ sequence: 6, entityType: 'star_forge:golem', rendererClass: 'GolemRenderer' }],
        combatTrace: isBefore ? [] : [{ sequence: 3, victimType: 'minecraft:zombie', killed: true }],
        entities: [{ type: 'minecraft:pig', name: 'Tagged Pig', tags: ['boss_minion'], health: 20 }]
      }
      return { ok: true, data: { ...base, ...(isBefore ? overrides.before : overrides.after) } }
    },
    action: async (act: { type: string; command?: string }) => {
      if (act.type === 'command') {
        return { ok: true, data: { ok: true, executed: true, result: overrides.commandResult ?? 3 } }
      }
      return { ok: true, data: { ok: true } }
    }
  })

  // 1. Fresh HUD text passes; stale HUD text before cursor FAILS (cannot false-PASS!)
  snapCount = 0
  const hudPass = await executeGameTest(makeSpec({ type: 'hud_text', text: 'Mana: 85', match: 'contains' }), adapter(), '0.5.0', 'live')
  assert.equal(hudPass.verdict, 'PASS')

  snapCount = 0
  const hudStale = await executeGameTest(makeSpec({ type: 'hud_text', text: 'stale banner', match: 'contains' }), adapter(), '0.5.0', 'live')
  assert.equal(hudStale.verdict, 'FAIL', 'stale pre-action HUD text must NOT pass')

  // 2. Fresh renderTrace & combatTrace snapshot_value assertions pass
  snapCount = 0
  const renderPass = await executeGameTest(
    makeSpec({ type: 'snapshot_value', source: 'renderTrace', pointer: '/0/rendererClass', equals: 'GolemRenderer' }),
    adapter(),
    '0.5.0',
    'live'
  )
  assert.equal(renderPass.verdict, 'PASS')

  snapCount = 0
  const combatPass = await executeGameTest(
    makeSpec({ type: 'snapshot_value', source: 'combatTrace', pointer: '/0/killed', equals: true }),
    adapter(),
    '0.5.0',
    'live'
  )
  assert.equal(combatPass.verdict, 'PASS')

  // 3. command_result assertion checks numeric server return value
  snapCount = 0
  const cmdPass = await executeGameTest(makeSpec({ type: 'command_result', command: 'execute if entity @e[tag=boss_minion]', minResult: 1 }), adapter({ commandResult: 2 }), '0.5.0', 'live')
  assert.equal(cmdPass.verdict, 'PASS')

  snapCount = 0
  const cmdFail = await executeGameTest(makeSpec({ type: 'command_result', command: 'execute if entity @e[tag=missing]', minResult: 1 }), adapter({ commandResult: 0 }), '0.5.0', 'live')
  assert.equal(cmdFail.verdict, 'FAIL')

  // 4. Live entity_exists with server command tag passes when entityTagSource === 'integrated_server'
  snapCount = 0
  const tagPass = await executeGameTest(makeSpec({ type: 'entity_exists', entityType: 'minecraft:pig', tag: 'boss_minion', exists: true }), adapter(), '0.5.0', 'live')
  assert.equal(tagPass.verdict, 'PASS')

  // 5. Missing entityTagSource (legacy client-only snapshot) still stays safely INCONCLUSIVE
  snapCount = 0
  const tagLegacy = await executeGameTest(makeSpec({ type: 'entity_exists', entityType: 'minecraft:pig', tag: 'boss_minion', exists: true }), adapter({ after: { entityTagSource: 'client' } }), '0.5.0', 'live')
  assert.equal(tagLegacy.verdict, 'INCONCLUSIVE')
  assert.equal(tagLegacy.code, 'CAPABILITY_UNAVAILABLE')
})

test('SystemToolchainProvider uses controlled Gradle Daemon for build tasks and --no-daemon for runClient', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mc-daemon-test-'))
  try {
    mkdirSync(path.join(dir, 'src/main/resources'), { recursive: true })
    mkdirSync(path.join(dir, 'gradle/wrapper'), { recursive: true })
    writeFileSync(path.join(dir, 'src/main/resources/fabric.mod.json'), JSON.stringify({ schemaVersion: 1, id: 'demo', version: '1.0.0' }))
    writeFileSync(path.join(dir, 'gradle.properties'), 'minecraft_version=1.21.4\n')
    writeFileSync(path.join(dir, 'gradle/wrapper/gradle-wrapper.properties'), 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.5.0-bin.zip\n')
    writeFileSync(path.join(dir, 'gradlew.bat'), '@echo off\r\necho ARGS=%*\r\nexit /b 0\r\n')
    writeFileSync(path.join(dir, 'gradlew'), '#!/bin/sh\necho "ARGS=$*"\nexit 0\n', { mode: 0o755 })

    class StubProvider extends SystemToolchainProvider {
      async status() {
        return { ok: true, platform: process.platform, node: process.version, java: { ok: true }, gradleWrapper: true, target: { minecraft: '1.21.4' }, remediation: [] }
      }
    }
    const runTask = async (task: string) => {
      let out = ''
      const child = await new StubProvider().startGradle(dir, task, { onLog: (_, t) => { out += t } })
      await new Promise<void>((res, rej) => { child.once('error', rej); child.once('close', () => res()) })
      return out
    }
    const compileOut = await runTask('compileJava')
    assert.match(compileOut, /compileJava --daemon -Dorg\.gradle\.daemon\.idletimeout=300000/)
    const runClientOut = await runTask('runClient')
    assert.match(runClientOut, /runClient --no-daemon/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ensureHeadlessHarness supports Fabric 1.21.4 Mojmap and NeoForge 1.21.4', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'mc-headless-multi-'))
  const stubWrapper = {
    batch: '@echo off\r\nexit /b 0\r\n',
    properties: 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.5.0-bin.zip\n',
    jarBase64: Buffer.from('PK\x05\x06' + '\0'.repeat(18)).toString('base64')
  }
  try {
    const fabricDir = path.join(root, 'fabric_mojmap')
    await scaffoldCodeFirstMod({ projectPath: fabricDir, modId: 'star_forge', modName: 'Star Forge', loader: 'fabric', minecraft: '1.21.4', mappings: 'mojmap', wrapper: stubWrapper })
    const fabricRes = ensureHeadlessHarness(fabricDir)
    assert.equal(fabricRes.task, 'runGameTest')
    assert.equal(fabricRes.mapping, 'mojmap')
    const fabricJava = readFileSync(path.join(fabricDir, 'src/gametest/java/com/modcrafting/gametest/ModCraftingGameTest.java'), 'utf8')
    assert.match(fabricJava, /net\.minecraft\.core\.registries\.BuiltInRegistries/)
    assert.match(fabricJava, /GameTestHelper/)

    const neoDir = path.join(root, 'neoforge_mod')
    await scaffoldCodeFirstMod({ projectPath: neoDir, modId: 'neo_forge', modName: 'Neo Forge', loader: 'neoforge', minecraft: '1.21.4', wrapper: stubWrapper })
    const neoRes = ensureHeadlessHarness(neoDir)
    assert.equal(neoRes.task, 'runGameTestServer')
    assert.equal(neoRes.mapping, 'mojmap')
    const neoJava = readFileSync(path.join(neoDir, 'src/main/java/com/modcrafting/gametest/ModCraftingGameTest.java'), 'utf8')
    assert.match(neoJava, /@GameTestHolder\("neo_forge"\)/)
    const neoGradle = readFileSync(path.join(neoDir, 'build.gradle'), 'utf8')
    assert.match(neoGradle, /runGameTestServer/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Observer V2 bridge-mod includes dual-layer experimental test-world bypass and atomic bridge discovery', () => {
  const mixinConfig = JSON.parse(readFileSync(path.join(repoRoot, 'bridge-mod/src/client/resources/modcrafting_observer.mixins.json'), 'utf8'))
  assert.ok(mixinConfig.client.includes('IntegratedServerLoaderMixin'))
  const mixinSrc = readFileSync(path.join(repoRoot, 'bridge-mod/src/client/java/com/modcrafting/observer/mixin/IntegratedServerLoaderMixin.java'), 'utf8')
  assert.match(mixinSrc, /showBackupPromptScreen/)
  assert.match(mixinSrc, /tryLoad/)
  assert.match(mixinSrc, /GamePreparation\.TEST_WORLD/)
  assert.match(mixinSrc, /GamePreparation\.isAutoAcceptAllowed/)

  const prepSrc = readFileSync(path.join(repoRoot, 'bridge-mod/src/client/java/com/modcrafting/observer/GamePreparation.java'), 'utf8')
  assert.match(prepSrc, /BackupPromptScreen/)
  assert.match(prepSrc, /selectWorld\.backupQuestion\.experimental/)
  assert.match(prepSrc, /selectWorld\.backupSkip/)
  assert.match(prepSrc, /lastConfirmedScreen/)

  const httpSrc = readFileSync(path.join(repoRoot, 'bridge-mod/src/client/java/com/modcrafting/observer/BridgeHttpServer.java'), 'utf8')
  assert.match(httpSrc, /ATOMIC_MOVE/)
})

test('Live JDWP HotSwap redefines method bodies in a real JDK 21 JVM and reports schema changes cleanly', async (t) => {
  const javaHome = process.env.JAVA_HOME
  const javacBin = javaHome ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac') : ''
  const javaBin = javaHome ? path.join(javaHome, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : ''
  if (!javaHome || !existsSync(javacBin) || !existsSync(javaBin)) {
    t.skip('JAVA_HOME with JDK 21 javac/java not present')
    return
  }

  const root = mkdtempSync(path.join(os.tmpdir(), 'mc-jdwp-live-'))
  const classesDir = path.join(root, 'build', 'classes', 'java', 'main')
  const srcDir = path.join(root, 'src')
  mkdirSync(classesDir, { recursive: true })
  mkdirSync(srcDir, { recursive: true })

  const jdwpPort = await pickLoopbackPort()
  assert.ok(jdwpPort > 0)
  const initScript = writeJdwpInitScript(path.join(root, 'game'), jdwpPort)
  assert.match(readFileSync(initScript, 'utf8'), new RegExp(`127\\.0\\.0\\.1:${jdwpPort}`))

  const targetJava = path.join(srcDir, 'HotTarget.java')
  writeFileSync(targetJava, `
public class HotTarget {
    public static String greet() { return "V1_ORIGINAL"; }
    public static void main(String[] args) throws Exception {
        for (int i = 0; i < 60; i++) {
            System.out.println("TICK:" + greet());
            System.out.flush();
            Thread.sleep(150);
        }
    }
}
`, 'utf8')
  execFileSync(javacBin, ['-d', classesDir, targetJava], { windowsHide: true })

  const child = spawn(javaBin, [
    `-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:${jdwpPort}`,
    '-cp', classesDir,
    'HotTarget'
  ], { windowsHide: true })

  let stdout = ''
  child.stdout.on('data', (chunk) => { stdout += String(chunk) })

  try {
    // Wait until JVM prints V1_ORIGINAL
    const deadline = Date.now() + 8000
    while (!stdout.includes('TICK:V1_ORIGINAL') && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 80))
    }
    assert.ok(stdout.includes('TICK:V1_ORIGINAL'), `JVM failed to start: ${stdout}`)

    // Edit method body to V2_HOTSWAPPED and recompile
    writeFileSync(targetJava, `
public class HotTarget {
    public static String greet() { return "V2_HOTSWAPPED"; }
    public static void main(String[] args) throws Exception {
        for (int i = 0; i < 60; i++) {
            System.out.println("TICK:" + greet());
            System.out.flush();
            Thread.sleep(150);
        }
    }
}
`, 'utf8')
    execFileSync(javacBin, ['-d', classesDir, targetJava], { windowsHide: true })
    const compiled = collectCompiledClasses(root)
    assert.equal(compiled.length, 1)
    assert.equal(compiled[0].className, 'HotTarget')

    const res = await hotswapViaJdwp({ javaHome, jdwpPort, classes: compiled, cacheDir: path.join(root, 'cache') })
    assert.equal(res.ok, true, `Expected JDWP HotSwap OK: ${JSON.stringify(res)}`)
    assert.deepEqual(res.redefined, ['HotTarget'])

    const swapDeadline = Date.now() + 5000
    while (!stdout.includes('TICK:V2_HOTSWAPPED') && Date.now() < swapDeadline) {
      await new Promise((r) => setTimeout(r, 80))
    }
    assert.ok(stdout.includes('TICK:V2_HOTSWAPPED'), `Running JVM never observed redefined bytecode: ${stdout}`)

    // Now make a structural change (add a new field) -> must cleanly return HOTSWAP_SCHEMA_CHANGED
    writeFileSync(targetJava, `
public class HotTarget {
    private static int NEW_SCHEMA_FIELD = 42;
    public static String greet() { return "V3_" + NEW_SCHEMA_FIELD; }
    public static void main(String[] args) throws Exception {
        for (int i = 0; i < 60; i++) {
            System.out.println("TICK:" + greet());
            System.out.flush();
            Thread.sleep(150);
        }
    }
}
`, 'utf8')
    execFileSync(javacBin, ['-d', classesDir, targetJava], { windowsHide: true })
    const schemaRes = await hotswapViaJdwp({ javaHome, jdwpPort, classes: collectCompiledClasses(root), cacheDir: path.join(root, 'cache') })
    assert.equal(schemaRes.ok, false)
    assert.equal(schemaRes.code, 'HOTSWAP_SCHEMA_CHANGED')
    assert.equal(schemaRes.restartRequired, true)
  } finally {
    child.kill()
    await new Promise((r) => setTimeout(r, 150))
    rmSync(root, { recursive: true, force: true })
  }
})
