// Run Command on the Electron backend: the pushed view's rows (live row +
// filtered history), the terminal spawn, the captured run's stream/exit
// code and its cancel, and the history store (dedup, cap, rerun). Real fs
// under a temp layout; child_process.spawn is injected so nothing runs.
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { EventEmitter } = require("node:events")
const { createBackend } = require("./backend")
const RootSearch = require("../../plugin/core/RootSearch.js")

const VIEW = { kind: "run-command", title: "Run Command" }
const NOW = 1700000000000

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-run-"))
  const paths = {
    home: root, config: path.join(root, "config"), configFile: path.join(root, "config", "config.json"),
    scriptCommands: path.join(root, "config", "script-commands"),
    data: path.join(root, "data"), db: path.join(root, "data", "db"),
    extensions: path.join(root, "data", "extensions"), extensionSupport: path.join(root, "data", "extension-support"),
    clipboard: path.join(root, "data", "clipboard"), notesAttachments: path.join(root, "data", "notes"),
    cache: path.join(root, "cache"), state: path.join(root, "state"),
    logs: path.join(root, "state", "logs"), backups: path.join(root, "state", "backups"),
    runtime: path.join(root, "runtime")
  }
  const calls = { copy: [], spawned: [] }
  const host = {
    copy: function(t) { calls.copy.push(t) },
    openExternal: function() {},
    openPath: function() {},
    pasteText: function() {},
    checkCommand: function(exe, cb) { cb(true) }
  }
  const apps = {
    entries: [{ id: "C:\\links\\Firefox.lnk", name: "Firefox", icon: "", keywords: [] }],
    loading: false,
    on: function() {},
    refresh: function() { return Promise.resolve(this.entries) },
    launch: function() {},
    iconSource: function() { return Promise.resolve("") }
  }
  const spawn = function(exe, args, opts) {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.killed = false
    child.kill = function() { child.killed = true; return true }
    child.unref = function() { return child }
    calls.spawned.push({ exe: exe, args: args, opts: opts, child: child })
    return child
  }
  const backend = createBackend({ paths: paths, host: host, apps: apps, fileIndex: null, spawn: spawn, now: function() { return NOW } }).start()
  return { backend: backend, calls: calls, paths: paths }
}

function perform(backend, action, query, id) {
  return backend.callSync("rootSearch.performAction",
    { id: id || RootSearch.RUN_COMMAND_ID, action: action, query: query })
}

function historyRows(backend) {
  const r = backend.callSync("rootSearch.search", { query: "", view: VIEW, filter: "all" })
  assert.equal(r.ok, true, r.error)
  const hist = r.data.find(function(s) { return s.id === "history" })
  return hist ? hist.rows : []
}

test("the Run Command builtin pushes the view and is Windows-only", () => {
  const { backend } = setup()
  const cmd = RootSearch.BUILTINS.find(function(b) { return b.id === "builtin:run-command" })
  assert.ok(cmd, "ranked at the root")
  assert.equal(cmd.platform, "windows")
  assert.equal(cmd.run.push.kind, "run-command")
  const r = backend.callSync("rootSearch.performAction", { id: "builtin:run-command", action: "open", query: "" })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.data.push.kind, "run-command")
  // QML skips platform:"windows" builtins (plugin/Backend.qml); nothing on
  // the shell side may depend on this command existing.
  assert.equal(backend.callSync("rootSearch.search", { query: "run command", view: null, filter: "all" }).ok, true)
  backend.dispose()
})

test("the view shows the typed command plus earlier ones, filtered as you type", () => {
  const { backend } = setup()
  const blank = backend.callSync("rootSearch.search", { query: "", view: VIEW, filter: "all" })
  assert.deepEqual(blank.data, [], "empty bar, no history → the empty state invites typing")
  const typed = backend.callSync("rootSearch.search", { query: "git status", view: VIEW, filter: "all" })
  assert.equal(typed.data[0].rows[0].id, RootSearch.RUN_COMMAND_ID)
  assert.equal(typed.data[0].rows[0].title, "git status")

  assert.equal(perform(backend, "open", "git status").ok, true)
  assert.equal(perform(backend, "open", "bun test").ok, true)

  const all = backend.callSync("rootSearch.search", { query: "", view: VIEW, filter: "all" })
  const hist = all.data.find(function(s) { return s.id === "history" })
  assert.ok(hist, "history section with an empty bar")
  assert.deepEqual(hist.rows.map(function(r) { return r.title }), ["bun test", "git status"], "newest first")

  // The exact command drops its history duplicate: the live row is it.
  const exact = backend.callSync("rootSearch.search", { query: "bun test", view: VIEW, filter: "all" })
  assert.deepEqual(exact.data.map(function(s) { return s.id }), ["run"])

  const filtered = backend.callSync("rootSearch.search", { query: "git", view: VIEW, filter: "all" })
  assert.deepEqual(filtered.data.find(function(s) { return s.id === "history" }).rows.map(function(r) { return r.title }), ["git status"])
  backend.dispose()
})

test("↵ spawns a terminal with the command and remembers it", () => {
  const { backend, calls, paths } = setup()
  const r = perform(backend, "open", "git status")
  assert.equal(r.ok, true, r.error)
  assert.equal(r.data.close, true, "the launcher gets out of the way")
  assert.equal(calls.spawned.length, 1)
  const s = calls.spawned[0]
  assert.equal(s.exe, "powershell.exe")
  assert.ok(s.args.indexOf("-NoExit") >= 0, "the window stays after the command")
  assert.equal(s.args[s.args.length - 1], "git status", "the command is one argv element, never a shell string")
  assert.equal(s.opts.detached, true)
  assert.equal(s.opts.windowsHide, false, "the console window must show")
  assert.equal(s.opts.cwd, paths.home)
  assert.equal(s.opts.stdio, "ignore")

  const rows = historyRows(backend)
  assert.deepEqual(rows.map(function(r2) { return r2.title }), ["git status"])
  backend.dispose()
})

test("↵ on an empty bar says so and spawns nothing", () => {
  const { backend, calls } = setup()
  const r = perform(backend, "open", "   ")
  assert.equal(r.ok, false)
  assert.match(r.error, /Type a command first/)
  assert.equal(calls.spawned.length, 0)
  backend.dispose()
})

test("Ctrl+↵ runs here: stdout/stderr stream and the exit code settles", () => {
  const { backend, calls } = setup()
  const events = []
  backend.onNotification(function(m, d) { events.push([m, d]) })

  const r = perform(backend, "capture", "echo hi")
  assert.equal(r.ok, true, r.error)
  assert.deepEqual(r.data, {}, "the window stays open")
  const s = calls.spawned[0]
  assert.ok(s.args.indexOf("-NonInteractive") >= 0)
  assert.match(s.args[s.args.length - 1], /exit \$LASTEXITCODE$/, "the native exit code surfaces")
  assert.equal(s.opts.windowsHide, true, "no console window for a piped run")
  assert.equal(events[0][0], "run-command.started")

  s.child.stdout.emit("data", Buffer.from("hello\n"))
  s.child.stderr.emit("data", Buffer.from("warn\n"))
  assert.deepEqual(events.slice(1).map(function(e) { return e[0] }), ["run-command.output", "run-command.output"])
  assert.equal(events[1][1].text, "hello\n")
  assert.equal(events[2][1].text, "warn\n")

  s.child.emit("close", 3)
  const exited = events[events.length - 1]
  assert.equal(exited[0], "run-command.exited")
  assert.equal(exited[1].code, 3)
  backend.dispose()
})

test("cancel kills the live run, drops its late exit, and a new run replaces it", () => {
  const { backend, calls } = setup()
  assert.equal(perform(backend, "capture", "ping").ok, true)
  const first = calls.spawned[0].child

  const events = []
  backend.onNotification(function(m) { events.push(m) })
  const r = backend.callSync("runCommand.cancel", null)
  assert.equal(r.ok, true, r.error)
  assert.equal(r.data.running, true)
  assert.equal(first.killed, true)
  first.emit("close", 1)
  assert.ok(events.indexOf("run-command.exited") < 0, "the killed child's exit event is dropped")
  assert.equal(backend.callSync("runCommand.cancel", null).data.running, false, "nothing left to cancel")

  assert.equal(perform(backend, "capture", "a").ok, true)
  const a = calls.spawned[1].child
  assert.equal(perform(backend, "capture", "b").ok, true)
  assert.equal(a.killed, true, "a new run replaces the live one")
  assert.equal(calls.spawned.length, 3)
  backend.dispose()
})

test("history keeps the last 50 commands, newest first, deduped by rerun", () => {
  // Two phases so the debounced store write is flushed by dispose() and
  // the file can be read directly (the view only ever shows 30 rows).
  const first = setup()
  for (let i = 0; i < 55; i++) assert.equal(perform(first.backend, "open", "cmd-" + i).ok, true)
  first.backend.dispose()
  const file = path.join(first.paths.db, "run-history.json")
  const doc = JSON.parse(fs.readFileSync(file, "utf8"))
  assert.equal(doc.entries.length, 50, "capped at 50")
  assert.equal(doc.entries[0].command, "cmd-54", "newest first")

  const second = createBackend({ paths: first.paths, host: { copy: function() {} }, apps: null, fileIndex: null,
    spawn: function() { const c = new EventEmitter(); c.on = function() {}; return c },
    now: function() { return NOW } }).start()
  assert.equal(perform(second, "open", "cmd-10").ok, true)
  second.dispose()
  const after = JSON.parse(fs.readFileSync(file, "utf8"))
  assert.equal(after.entries.length, 50, "a rerun moves to the front, never grows the list")
  assert.equal(after.entries[0].command, "cmd-10")
  assert.equal(after.entries.filter(function(e) { return e.command === "cmd-10" }).length, 1, "exact-command dedup")
})

test("rows carry the run actions, copy, About, and a pruned id fails loudly", () => {
  const { backend, calls } = setup()
  const acts = backend.callSync("rootSearch.getActions", { id: RootSearch.RUN_COMMAND_ID })
  assert.deepEqual(acts.data.map(function(a) { return a.id }), ["open", "capture", "copy-command"])
  assert.equal(acts.data[0].shortcut, "↵", "↵ is the first action")
  assert.equal(acts.data[1].shortcut, "Ctrl ↵", "Ctrl+↵ is the second")

  // The live row copies the typed bar; a history row its stored command.
  assert.equal(perform(backend, "copy-command", "ls -la").ok, true)
  assert.equal(perform(backend, "open", "ls -la").ok, true)
  const row = historyRows(backend)[0]
  assert.equal(perform(backend, "copy-command", "something else", row.id).ok, true)
  assert.deepEqual(calls.copy, ["ls -la", "ls -la"])

  const about = backend.callSync("rootSearch.getItemInfo", { id: row.id, query: "" })
  assert.equal(about.ok, true, about.error)
  assert.equal(about.data.find(function(p) { return p.label === "Command" }).value, "ls -la")
  const liveAbout = backend.callSync("rootSearch.getItemInfo", { id: RootSearch.RUN_COMMAND_ID, query: "echo hi" })
  assert.equal(liveAbout.data.find(function(p) { return p.label === "Command" }).value, "echo hi")

  const bad = perform(backend, "open", "", "run-command:nope")
  assert.equal(bad.ok, false)
  assert.match(bad.error, /no longer in history/)
  backend.dispose()
})
