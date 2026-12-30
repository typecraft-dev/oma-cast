// Global application hotkeys (Record Hotkey, ref 04 §3 "Hotkey" column): what
// a key press means, what else already has those keys, and the Hyprland Lua
// that binds the saved ones. Pure logic, no Qt: the I/O is in
// services/HotkeyService.qml.
//
// A hotkey is stored as settings.json commands[id].hotkey:
//   { mods: ["SUPER", "SHIFT"], code: 39, key: "S", title: "Signal", replaces: ["SUPER + SHIFT + S"] }
// `code` is the XKB keycode (Hyprland's code:N), so Shift and the layout
// can't change which key is bound; `key` is only the keycap shown for it.
// `replaces` holds binds the user agreed to replace, spelled as hl.unbind
// needs them. [D]

var MODS = ["SUPER", "CTRL", "ALT", "SHIFT"]
var MOD_BITS = { SHIFT: 1, CTRL: 4, ALT: 8, SUPER: 64 }
var MOD_NAMES = { SUPER: "Super", CTRL: "Ctrl", ALT: "Alt", SHIFT: "Shift" }
// Qt::KeyboardModifier values.
var QT_MODS = { SHIFT: 0x02000000, CTRL: 0x04000000, ALT: 0x08000000, SUPER: 0x10000000 }

var KEY_NAMES = {
  space: "Space", return: "↵", kp_enter: "↵", tab: "Tab", escape: "Esc", backspace: "⌫", delete: "Del",
  insert: "Ins", left: "←", right: "→", up: "↑", down: "↓", prior: "PgUp", next: "PgDn", home: "Home", end: "End",
  comma: ",", period: ".", slash: "/", backslash: "\\", semicolon: ";", apostrophe: "'", grave: "`",
  minus: "-", equal: "=", bracketleft: "[", bracketright: "]", less: "<", print: "Print"
}

// omacast's own in-window keys: a global hotkey would take them first, here and
// in every app. "<modmask> <keysym>" -> what omacast uses it for.
var LAUNCHER_KEYS = (function() {
  var keys = {}
  function add(mods, names, use) { names.split(" ").forEach(function(n) { keys[mask(mods.split(" ")) + " " + n] = use }) }
  add("CTRL", "k", "Actions")
  add("ALT", "k", "Actions (vim navigation)")
  add("CTRL", "p", "the filter")
  add("CTRL", "t", "toast actions")
  add("CTRL", "n j", "moving down")
  add("CTRL", "d", "Delete")
  add("CTRL", "o", "Open")
  add("CTRL", "v", "Paste")
  add("CTRL", "return", "the second action")
  add("CTRL", "1 2 3 4 5 6 7 8 9", "picking a result")
  add("CTRL", "0 minus equal", "zoom")
  add("CTRL", "bracketleft", "Back")
  add("CTRL", "up down", "jumping sections")
  add("CTRL ALT", "up down", "reordering favorites")
  add("CTRL SHIFT", "k", "About")
  add("CTRL SHIFT", "f", "Favorites")
  add("CTRL SHIFT", "c", "Copy")
  add("CTRL SHIFT", "p", "Pin")
  add("CTRL SHIFT", "d", "Delete All")
  add("CTRL SHIFT", "v", "Paste")
  add("CTRL SHIFT", "return", "the third action")
  add("ALT SHIFT", "d", "Disable Command")
  add("CTRL", "u backspace", "editing the search")
  add("CTRL SHIFT", "equal", "zoom")
  add("SUPER", "j k", "moving in the list")
  add("SUPER", "v", "Paste")
  add("SUPER", "backspace", "clearing the search")
  return keys
})()

function mask(mods) {
  return (mods || []).reduce(function(sum, m) { return sum | (MOD_BITS[m] || 0) }, 0)
}

function modsOfMask(bits) {
  return MODS.filter(function(m) { return bits & MOD_BITS[m] })
}

function modsOfQt(modifiers) {
  return MODS.filter(function(m) { return modifiers & QT_MODS[m] })
}

// The modifier a key is by itself, by its keysym name; "" for other keys.
function modifierOf(keysym) {
  var m = /^(Shift|Control|Alt|Meta|Super|Hyper)_[LR]$/.exec(keysym || "")
  if (!m) return ""
  return { Shift: "SHIFT", Control: "CTRL", Alt: "ALT", Meta: "ALT", Super: "SUPER", Hyper: "SUPER" }[m[1]]
}

function isLockKey(keysym) {
  return /^(Caps_Lock|Num_Lock|Shift_Lock|ISO_.*)$/.test(keysym || "")
}

// Space-separated keycaps, the form ui/KeyHint draws. All four modifiers are
// the Hyper key.
function label(mods, key) {
  var caps = mask(mods) === mask(MODS) ? ["Hyper"]
    : MODS.filter(function(m) { return (mods || []).indexOf(m) >= 0 }).map(function(m) { return MOD_NAMES[m] })
  return (key ? caps.concat([key]) : caps).join(" ")
}

function keyName(keysym) {
  var name = String(keysym || "")
  var known = KEY_NAMES[name.toLowerCase()]
  if (known) return known
  if (name.length === 1) return name.toUpperCase()
  return name.replace(/^XF86/, "").replace(/_/g, "")
}

// keycode -> unshifted keysym name, from `xkbcli compile-keymap` output.
function parseKeymap(text) {
  var source = String(text || "")
  var codes = {}
  var match
  var codeLine = /<([^>\s]+)>\s*=\s*(\d+)\s*;/g
  while ((match = codeLine.exec(source))) codes[match[1]] = match[2]
  var keymap = {}
  var block = /\bkey\s+<([^>\s]+)>\s*\{([\s\S]*?)\}\s*;/g
  while ((match = block.exec(source))) {
    // Drop "type=", "symbols[Group1]=" and the like, so the first list is the symbols.
    var body = match[2].replace(/\b\w+\s*(\[[^\]]*\])?\s*=\s*/g, "")
    var symbol = /\[\s*([^,\]\s]+)/.exec(body)
    if (symbol && codes[match[1]] !== undefined && symbol[1] !== "NoSymbol") keymap[codes[match[1]]] = symbol[1]
  }
  return keymap
}

// A key press while recording:
//   { held: mods }        only modifiers so far
//   { name, mods }        a key; `hotkey` when it can be one, else `error`
// `modifiers` is Qt's event.modifiers, `code` its nativeScanCode.
function fromKey(modifiers, code, keymap) {
  var keysym = keymap[code] || ""
  var mods = modsOfQt(modifiers)
  var own = modifierOf(keysym)
  if (own) return { held: MODS.filter(function(m) { return m === own || mods.indexOf(m) >= 0 }) }
  if (isLockKey(keysym)) return { held: mods }
  var out = { name: keysym, mods: mods }
  var functionKey = /^F\d+$/.test(keysym)
  if (!keysym) out.error = "That key can't be a hotkey"
  else if (!functionKey && !mods.some(function(m) { return m !== "SHIFT" })) out.error = "Add Super, Ctrl or Alt"
  else out.hotkey = { mods: mods, code: Number(code), key: keyName(keysym) }
  return out
}

function valid(hotkey) {
  return !!hotkey && Array.isArray(hotkey.mods) && hotkey.mods.every(function(m) { return MOD_BITS[m] })
    && typeof hotkey.code === "number" && hotkey.code % 1 === 0 && hotkey.code >= 9 && hotkey.code <= 767
    && typeof hotkey.key === "string" && hotkey.key.length > 0
}

function chordLabel(hotkey) {
  return valid(hotkey) ? label(hotkey.mods, hotkey.key) : ""
}

function sameKeys(a, b) {
  return valid(a) && valid(b) && a.code === b.code && mask(a.mods) === mask(b.mods)
}

function bindString(mods, key) {
  return MODS.filter(function(m) { return mods.indexOf(m) >= 0 }).concat([key]).join(" + ")
}

var OWN_SUFFIX = " (omacast)"

// Whether a `hyprctl binds -j` entry is pressed with the hotkey's keys.
function bindMatches(bind, hotkey, keymap) {
  if (bind.mouse || bind.catch_all) return false
  // A submap's binds only count inside it, unless they are universal.
  if (bind.submap && String(bind.submap_universal) !== "true") return false
  if (bind.modmask !== mask(hotkey.mods)) return false
  if (bind.keycode) return bind.keycode === hotkey.code
  var key = String(bind.key || "").toLowerCase()
  return key === "code:" + hotkey.code || (key !== "" && key === String(keymap[hotkey.code] || "").toLowerCase())
}

// What already has these keys, or null. env: { binds, keymap, commands }.
//   reserved  omacast's own global shortcuts: never replaced
//   command   another application's hotkey; taking it moves it
//   hyprland  a bind from Omarchy or the user's config; `replaces` unbinds it
//   launcher  a key omacast uses inside its window
function conflict(hotkey, commandId, env) {
  var commands = env.commands || {}
  var found = (env.binds || []).filter(function(b) {
    return String(b.description || "").slice(-OWN_SUFFIX.length) !== OWN_SUFFIX && bindMatches(b, hotkey, env.keymap)
  })
  var reserved = found.filter(function(b) { return /\boma-?cast\b/i.test(b.description || "") })[0]
  if (reserved) return { kind: "reserved", title: reserved.description }

  var ids = Object.keys(commands)
  for (var i = 0; i < ids.length; i++) {
    var other = commands[ids[i]] && commands[ids[i]].hotkey
    if (ids[i] !== commandId && sameKeys(other, hotkey))
      return { kind: "command", commandId: ids[i], title: other.title || ids[i], replaces: other.replaces || [] }
  }

  if (found.length) {
    var replaces = []
    found.forEach(function(b) {
      var key = bindString(modsOfMask(b.modmask), b.keycode ? "code:" + b.keycode : String(b.key))
      if (replaces.indexOf(key) < 0) replaces.push(key)
    })
    var named = found.filter(function(b) { return b.description })[0]
    return { kind: "hyprland", title: named ? named.description : "a Hyprland binding", replaces: replaces }
  }

  var use = LAUNCHER_KEYS[mask(hotkey.mods) + " " + String(env.keymap[hotkey.code] || "").toLowerCase()]
  return use ? { kind: "launcher", title: use, replaces: [] } : null
}

// The value to store for `hotkey` on `commandId`, given its current one and
// the conflict the user accepted. A bind already replaced stays replaced when
// the same keys are recorded again or move to another application.
function record(hotkey, title, current, accepted) {
  var replaces = accepted && accepted.replaces.length ? accepted.replaces
    : sameKeys(current, hotkey) ? (current.replaces || []) : []
  return { mods: hotkey.mods, code: hotkey.code, key: hotkey.key, title: String(title), replaces: replaces }
}

function luaString(value) {
  return '"' + String(value).replace(/[\\"]/g, "\\$&").replace(/[\x00-\x1f\x7f]/g, function(c) {
    return "\\" + ("00" + c.charCodeAt(0)).slice(-3)
  }) + '"'
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'"
}

var UNBIND = /^[A-Za-z0-9_:+ ]+$/

// The file Omarchy loads on every Hyprland config load
// (~/.local/state/omarchy/toggles/hypr); "" when there is nothing to bind.
// The binds run `omacast run`, which focuses the app's window or launches it.
// It does nothing once the plugin at `manifest` is gone, so a removed omacast
// leaves no keys taken over.
function luaFile(commands, manifest) {
  var unbinds = [], binds = []
  Object.keys(commands || {}).sort().forEach(function(id) {
    var settings = commands[id] || {}
    var hotkey = settings.hotkey
    if (id.indexOf("app:") !== 0 || settings.enabled === false || !valid(hotkey)) return
    ;(hotkey.replaces || []).forEach(function(key) { if (UNBIND.test(key) && unbinds.indexOf(key) < 0) unbinds.push(key) })
    binds.push("o.bind(" + luaString(bindString(hotkey.mods, "code:" + hotkey.code)) + ", "
      + luaString((hotkey.title || id) + OWN_SUFFIX) + ", "
      + luaString("omarchy-shell omacast run " + shellQuote(id)) + ", { submap_universal = true })")
  })
  if (!binds.length) return ""
  return [
    "-- Written by omacast (Ctrl+K, Record Hotkey); rewritten on every change.",
    "local plugin = io.open(" + luaString(manifest) + ")",
    "if not plugin then return end",
    "plugin:close()",
    ""
  ].concat(unbinds.map(function(key) { return "hl.unbind(" + luaString(key) + ")" }), binds, [""]).join("\n")
}

if (typeof module !== "undefined") {
  module.exports = {
    MODS: MODS, QT_MODS: QT_MODS, mask: mask, modsOfMask: modsOfMask, modsOfQt: modsOfQt, modifierOf: modifierOf,
    label: label, keyName: keyName, parseKeymap: parseKeymap, fromKey: fromKey, valid: valid, chordLabel: chordLabel,
    sameKeys: sameKeys, bindString: bindString, bindMatches: bindMatches, conflict: conflict, record: record,
    luaString: luaString, shellQuote: shellQuote, luaFile: luaFile
  }
}
