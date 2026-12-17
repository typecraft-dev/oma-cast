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
  const ToplevelManager = { activeToplevel: { appId: "foot" } }
  const context = vm.createContext({ writer, proc, handoffTimeout, ToplevelManager })
  for (const name of ["emojiCommand", "insertEmoji", "copy", "send", "flush"]) {
    const body = source.match(new RegExp(`  function ${name}\\(.*?\\) \\{(?:[^\\n]*\\}|[\\s\\S]*?\\n  \\})`))[0]
    writer[name] = vm.runInContext(`(${body})`, context)
  }
  const timeout = () => vm.runInContext(source.match(/onTriggered: \{([\s\S]*?)\n    \}/)[1], context)
  const onExited = vm.runInContext(`(${source.match(/onExited: (function[\s\S]*?\n    \})/)[1]})`, context)
  function exit() {
    assert.equal(proc.running, true)
    proc.running = false
    onExited(0)
  }
  return { writer, proc, handoffTimeout, timeout, exit }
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

for (const stalled of [false, true]) {
  test(`process exit starts a waiting ${stalled ? "copy-only timeout" : "emoji"} exactly once`, () => {
    const { writer, proc, timeout, exit } = harness()
    writer.copy("first")
    writer.launcherHasKeyboard = stalled
    writer.insertEmoji("😂")
    if (stalled) timeout()
    assert.equal(proc.text, "first")
    exit()
    assert.equal(proc.running, true)
    assert.equal(proc.text, "😂")
    assert.deepEqual([...proc.command], stalled
      ? ["bash", "-lc", "copy", "omacast-copy", "", ""]
      : ["wtype", "-"])
    exit()
    assert.equal(proc.running, false)
    writer.launcherHasKeyboard = false
    writer.flush()
    assert.equal(proc.running, false)
  })
}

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
