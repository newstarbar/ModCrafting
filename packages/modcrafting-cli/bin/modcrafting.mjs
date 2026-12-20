#!/usr/bin/env node
/** ModCrafting installer entry point. Zero dependencies, no build step. */
import { CliError, EXIT, HELP, cliVersion, exitFor, parseArgs } from '../lib/args.mjs'
import { renderError, renderHuman } from '../lib/report.mjs'
import { WizardCancelled, canInteract, chooseHostsInteractively, runInstallWizard } from '../lib/wizard.mjs'
import { createUi } from '../lib/ui.mjs'
import * as commands from '../lib/commands.mjs'

const argv = process.argv.slice(2)
const wantsJson = argv.includes('--json')
const ui = createUi()

function finish(result) {
  if (wantsJson) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
  else process.stdout.write(`${renderHuman(result, { ui })}\n`)
  process.exitCode = result.ok === false ? EXIT.CONFIG : EXIT.OK
}

function fail(error) {
  process.stderr.write(`${renderError(error, { json: wantsJson })}\n`)
  process.exitCode = exitFor(error)
}

function cancelled() {
  process.stderr.write('已取消，未写入任何文件。\n')
  process.exitCode = 130
}

/** Show a spinner only while a longer install/download is running on a terminal. */
async function withProgress(label, run) {
  const spinner = ui.spinner(label)
  try {
    return await run()
  } finally {
    spinner.stop()
  }
}

async function main() {
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`${renderError(error, { json: wantsJson })}\n`)
    process.exitCode = error.exitCode ?? EXIT.USAGE
    return
  }

  if (options.flags.has('help') || options.positionals[0] === 'help') {
    process.stdout.write(HELP)
    return
  }
  if (options.flags.has('cli-version') || options.positionals[0] === 'version') {
    process.stdout.write(`${cliVersion()}\n`)
    return
  }

  const first = options.positionals[0]
  const interactive = canInteract() && !wantsJson

  // `npx -y modcrafting@latest` with no subcommand opens the install wizard.
  if (!first && interactive) {
    try {
      const result = await runInstallWizard({
        options,
        context: commands.baseContext(),
        install: commands.install,
        ui
      })
      if (!result) return cancelled()
      return finish(result)
    } catch (error) {
      if (error instanceof WizardCancelled) return cancelled()
      return fail(error)
    }
  }

  const command = options.positionals.shift() ?? 'help'
  try {
    // `modcrafting install` without a host on a terminal asks instead of failing on ambiguity.
    if (command === 'install' && interactive && !options.hosts.length && !options.flags.has('auto') && !options.flags.has('all-detected')) {
      try {
        const ids = await chooseHostsInteractively(options, commands.baseContext(), { ui })
        if (!ids) return cancelled()
      } catch (error) {
        if (error instanceof WizardCancelled) return cancelled()
        throw error
      }
    }
    switch (command) {
      case 'help': process.stdout.write(HELP); return
      case 'install': return finish(await withProgress('正在准备 ModCrafting（下载并校验安装包）…', () => commands.install(options)))
      case 'mcp': return finish(await commands.mcp(options))
      case 'skills': return finish(await commands.skills(options))
      case 'doctor': return finish(await commands.doctor(options))
      case 'update': return finish(await withProgress(options.flags.has('check') ? '正在检查最新版本…' : '正在检查并更新 ModCrafting…', () => commands.update(options)))
      case 'uninstall': return finish(commands.uninstall(options))
      case 'versions': return finish(commands.versions())
      case 'verify': return finish(commands.verify(options))
      default:
        throw new CliError(`未知命令：${command}\n\n${HELP}`, { code: 'USAGE' })
    }
  } catch (error) {
    fail(error)
  }
}

await main()
