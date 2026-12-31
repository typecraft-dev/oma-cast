// Headless smoke of the Run Command UI with the same tiny DOM shim as
// bible-ui.test.js: the pushed view's placeholder and empty state, the
// capture pane fed by run-command.* notifications, the empty ↵ toast, and
// Esc cancelling a live capture through runCommand.cancel. The parts the
// backend unit tests cannot see.
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const vm = require("node:vm")
const Module = require("node:module")

function fakeEl(id) {
  const e = {
    id: id, children: [], childElementCount: 0, dataset: {}, textContent: "", value: "",
    scrollTop: 0, scrollHeight: 300, clientWidth: 750, clientHeight: 300,
    offsetLeft: 600, offsetWidth: 100, offsetHeight: 46,
    style: { setProperty: function() {}, removeProperty: function() {} },
    classList: { toggle: function() {}, add: function() {}, remove: function() {}, contains: function() { return false } },
    appendChild: function(c) { this.children.push(c); this.childElementCount = this.children.length; c.parentElement = this; return c },
    remove: function() {}, addEventListener: function() {}, removeEventListener: function() {},
    querySelector: function() { return null }, querySelectorAll: function() { return [] },
    getBoundingClientRect: function() { return { left: 0, top: 0, width: 750, height: 475 } },
    contains: function() { return false }, focus: function() {}, dispatchEvent: function() {}
  }
  Object.defineProperty(e, "innerHTML", {
    get: function() { return "" },
    set: function() { this.children = []; this.childElementCount = 0 }
  })
  return e
}

test("Run Command renders its view, streams capture output, and cancels on Esc", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-runui-"))
  const prev = { USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA }
  process.env.USERPROFILE = root
  process.env.APPDATA = path.join(root, "AppData", "Roaming")
  process.env.LOCALAPPDATA = path.join(root, "AppData", "Local")

  const ipc = { on: function() {}, send: function() {} }
  const electronStub = {
    ipcRenderer: ipc,
    clipboard: { writeText: function() {}, readText: function() { return "" } },
    shell: { openExternal: function() {}, openPath: function() {} }
  }
  const origLoad = Module._load
  Module._load = function(request, parent, isMain) {
    if (request === "electron") return electronStub
    return origLoad.apply(this, arguments)
  }

  function stub(rel, exports) {
    const file = require.resolve(rel)
    require.cache[file] = { id: file, filename: file, loaded: true, exports: exports, children: [], paths: [] }
  }
  stub("../src/apps.js", { createApps: function() { return { entries: [], loading: false, scanned: true, on: function() {}, refresh: function() {}, launch: function() {}, iconSource: function() { return Promise.resolve("") }, setTyping: function() {} } } })
  stub("../src/file-index.js", { createFileIndex: function() { return { entries: [], loading: false, ready: true, on: function() {}, start: function() {}, refreshIfStale: function() {} } } })
  stub("../src/processes.js", { createProcesses: function() { return { rows: [], loading: false, on: function() {}, refresh: function() {}, kill: function() { return { ok: true } } } } })
  stub("../src/bible-library.js", { createBibleLibrary: function() { return {
    revision: 0, on: function() {}, start: function() { return this }, dispose: function() {},
    versions: function() { return [] }, getVersion: function() { return { id: "", name: "", label: "" } },
    setVersion: function() { return this.getVersion() }, search: function() { return [] }, getVerse: function() { return null },
    importFile: function() { return { name: "", verseCount: 0 } },
    correction: function() { return "" }, setCorrection: function() { return null }, clearCorrection: function() {},
    bibleGatewayUrl: function() { return "" }, info: function() { return { versions: 0, active: "", verses: 0, corrections: 0 } }
  } } })

  const nodes = {}
  global.document = {
    documentElement: { style: { setProperty: function() {} } },
    getElementById: function(id) { return nodes[id] || (nodes[id] = fakeEl(id)) },
    createElement: function(name) { return fakeEl(name) },
    addEventListener: function() {}, hasFocus: function() { return true }, activeElement: null
  }
  global.window = {
    screen: { availWidth: 1920, availHeight: 1080 }, innerWidth: 1920, innerHeight: 1080,
    addEventListener: function() {}
  }
  global.requestAnimationFrame = function(cb) { cb() }
  global.Event = function() {}
  global.__dirname = path.join(__dirname, "..", "ui")
  global.require = require
  const realSetInterval = global.setInterval
  global.setInterval = function() { return 0 }

  try {
    ;["app.js", "form.js", "view.js", "keys.js"].forEach(function(name) {
      vm.runInThisContext(fs.readFileSync(path.join(__dirname, "..", "ui", name), "utf8"), { filename: name })
    })

    // Spy on the RPC boundary so Esc's cancel is observable.
    const calls = []
    const origCallSync = backend.callSync
    backend.callSync = function(m, d) { calls.push(m); return origCallSync.call(backend, m, d) }

    W.stack = [
      { kind: "root", title: "oma-cast", query: "" },
      { kind: "run-command", title: "Run Command", query: "" }
    ]

    // Empty bar, no history: the empty state invites typing, pane hidden.
    W.query = ""
    rebuild(true)
    renderAll()
    assert.equal(placeholderText(), "Type a command…")
    assert.equal(el.emptyTitle.textContent, "Run Command")
    assert.match(el.emptyHint.textContent, /Type a command, then press ↵/)
    assert.equal(el.runcapture.style.display, "none")
    assert.equal(el.list.style.display, "block")

    // Typed: the live row renders and ↵ with no selection would toast —
    // here there IS a selection (the live row), so Enter performs it.
    W.query = "git status"
    rebuild(true)
    renderAll()
    assert.equal(el.list.children.length, 1, "one live row for the typed command")
    assert.equal(el.list.style.display, "block")

    // Empty ↵ (clear the bar, no history): a toast, no RPC fired.
    W.query = ""
    rebuild(true)
    renderAll()
    calls.length = 0
    handleKey({ key: "Enter", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false })
    assert.equal(W.toast && W.toast.title, "Type a command first")
    assert.equal(calls.length, 0, "nothing was performed")

    // The capture pane opens on start and streams chunks.
    backend.emit("run-command.started", {})
    assert.equal(W.runCapture.running, true)
    assert.equal(el.runcapture.style.display, "flex", "the pane replaces the list")
    assert.equal(el.list.style.display, "none")
    backend.emit("run-command.output", { text: "hello\n" })
    backend.emit("run-command.output", { text: "warn\n" })
    assert.equal(el.runoutput.textContent, "hello\nwarn\n")
    backend.emit("run-command.exited", { code: 3 })
    assert.equal(W.runCapture.running, false)
    assert.equal(el.runstatus.textContent, "Exit code 3")

    // Esc pops the view and cancels the live capture through the RPC.
    backend.emit("run-command.started", {})
    assert.equal(W.runCapture.running, true)
    calls.length = 0
    handleKey({ key: "Escape", ctrlKey: false, shiftKey: false, altKey: false, metaKey: false })
    assert.equal(atRoot(), true, "the view popped")
    assert.equal(W.runCapture, null, "the capture state is cleared")
    assert.ok(calls.indexOf("runCommand.cancel") >= 0, "the live child was killed through runCommand.cancel")

    // A finished capture is dismissed by typing; a live one is not.
    W.stack.push({ kind: "run-command", title: "Run Command", query: "" })
    backend.emit("run-command.started", {})
    backend.emit("run-command.exited", { code: 0 })
    setQuery("again")
    flushRebuild()
    assert.equal(W.runCapture, null, "typing dismisses a finished capture")
    W.stack.pop()
    backend.emit("run-command.started", {})
    setQuery("still running")
    flushRebuild()
    assert.ok(W.runCapture && W.runCapture.running, "a live capture survives typing")
    backend.callSync("runCommand.cancel", null)
  } finally {
    // Toast/typing/rebuild timers must not fire into the deleted globals.
    ;["toastTimer", "typingIdleTimer", "rebuildTimer", "filesTimer", "popTimer"].forEach(function(name) {
      try { if (typeof global[name] !== "undefined" && global[name]) { clearTimeout(global[name]); global[name] = null } } catch (e) {}
    })
    Module._load = origLoad
    global.setInterval = realSetInterval
    Object.keys(prev).forEach(function(k) {
      if (prev[k] === undefined) delete process.env[k]
      else process.env[k] = prev[k]
    })
    delete global.document
    delete global.window
    delete global.__dirname
    delete global.require
  }
})
