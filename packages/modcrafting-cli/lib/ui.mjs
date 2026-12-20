/** Terminal presentation helpers: color only when a human is watching, never in pipes/CI. */

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']

export function colorEnabled({ stream = process.stdout, env = process.env } = {}) {
  if (!stream || !stream.isTTY) return false
  if (Object.prototype.hasOwnProperty.call(env, 'NO_COLOR')) return false
  if (String(env.TERM ?? '').toLowerCase() === 'dumb') return false
  return true
}

export function createUi({ stdout = process.stdout, stderr = process.stderr, env = process.env } = {}) {
  const color = colorEnabled({ stream: stdout, env })
  const paint = (open) => (text) => color ? `\x1b[${open}m${text}\x1b[0m` : String(text)
  const interactive = Boolean(stderr?.isTTY) && env.TERM !== 'dumb'
  return {
    color,
    stdout,
    stderr,
    env,
    bold: paint('1'),
    dim: paint('2'),
    green: paint('32'),
    yellow: paint('33'),
    red: paint('31'),
    cyan: paint('36'),
    /** Single-line stderr spinner; silent on pipes so `--json` and logs stay clean. */
    spinner(label) {
      if (!interactive) return { setLabel() {}, stop() {} }
      let current = label
      let frame = 0
      const draw = () => {
        stderr.write(`\r\x1b[2K${SPINNER_FRAMES[frame % SPINNER_FRAMES.length]} ${current}`)
        frame += 1
      }
      draw()
      const timer = setInterval(draw, 90)
      timer.unref?.()
      return {
        setLabel(next) { current = next; draw() },
        stop() {
          clearInterval(timer)
          stderr.write('\r\x1b[2K')
        }
      }
    }
  }
}
