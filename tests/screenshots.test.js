const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const S = require("../core/Screenshots.js")
const Schema = require("../core/Schema.js")
const Ranker = require("../core/Ranker.js")
const Frecency = require("../core/Frecency.js")
const OmarchyMenu = require("../core/OmarchyMenu.js")
const RS = require("../core/RootSearch.js")

process.env.TZ = "UTC"

const NOW = Date.UTC(2026, 9, 19, 14, 5) // Mon 19 Oct 2026, 14:05 UTC
const TODAY = Date.UTC(2026, 9, 19, 13, 0)
const YESTERDAY = Date.UTC(2026, 9, 18, 9, 15)
const AUG = Date.UTC(2026, 7, 20, 14, 35)

test("directories cover Omasnap overrides, defaults and configured extras", () => {
  const specs = S.resolveDirs("/home/u", ["~/Shots", "/tmp/extra", "relative", "~/Pictures"], {
    OMASNAP_SCREENSHOT_DIR: "/snap/a:/snap/b",
    OMARCHY_SCREENSHOT_DIR: "/ignored"
  })
  assert.deepEqual(specs, [
    { path: "/snap/a", strict: false },
    { path: "/snap/b", strict: false },
    { path: "/home/u/Pictures/Screenshots", strict: false },
    { path: "/home/u/Pictures", strict: false },
    { path: "/home/u/Shots", strict: false },
    { path: "/tmp/extra", strict: false },
    { path: "/home/u/relative", strict: false }
  ])
  const legacy = S.resolveDirs("/home/u", [], { OMARCHY_SCREENSHOT_DIR: "/old/shots" })
  assert.deepEqual(legacy.map((s) => s.path), ["/old/shots", "/home/u/Pictures/Screenshots", "/home/u/Pictures"])
  assert.equal(legacy[1].strict, false)
  assert.equal(legacy[2].strict, true)
})

test("find output keeps images, strict legacy screenshot names, and newest first", () => {
  const specs = [
    { path: "/home/u/Pictures", strict: true },
    { path: "/home/u/Pictures/Screenshots", strict: false },
    { path: "/home/u/Shots", strict: false }
  ]
  const lines = [
    "1700000000.5\t/home/u/Pictures/screenshot-old.png",
    "1700000001.25\t/home/u/Pictures/holiday.png",
    "1700000002\t/home/u/Pictures/Screenshots/shot.png",
    "1700000003\t/home/u/Shots/anything.jpg",
    "1700000004\t/home/u/Shots/note.txt",
    "1700000005\t/home/u/Shots/a#b.webp",
    "1700000002\t/home/u/Pictures/Screenshots/shot.png",
    "1700000006\t/tmp/outside.png",
    "bad\t/home/u/Shots/bad.png",
    "no-tab.png"
  ]
  const listed = S.parseListing(lines.join("\n"), specs)
  assert.deepEqual(listed.map((e) => e.name), ["a#b.webp", "anything.jpg", "shot.png", "screenshot-old.png"])
  assert.deepEqual(listed.map((e) => e.modifiedAt), [
    1700000005000, 1700000003000, 1700000002000, Math.round(1700000000.5 * 1000)
  ])
  assert.equal(listed[0].mimeType, "image/webp")
  assert.equal(listed[2].path, "/home/u/Pictures/Screenshots/shot.png")
})

test("the listing is capped at the newest entries", () => {
  const specs = [{ path: "/shots", strict: false }]
  const lines = []
  for (let i = 1; i <= S.MAX_ENTRIES + 5; i++) lines.push(`${i}\t/shots/shot-${i}.png`)
  const listed = S.parseListing(lines.join("\n"), specs)
  assert.equal(listed.length, S.MAX_ENTRIES)
  assert.equal(listed[0].name, `shot-${S.MAX_ENTRIES + 5}.png`)
  assert.equal(listed.at(-1).name, "shot-6.png")
})

test("date labels are relative for today and yesterday and use 12h on request", () => {
  assert.equal(S.dateLabel(Date.UTC(2026, 9, 19, 9, 3), NOW, false), "Today, 09:03")
  assert.equal(S.dateLabel(Date.UTC(2026, 9, 19, 9, 3), NOW, true), "Today, 9:03 AM")
  assert.equal(S.dateLabel(Date.UTC(2026, 9, 19, 0, 5), NOW, true), "Today, 12:05 AM")
  assert.equal(S.dateLabel(Date.UTC(2026, 9, 19, 12, 30), NOW, true), "Today, 12:30 PM")
  assert.equal(S.dateLabel(Date.UTC(2026, 9, 18, 21, 7), NOW, false), "Yesterday, 21:07")
  assert.equal(S.dateLabel(AUG, NOW, false), "20 Aug, 14:35")
  assert.equal(S.dateLabel(Date.UTC(2025, 11, 31, 0, 5), NOW, false), "31 Dec 2025, 00:05")
})

test("search filters by filename and date, preserving newest order", () => {
  const entries = [
    { name: "screenshot-2026-10-19_13-00-00.png", path: "/home/u/Pictures/Screenshots/screenshot-2026-10-19_13-00-00.png", mimeType: "image/png", modifiedAt: TODAY },
    { name: "Screenshot from 2026-08-20.png", path: "/home/u/Pictures/Screenshot from 2026-08-20.png", mimeType: "image/png", modifiedAt: AUG },
    { name: "diagram.webp", path: "/home/u/Shots/my file #1.webp", mimeType: "image/webp", modifiedAt: YESTERDAY }
  ]
  const all = S.search(entries, "", NOW, false)
  assert.deepEqual(all.map((c) => c.title), entries.map((e) => e.name))
  assert.equal(all[0].id, "screenshot:/home/u/Pictures/Screenshots/screenshot-2026-10-19_13-00-00.png")
  assert.equal(all[0].kind, "screenshot")
  assert.equal(all[0].typeLabel, "Screenshot")
  assert.equal(all[0].subtitle, "Today, 13:00")
  assert.equal(all[2].imageSource, "file:///home/u/Shots/my%20file%20%231.webp")
  assert.equal(all[2].mimeType, "image/webp")
  assert.equal(all[2].path, "/home/u/Shots/my file #1.webp")
  assert.deepEqual(S.search(entries, "today", NOW, false).map((c) => c.title), [entries[0].name])
  assert.deepEqual(S.search(entries, "aug", NOW, false).map((c) => c.title), [entries[1].name])
  assert.deepEqual(S.search(entries, "screenshot from", NOW, false).map((c) => c.title), [entries[1].name])
  assert.deepEqual(S.search(entries, "diagram yesterday", NOW, false).map((c) => c.title), [entries[2].name])
  assert.deepEqual(S.search(entries, "2026-10-19", NOW, false).map((c) => c.title), [entries[0].name])
  assert.deepEqual(S.search(entries, "nothing", NOW, false), [])
})

test("sections and grid lines pack rows into four columns", () => {
  const entries = []
  for (let i = 0; i < 5; i++) entries.push({
    name: `shot-${i}.png`, path: `/shots/shot-${i}.png`, mimeType: "image/png", modifiedAt: TODAY - i * 1000
  })
  const sections = S.sections(entries, "", NOW, false)
  assert.equal(sections.length, 1)
  assert.equal(sections[0].id, "screenshots")
  assert.equal(sections[0].title, "")
  assert.equal(sections[0].rows.length, 5)
  const lines = S.gridLines(sections, S.COLUMNS)
  assert.deepEqual(lines.map((l) => (l.section ? "S" : l.cells.length)), ["S", 4, 1])
  assert.equal(lines[1].cells[0].kind, "screenshot")
  assert.deepEqual(S.sections(entries, "missing", NOW, false), [])
})

test("the Screenshots command opens the grid view and wins for screen", () => {
  const def = RS.BUILTINS.find((b) => b.id === "builtin:screenshots")
  assert.ok(def)
  assert.equal(def.title, "Search Screenshots")
  assert.deepEqual(def.alternateTitles, ["Screenshots"])
  assert.deepEqual(def.boostedTerms, ["scr", "scre", "scree", "screen"])
  assert.deepEqual(def.pinPrefixes, ["scr", "screen"])
  assert.deepEqual(def.run.push, { kind: "screenshots", title: "Screenshots" })
  const builtin = RS.builtinCandidate(def)
  assert.equal(builtin.kind, "builtin")
  assert.deepEqual(builtin.alternateTitles, ["Screenshots"])
  assert.deepEqual(builtin.boostedTerms, ["scr", "scre", "scree", "screen"])
  assert.deepEqual(builtin.pinPrefixes, ["scr", "screen"])
  const deps = { Ranker, Frecency, OmarchyMenu }
  const screenrecord = {
    id: "omarchy:trigger.capture.screenrecord", type: "command", kind: "omarchy-action",
    title: "Screenrecord", subtitle: "Trigger › Capture", keywords: ["capture"],
    typeLabel: "Command", rootSearch: { when: "always" }
  }
  const screenshot = {
    id: "omarchy:trigger.capture.screenshot", type: "command", kind: "omarchy-action",
    title: "Screenshot", subtitle: "Trigger › Capture", keywords: ["capture"],
    typeLabel: "Command", rootSearch: { when: "always" }
  }
  const candidates = RS.BUILTINS.map(RS.builtinCandidate).concat([screenrecord, screenshot])
  // Heavy frecency and learned terms for Screenrecord/Screenshot must not hide
  // Search Screenshots while the user types its own name.
  const learned = {
    "omarchy:trigger.capture.screenrecord": Frecency.recordVisit(null, NOW - 1000, "screen"),
    "omarchy:trigger.capture.screenshot": Frecency.recordVisit(null, NOW - 1000, "scre")
  }
  const ctx = { commands: {}, frecency: learned, nowMs: NOW, sensitivity: "medium", filter: "all" }
  for (const query of ["scr", "scre", "scree", "screen", "screens", "screensh", "screensho", "screenshot", "screenshots"]) {
    const sections = RS.rootSections(candidates, query, ctx, deps)
    assert.equal(sections[0].rows[0].candidate.id, "builtin:screenshots", query)
  }
  // An exact alias for the whole query still puts that command first.
  const aliasCtx = { commands: { [screenrecord.id]: { alias: "scr" } }, frecency: {}, nowMs: NOW, sensitivity: "medium", filter: "all" }
  const aliased = RS.rootSections(candidates, "scr", aliasCtx, deps)
  assert.equal(aliased[0].rows[0].candidate.id, screenrecord.id)
  assert.equal(aliased[0].rows[1].candidate.id, "builtin:screenshots")
  assert.equal(RS.rootSections(candidates, "", ctx, deps)[0].rows[0].candidate.id === "builtin:screenshots", false, "empty root is not pinned")
})

test("screenshot actions copy on Enter and describe the item", () => {
  const actions = S.actionsFor({})
  assert.deepEqual(actions.map((a) => a.id), ["copy-image", "open-screenshot", "show-in-files", "copy-path", "delete-screenshot"])
  assert.equal(actions[0].shortcut, "↵")
  assert.equal(actions[1].shortcut, "Ctrl ↵")
  const about = S.aboutFor({
    title: "a.png", path: "/home/u/Pictures/Screenshots/a.png", subtitle: "Today, 13:00", typeLabel: "Screenshot"
  })
  assert.equal(about.find((r) => r.label === "Name").value, "a.png")
  assert.equal(about.find((r) => r.label === "Path").value, "/home/u/Pictures/Screenshots/a.png")
  assert.equal(about.find((r) => r.label === "Captured").value, "Today, 13:00")
})

test("config accepts only string lists for screenshotDirs", () => {
  assert.deepEqual(Schema.withConfigDefaults(null).screenshotDirs, [])
  assert.deepEqual(Schema.withConfigDefaults({ screenshotDirs: ["/shots", "~/Pics"] }).screenshotDirs, ["/shots", "~/Pics"])
  assert.deepEqual(Schema.withConfigDefaults({ screenshotDirs: "/shots" }).screenshotDirs, [])
  assert.deepEqual(Schema.withConfigDefaults({ screenshotDirs: ["/shots", 4] }).screenshotDirs, [])
})

function qmlFunction(file, name, params, context) {
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8")
  const signature = "function " + name + "(" + params + ")"
  const start = source.indexOf(signature)
  assert.ok(start >= 0, signature)
  const end = source.indexOf("\n  }", start) + 4
  return vm.runInContext("(" + source.slice(start, end) + ")", context)
}

test("screenshot refreshes wait until the action panel or alert closes", () => {
  let rebuilds = 0
  const window = {
    screenshotRefreshPending: true, shown: true, screenshotGrid: true,
    actionPanelOpen: true, alert: null,
    rebuild: () => { rebuilds++ }
  }
  const flush = qmlFunction("ui/LauncherWindow.qml", "flushScreenshotRefresh", "", vm.createContext({ window }))
  flush()
  assert.equal(rebuilds, 0)
  assert.equal(window.screenshotRefreshPending, true)
  window.actionPanelOpen = false
  flush()
  assert.equal(rebuilds, 1)
  assert.equal(window.screenshotRefreshPending, false)
  window.screenshotRefreshPending = true
  window.alert = { spec: {} }
  flush()
  assert.equal(rebuilds, 1)
  assert.equal(window.screenshotRefreshPending, true)
  window.alert = null
  window.shown = false
  flush()
  assert.equal(rebuilds, 1)
  assert.equal(window.screenshotRefreshPending, false)
})

test("trash only removes a screenshot after gio trash succeeds", () => {
  const events = [], removed = []
  const backend = {
    trashQueue: [],
    log: (...args) => events.push(["log", ...args]),
    emit: (method, data) => events.push([method, data]),
    startTrash: (file) => events.push(["start", file])
  }
  const trashProc = { path: "/shots/a.png" }
  const screenshotsService = { remove: (file) => removed.push(file) }
  const context = vm.createContext({ backend, trashProc, screenshotsService })
  backend.finishTrash = qmlFunction("Backend.qml", "finishTrash", "exitCode, exitStatus", context)

  backend.finishTrash(0, 0)
  assert.deepEqual(removed, ["/shots/a.png"])
  assert.equal(events.at(-1)[0], "screenshots.trashed")
  assert.equal(events.at(-1)[1].path, "/shots/a.png")
  assert.equal(trashProc.path, "")

  events.length = 0
  trashProc.path = "/shots/b.png"
  backend.finishTrash(1, 0)
  assert.deepEqual(removed, ["/shots/a.png"])
  assert.ok(events.some((e) => e[0] === "screenshots.trashFailed"))
  assert.ok(!events.some((e) => e[0] === "screenshots.trashed"))

  events.length = 0
  trashProc.path = "/shots/c.png"
  backend.trashQueue = ["/shots/d.png"]
  backend.finishTrash(1, 0)
  assert.deepEqual(events.at(-1), ["start", "/shots/d.png"])
  assert.deepEqual(backend.trashQueue, [])
})

test("the site demo offers the screenshot keyboard shortcuts", () => {
  const source = fs.readFileSync(path.join(__dirname, "../site/public/launcher.js"), "utf8")
  assert.match(source, /performIfOffered\(\[[^\]]*"copy-path"\]\)/)
  assert.match(source, /performIfOffered\(\[[^\]]*"delete-screenshot"\]\)/)
})

test("a pending screenshot refresh cannot redirect an action to another file", () => {
  const requests = []
  const window = {
    searchPending: false, selectedRow: { itemId: "screenshot:/shots/old.png" },
    query: "screen", argDefs: [], argValues: {}, actionPanelOpen: true,
    flushScreenshotRefresh: () => {
      // The rebuild selects the next file, or nothing if the grid is empty.
      window.selectedRow = null
    },
    request: (payload) => requests.push(payload)
  }
  const perform = qmlFunction("ui/LauncherWindow.qml", "perform", "actionId, index", vm.createContext({ window, RootSearch: RS }))
  assert.doesNotThrow(() => perform("copy-image", undefined))
  assert.deepEqual(JSON.parse(JSON.stringify(requests)), [{ id: "screenshot:/shots/old.png", action: "copy-image", query: "screen", arguments: {} }])

  window.selectedRow = { itemId: "screenshot:/shots/old.png" }
  window.argValues = {}
  window.flushScreenshotRefresh = () => { window.selectedRow = { itemId: "screenshot:/shots/new.png" } }
  perform("delete-screenshot", undefined)
  assert.equal(requests[1].id, "screenshot:/shots/old.png")
})
