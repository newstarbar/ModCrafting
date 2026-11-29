import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { SystemToolchainProvider, javaMajorSatisfies, requiredJavaMajor } from '../../packages/modcrafting-core/src/node.ts'

test('the Java requirement is derived from the project target, not the shipped JDK', () => {
  assert.equal(requiredJavaMajor({ loader: 'forge', minecraftVersion: '1.20.1' }), 17)
  assert.equal(requiredJavaMajor({ loader: 'fabric', minecraftVersion: '1.21.4' }), 21)
  assert.equal(requiredJavaMajor({ loader: 'fabric', minecraftVersion: '26.3' }), 25)
  assert.equal(requiredJavaMajor({ loader: 'neoforge', minecraftVersion: '26.1' }), 25)
  assert.equal(requiredJavaMajor(undefined), 21, 'a project without a target keeps the shipped default')
})

test('a project that only declares a version still gets the right JDK floor', () => {
  assert.equal(requiredJavaMajor({ minecraftVersion: '1.20.1' }), 17)
  assert.equal(requiredJavaMajor({ minecraftVersion: '26.3' }), 25)
})

test('Forge 26.x is refused before JDK resolution instead of using an incompatible Gradle', () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const project = path.join(mkdtempSync(path.resolve('temp/toolchain-')), 'project')
  mkdirSync(path.join(project, 'src', 'main', 'resources', 'META-INF'), { recursive: true })
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=26.1\nforge_version=64.0.0\n')
  writeFileSync(path.join(project, 'src', 'main', 'resources', 'META-INF', 'mods.toml'), 'modLoader = "javafml"\nloaderVersion = "[25,)"\n[[mods]]\nmodId = "forge_probe"\n')
  const provider = new SystemToolchainProvider()
  assert.throws(() => provider.preflight(project), (error: unknown) => {
    const failure = error as { code?: string; message?: string }
    assert.equal(failure.code, 'ENVIRONMENT_UNAVAILABLE')
    assert.match(String(failure.message), /ForgeGradle/)
    return true
  })
})

test('preflight refuses a project whose wrapper still runs the wrong Gradle', () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const project = path.join(mkdtempSync(path.resolve('temp/toolchain-wrapper-')), 'project')
  mkdirSync(path.join(project, 'src', 'main', 'resources', 'META-INF'), { recursive: true })
  mkdirSync(path.join(project, 'gradle', 'wrapper'), { recursive: true })
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=1.20.1\nforge_version=47.4.28\n')
  writeFileSync(path.join(project, 'gradle', 'wrapper', 'gradle-wrapper.properties'), 'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.5.0-bin.zip\n')
  writeFileSync(path.join(project, 'src', 'main', 'resources', 'META-INF', 'mods.toml'), 'modLoader = "javafml"\nloaderVersion = "[47,)"\n[[mods]]\nmodId = "forge_probe"\n')
  const provider = new SystemToolchainProvider()
  assert.throws(() => provider.preflight(project), (error: unknown) => {
    const failure = error as { code?: string; message?: string }
    assert.equal(failure.code, 'WRAPPER_GRADLE_MISMATCH')
    assert.match(String(failure.message), /8\.10\.2/)
    return true
  })
})

test('a usable configured JDK survives an unrelated broken JAVA_HOME', (t) => {
  const home = process.env.JAVA_HOME
  if (!home || !existsSync(path.join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'))) return t.skip('no local JDK to configure')
  mkdirSync(path.resolve('temp'), { recursive: true })
  const data = mkdtempSync(path.resolve('temp/toolchain-precedence-'))
  writeFileSync(path.join(data, 'toolchain.json'), JSON.stringify({ version: 1, javaHome: home }))
  const previous = process.env.JAVA_HOME
  process.env.JAVA_HOME = path.join(data, 'missing-jdk')
  try {
    const status = new SystemToolchainProvider(data).resolveJavaSync(17)
    assert.equal(status.ok, true, status.error)
  } finally { process.env.JAVA_HOME = previous }
})

test('a malformed JDK is reported as unavailable instead of crashing the probe', async () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const home = path.join(mkdtempSync(path.resolve('temp/toolchain-broken-')), 'jdk')
  mkdirSync(path.join(home, 'bin'), { recursive: true })
  writeFileSync(path.join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'), 'not a binary')
  writeFileSync(path.join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), 'not a binary')
  await assert.rejects(new SystemToolchainProvider().configureJava(home, 21), (error: unknown) => {
    assert.equal((error as { code?: string }).code, 'JDK21_REQUIRED')
    return true
  })
})

test('environment status reports the project target, not the shipped default', async () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const project = path.join(mkdtempSync(path.resolve('temp/toolchain-status-')), 'project')
  mkdirSync(path.join(project, 'src', 'main', 'resources'), { recursive: true })
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=1.20.1\n')
  writeFileSync(path.join(project, 'src', 'main', 'resources', 'fabric.mod.json'), JSON.stringify({ id: 'status_probe' }))
  const status = await new SystemToolchainProvider().status(project)
  assert.equal(status.target.id, 'fabric@1.20.1')
  assert.equal(status.target.minecraft, '1.20.1')
  assert.equal(status.java.requiredMajor, 17)
})

test('a JDK satisfies a target when it is the required major or newer', () => {
  assert.equal(javaMajorSatisfies('17.0.9', 17), true)
  assert.equal(javaMajorSatisfies('21.0.3', 21), true)
  assert.equal(javaMajorSatisfies('25.0.1', 21), true)
  assert.equal(javaMajorSatisfies('21.0.3', 25), false)
  assert.equal(javaMajorSatisfies(undefined, 21), false)
  assert.equal(javaMajorSatisfies('not-a-version', 21), false)
})

function fakeJdk(parent: string, major: number): string {
  const home = path.join(parent, `jdk-${major}`)
  mkdirSync(path.join(home, 'bin'), { recursive: true })
  writeFileSync(path.join(home, 'release'), `JAVA_VERSION="${major}.0.99"\n`)
  writeFileSync(path.join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'), '')
  writeFileSync(path.join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), '')
  return home
}

test('a higher-precedence configured JDK wins over a lower-precedence exact match', () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const root = mkdtempSync(path.resolve('temp/toolchain-order-')), data = path.join(root, 'data')
  mkdirSync(data, { recursive: true })
  const configured = fakeJdk(root, 25), env = fakeJdk(root, 21)
  writeFileSync(path.join(data, 'toolchain.json'), JSON.stringify({ version: 1, javaHome: configured }))
  const previous = process.env.MODCRAFTING_JAVA_HOME
  process.env.MODCRAFTING_JAVA_HOME = env
  try {
    const status = new SystemToolchainProvider(data).resolveJavaSync(21)
    assert.equal(status.ok, true, status.error)
    assert.equal(status.source, 'configured', '显式配置的 JDK 优先于环境变量')
    assert.equal(status.version, '25.0.99')
  } finally {
    if (previous === undefined) delete process.env.MODCRAFTING_JAVA_HOME
    else process.env.MODCRAFTING_JAVA_HOME = previous
  }
})

test('environment status reports a newer JDK as unusable for Forge toolchains', async () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const root = mkdtempSync(path.resolve('temp/toolchain-status-exact-')), project = path.join(root, 'project'), data = path.join(root, 'data')
  mkdirSync(path.join(project, 'src', 'main', 'resources', 'META-INF'), { recursive: true })
  mkdirSync(path.join(project, 'gradle', 'wrapper'), { recursive: true })
  mkdirSync(data, { recursive: true })
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=1.20.1\nforge_version=47.4.28\n')
  writeFileSync(path.join(project, 'gradle', 'wrapper', 'gradle-wrapper.properties'), 'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.10.2-bin.zip\n')
  writeFileSync(path.join(project, 'src', 'main', 'resources', 'META-INF', 'mods.toml'), 'modLoader = "javafml"\nloaderVersion = "[47,)"\n[[mods]]\nmodId = "forge_probe"\n[[dependencies.forge_probe]]\nmodId = "forge"\nversionRange = "[47,)"\n[[dependencies.forge_probe]]\nmodId = "minecraft"\nversionRange = "[1.20.1,)"\n')
  writeFileSync(path.join(data, 'toolchain.json'), JSON.stringify({ version: 1, javaHome: fakeJdk(root, 21) }))
  const status = await new SystemToolchainProvider(data).status(project)
  assert.equal(status.ok, false)
  assert.equal(status.java.ok, false)
  assert.match(status.java.error ?? '', /JDK 17/)
  assert.ok(status.remediation.some((line) => /JDK 17/.test(line)), status.remediation.join('\n'))
})

test('Forge/NeoForge toolchains require the exact JDK major, not just a newer one', () => {
  mkdirSync(path.resolve('temp'), { recursive: true })
  const root = mkdtempSync(path.resolve('temp/toolchain-exact-')), project = path.join(root, 'project'), data = path.join(root, 'data')
  mkdirSync(path.join(project, 'src', 'main', 'resources', 'META-INF'), { recursive: true })
  mkdirSync(path.join(project, 'gradle', 'wrapper'), { recursive: true })
  mkdirSync(data, { recursive: true })
  writeFileSync(path.join(project, 'gradlew.bat'), '@echo off\r\n')
  writeFileSync(path.join(project, 'gradle.properties'), 'minecraft_version=1.20.1\nforge_version=47.4.28\n')
  writeFileSync(path.join(project, 'gradle', 'wrapper', 'gradle-wrapper.properties'), 'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.10.2-bin.zip\n')
  writeFileSync(path.join(project, 'src', 'main', 'resources', 'META-INF', 'mods.toml'), 'modLoader = "javafml"\nloaderVersion = "[47,)"\n[[mods]]\nmodId = "forge_probe"\n[[dependencies.forge_probe]]\nmodId = "forge"\nmandatory = true\nversionRange = "[47,)"\n[[dependencies.forge_probe]]\nmodId = "minecraft"\nmandatory = true\nversionRange = "[1.20.1,)"\n')
  writeFileSync(path.join(data, 'toolchain.json'), JSON.stringify({ version: 1, javaHome: fakeJdk(root, 21) }))
  assert.throws(() => new SystemToolchainProvider(data).preflight(project), (error: unknown) => {
    const failure = error as { code?: string; message?: string }
    assert.equal(failure.code, 'ENVIRONMENT_UNAVAILABLE')
    assert.match(String(failure.message), /JDK 17/)
    return true
  })
})
