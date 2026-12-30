const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const H = require("../core/Hotkeys.js")
const RS = require("../core/RootSearch.js")

// `xkbcli compile-keymap` in miniature, including the multi-line key blocks.
const KEYMAP_TEXT = `xkb_keymap {
xkb_keycodes "(unnamed)" {
\tminimum = 8;
\t<ESC>                = 9;
\t<AE01>               = 10;
\t<AD01>               = 24;
\t<AC02>               = 39;
\t<LFSH>               = 50;
\t<AC04>               = 41;
\t<SPCE>               = 65;
\t<FK09>               = 75;
\t<LALT>               = 64;
\t<LWIN>               = 133;
\t<CAPS>               = 66;
};
xkb_symbols "(unnamed)" {
\tkey <ESC>                {\t[          Escape ] };
\tkey <AE01>               {\t[               1,          exclam ] };
\tkey <AD01>               {
\t\ttype= "ALPHABETIC",
\t\tsymbols[Group1]= [ q, Q ]
\t};
\tkey <AC02>               {\t[               s,               S ] };
\tkey <AC04>               {\t[               f,               F ] };
\tkey <LFSH>               {\t[         Shift_L ] };
\tkey <SPCE>               {\t[           space ] };
\tkey <FK09>               {
\t\ttype= "CTRL+ALT",
\t\tsymbols[Group1]= [ F9, F9 ],
\t\tactions[Group1]= [ SwitchScreen(screen=9) ]
\t};
\tkey <LALT>               {\t[ Alt_L, Meta_L ] };
\tkey <LWIN>               {\t[         Super_L ] };
\tkey <CAPS>               {\t[       Caps_Lock ] };
};
};`
const keymap = H.parseKeymap(KEYMAP_TEXT)
const Q = H.QT_MODS
const key = (mods, code) => H.fromKey(mods.reduce((sum, m) => sum | Q[m], 0), code, keymap)
const hotkey = (mods, code) => key(mods, code).hotkey

const bind = (modmask, over) => Object.assign({ modmask, key: "", keycode: 0, submap: "", submap_universal: false,
  mouse: false, catch_all: false, description: "" }, over)
const conflict = (hk, env, id = "app:signal") => H.conflict(hk, id, Object.assign({ binds: [], keymap, commands: {} }, env))

test("the keymap gives each keycode its unshifted keysym", () => {
  assert.deepEqual(keymap, { 9: "Escape", 10: "1", 24: "q", 39: "s", 41: "f", 50: "Shift_L", 64: "Alt_L", 65: "space",
    66: "Caps_Lock", 75: "F9", 133: "Super_L" })
})

test("a key press becomes a hotkey by keycode, so Shift doesn't change the key", () => {
  assert.deepEqual(hotkey(["SUPER", "SHIFT"], 10), { mods: ["SUPER", "SHIFT"], code: 10, key: "1" })
  assert.deepEqual(hotkey(["SUPER"], 65), { mods: ["SUPER"], code: 65, key: "Space" })
  assert.equal(H.chordLabel(hotkey(["SHIFT", "SUPER"], 41)), "Super Shift F")
  assert.equal(H.chordLabel(hotkey(["SUPER", "CTRL", "ALT", "SHIFT"], 39)), "Hyper S")
  assert.equal(H.chordLabel(hotkey([], 75)), "F9")
})

test("modifiers alone are only held, and include the key being pressed", () => {
  assert.deepEqual(key([], 133), { held: ["SUPER"] })
  assert.deepEqual(key(["SUPER"], 50), { held: ["SUPER", "SHIFT"] })
  assert.deepEqual(key(["SHIFT"], 64), { held: ["ALT", "SHIFT"] })
  assert.deepEqual(key(["CTRL"], 66), { held: ["CTRL"] })
})

test("a hotkey needs Super, Ctrl or Alt unless it is a function key", () => {
  assert.equal(key([], 24).error, "Add Super, Ctrl or Alt")
  assert.equal(key(["SHIFT"], 24).error, "Add Super, Ctrl or Alt")
  assert.equal(key(["SUPER"], 200).error, "That key can't be a hotkey")
  assert.ok(key(["ALT"], 24).hotkey)
})

test("binds match by keycode or by keysym name, in any case", () => {
  const shiftF = hotkey(["SUPER", "SHIFT"], 41)
  assert.deepEqual(conflict(shiftF, { binds: [bind(65, { key: "F", description: "File manager" })] }),
    { kind: "hyprland", title: "File manager", replaces: ["SUPER + SHIFT + F"] })
  assert.deepEqual(conflict(hotkey(["SUPER"], 10), { binds: [bind(64, { keycode: 10, description: "Workspace 1" })] }),
    { kind: "hyprland", title: "Workspace 1", replaces: ["SUPER + code:10"] })
  assert.equal(conflict(hotkey(["SUPER"], 65), { binds: [bind(64, { key: "SPACE" })] }).title, "a Hyprland binding")
  // Other modifiers, another key, a submap's own bind and mouse binds don't count.
  for (const other of [bind(64, { key: "F" }), bind(65, { key: "G" }), bind(65, { key: "F", submap: "resize" }),
    bind(65, { key: "F", mouse: true })]) assert.equal(conflict(shiftF, { binds: [other] }), null)
  assert.ok(conflict(shiftF, { binds: [bind(65, { key: "F", submap: "resize", submap_universal: "true" })] }))
})

test("omacast's own shortcuts are reserved; its window keys warn", () => {
  const launcher = bind(64, { key: "SPACE", description: "oma-cast launcher" })
  assert.equal(conflict(hotkey(["SUPER"], 65), { binds: [launcher] }).kind, "reserved")
  assert.deepEqual(conflict(hotkey(["CTRL"], 10), {}), { kind: "launcher", title: "picking a result", replaces: [] })
  assert.equal(conflict(hotkey(["SUPER", "CTRL"], 10), {}), null)
})

test("another app's hotkey conflicts, and the generated binds don't", () => {
  const taken = Object.assign(hotkey(["SUPER"], 39), { title: "Obsidian", replaces: ["SUPER + S"] })
  const commands = { "app:obsidian": { hotkey: taken } }
  const own = bind(64, { keycode: 39, description: "Obsidian (omacast)" })
  assert.deepEqual(conflict(hotkey(["SUPER"], 39), { commands, binds: [own] }),
    { kind: "command", commandId: "app:obsidian", title: "Obsidian", replaces: ["SUPER + S"] })
  assert.equal(conflict(hotkey(["SUPER"], 39), { commands, binds: [own] }, "app:obsidian"), null)
})

test("a replaced bind stays replaced when the hotkey is recorded again or moves", () => {
  const first = H.record(hotkey(["SUPER"], 39), "Signal", undefined, { kind: "hyprland", replaces: ["SUPER + S"] })
  assert.deepEqual(first.replaces, ["SUPER + S"])
  assert.deepEqual(H.record(hotkey(["SUPER"], 39), "Signal", first, null).replaces, ["SUPER + S"])
  assert.deepEqual(H.record(hotkey(["SUPER"], 24), "Signal", first, null).replaces, [])
})

const commands = {
  "app:signal-desktop": { hotkey: { mods: ["SUPER", "CTRL"], code: 39, key: "S", title: "Signal", replaces: ["SUPER + SHIFT + F"] } },
  "app:Google Photos": { alias: "gp", hotkey: { mods: [], code: 75, key: "F9", title: "Google Photos", replaces: [] } },
  "app:off": { enabled: false, hotkey: { mods: ["ALT"], code: 24, key: "Q", title: "Off", replaces: ["ALT + Q"] } },
  "app:broken": { hotkey: { mods: ["META"], code: 24, key: "Q" } },
  "omarchy:system.shutdown": { hotkey: { mods: ["ALT"], code: 24, key: "Q", title: "Shut Down", replaces: [] } }
}

test("the generated file binds enabled applications only, and unbinds what was accepted", () => {
  const lua = H.luaFile(commands, "/plugins/omacast/manifest.json")
  assert.match(lua, /^hl\.unbind\("SUPER \+ SHIFT \+ F"\)$/m)
  assert.match(lua, /o\.bind\("SUPER \+ CTRL \+ code:39", "Signal \(omacast\)", "omarchy-shell omacast run 'app:signal-desktop'", \{ submap_universal = true \}\)/)
  assert.match(lua, /"code:75".*'app:Google Photos'/)
  assert.doesNotMatch(lua, /ALT|app:off|app:broken|shutdown/)
  assert.equal(H.luaFile({ "app:signal": { alias: "s" } }, "/m"), "")
  assert.equal(H.luaFile({}, "/m"), "")
})

test("the real US keymap parses", { skip: spawnSync("xkbcli", ["--version"]).status !== 0 }, () => {
  const real = H.parseKeymap(spawnSync("xkbcli", ["compile-keymap", "--layout", "us"], { encoding: "utf8" }).stdout)
  assert.deepEqual([10, 24, 39, 41, 50, 64, 65, 75, 133].map((c) => real[c]),
    ["1", "q", "s", "f", "Shift_L", "Alt_L", "space", "F9", "Super_L"])
})

const hasLua = spawnSync("lua", ["-v"]).status === 0

// Runs the file as Hyprland would, printing what reaches hl.unbind and o.bind.
function runLua(dir, source) {
  const stub = 'hl = { unbind = function(k) io.write("unbind\\0", k, "\\0") end }\n'
    + 'o = { bind = function(k, d, c) io.write("bind\\0", k, "\\0", d, "\\0", c, "\\0") end }\n'
  const file = path.join(dir, "hotkeys.lua")
  fs.writeFileSync(file, stub + source)
  const r = spawnSync("lua", [file], { encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.split("\0").slice(0, -1)
}

test("names with quotes, brackets and newlines stay data in Lua and in the shell", { skip: !hasLua }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omacast-hotkeys-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.writeFileSync(path.join(dir, "manifest.json"), "{}")
  const marker = path.join(dir, "ran")
  const id = `app:x'; touch ${marker}; echo ']] "\\ \n os.exit(1)`
  const title = 'Ev"il\\ ]] \n os.execute("false") --'
  const source = H.luaFile({ [id]: { hotkey: { mods: ["SUPER"], code: 39, key: "S", title, replaces: ["x\") os.exit(1) --"] } } },
    path.join(dir, "manifest.json"))
  const out = runLua(dir, source)
  assert.deepEqual(out.slice(0, 3), ["bind", "SUPER + code:39", title + " (omacast)"])
  // The command's only argument after `run` is the id, byte for byte.
  const shell = spawnSync("bash", ["-c", out[3].replace("omarchy-shell omacast run", "printf %s")], { encoding: "utf8" })
  assert.equal(shell.stdout, id)
  assert.equal(fs.existsSync(marker), false)
})

test("the file does nothing once the plugin is gone", { skip: !hasLua }, (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omacast-hotkeys-"))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  assert.deepEqual(runLua(dir, H.luaFile(commands, path.join(dir, "manifest.json"))), [])
})

test("an app row carries its hotkey and offers record, change and remove", () => {
  const deps = { Frecency: require("../core/Frecency.js"), Hotkeys: H }
  const app = RS.appCandidate({ id: "signal-desktop", name: "Signal" })
  const ids = (ctx) => RS.actionsFor(RS.decorate(app, Object.assign({ nowMs: 0 }, ctx), deps)).map((a) => a.id)
  const titles = (ctx) => RS.actionsFor(RS.decorate(app, Object.assign({ nowMs: 0 }, ctx), deps)).map((a) => a.title)

  assert.ok(titles({ hotkeys: true }).includes("Record Hotkey"))
  assert.ok(!ids({ hotkeys: true }).includes("remove-hotkey"))
  assert.ok(!ids({ hotkeys: false, commands }).includes("record-hotkey"))

  const set = RS.decorate(app, { nowMs: 0, commands, hotkeys: true }, deps)
  assert.equal(set.hotkey, "Super Ctrl S")
  assert.ok(titles({ hotkeys: true, commands }).includes("Change Hotkey"))
  assert.ok(ids({ hotkeys: true, commands }).includes("remove-hotkey"))
  assert.ok(RS.aboutFor(set, 0).some((r) => r.label === "Hotkey" && r.value === "Super Ctrl S"))

  const menu = Object.assign({}, app, { id: "omarchy:system.shutdown", kind: "omarchy-action" })
  assert.ok(!RS.actionsFor(RS.decorate(menu, { nowMs: 0, hotkeys: true }, deps)).some((a) => a.id === "record-hotkey"))
})

test("a reverse-DNS class ending in _app belongs to the app of that name", () => {
  const find = (cls) => RS.findAppWindow([{ class: cls, address: "0x1", focusHistoryID: 0 }],
    RS.appCandidate({ id: "localsend", name: "LocalSend" }).windowKeys)
  assert.equal(find("org.localsend.localsend_app"), "0x1")
  assert.equal(find("org.localsend.localsend"), "")
  assert.equal(find("localsend_app"), "")
})
