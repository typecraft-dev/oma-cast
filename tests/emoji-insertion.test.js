const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")

// Exercise the writer's queue without sending keys to a real window.
function harness() {
  const source = fs.readFileSync(path.join(__dirname, "../services/ClipboardWriter.qml"), "utf8")
  const proc = { running: false }
  const handoffTimeout = { start() { this.running = true }, stop() { this.running = false } }
  const writer = { launcherHasKeyboard: true, copyScript: "copy" }
  const context = vm.createContext({ writer, proc, handoffTimeout })
  for (const name of ["insertEmoji", "copy", "send", "flush"]) {
    const body = source.match(new RegExp(`  function ${name}\\(.*?\\) \\{(?:[^\\n]*\\}|[\\s\\S]*?\\n  \\})`))[0]
    writer[name] = vm.runInContext(`(${body})`, context)
  }
  const timeout = () => vm.runInContext(source.match(/onTriggered: \{([\s\S]*?)\n    \}/)[1], context)
  return { writer, proc, handoffTimeout, timeout }
}

test("emoji waits for keyboard release and goes to stdin only once", () => {
  const { writer, proc, handoffTimeout } = harness()
  writer.insertEmoji("👩🏽‍💻")
  assert.equal(proc.running, false)
  assert.equal(handoffTimeout.running, true)
  writer.launcherHasKeyboard = false
  writer.flush()
  assert.deepEqual([...proc.command], ["wtype", "-"])
  assert.equal(proc.stdinEnabled, true)
  assert.equal(proc.text, "👩🏽‍💻")
  assert.equal(handoffTimeout.running, false)
  proc.running = false
  writer.flush()
  assert.equal(proc.running, false)
})

test("stalled handoff copies without typing or replaying on release", () => {
  const { writer, proc, timeout } = harness()
  writer.insertEmoji("😀")
  timeout()
  assert.equal(proc.command[2], "copy")
  assert.equal(proc.text, "😀")
  proc.running = false
  writer.launcherHasKeyboard = false
  writer.flush()
  assert.equal(proc.running, false)
})
