// Snippets (SPEC §8, ref 02 §5.2) [D]: saved text that root search finds by
// name or keyword and pastes into the focused app. They live in a hand-
// editable JSON file, ~/.config/omacast/snippets.json:
//
//   { "snippets": [ { "name": "Friendly Greeting", "text": "Hello there!", "keyword": "hi" } ] }
//
// A bare array works too. The keyword acts as an alias: typing it exactly
// puts the snippet on top. Placeholders in the text: {date}, {time},
// {datetime}, {uuid}. Expansion while typing in other apps is not
// done (it needs an evdev reader; SPEC §5.4). Pure logic, no Qt.

var GLYPH = "\uf0ea"   // nf-fa-paste
var MAX_SNIPPETS = 2000
var MAX_TEXT = 100000

function slug(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60)
}

// {snippets, error}: the list from the file's text; bad entries are skipped.
function parse(text) {
  var raw = String(text || "").trim()
  if (!raw) return { snippets: [], error: "" }
  var data
  try { data = JSON.parse(raw) } catch (e) { return { snippets: [], error: "not valid JSON" } }
  var list = Array.isArray(data) ? data : (data && Array.isArray(data.snippets) ? data.snippets : null)
  if (!list) return { snippets: [], error: "expected an array or {\"snippets\": [...]}" }
  var out = []
  var seen = {}
  for (var i = 0; i < list.length && out.length < MAX_SNIPPETS; i++) {
    var s = list[i]
    if (!s || typeof s !== "object") continue
    var name = String(s.name || s.title || "").trim()
    var body = s.text === undefined || s.text === null ? "" : String(s.text)
    if (!name || !body || body.length > MAX_TEXT) continue
    var id = String(s.id || slug(name) || "snippet")
    var base = id, n = 2
    while (seen[id]) id = base + "-" + n++
    seen[id] = true
    out.push({ id: id, name: name, text: body, keyword: String(s.keyword || "").trim().toLowerCase().replace(/\s+/g, "") })
  }
  return { snippets: out, error: "" }
}

function preview(text) {
  var one = String(text).replace(/\s+/g, " ").trim()
  return one.length > 80 ? one.slice(0, 79) + "…" : one
}

function candidate(s) {
  return {
    id: "snippet:" + s.id,
    type: "command",
    kind: "snippet",
    title: s.name,
    subtitle: s.keyword,
    keywords: (s.keyword ? [s.keyword] : []).concat(["snippet"]),
    keyword: s.keyword,
    typeLabel: "Snippet",
    glyph: GLYPH,
    glyphFont: "",
    snippet: s,
    rootSearch: { when: "always" }
  }
}

function pad(n) { return (n < 10 ? "0" : "") + n }

function uuid(random) {
  var hex = "0123456789abcdef", out = ""
  for (var i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) { out += "-"; continue }
    var r = Math.floor(random() * 16)
    if (i === 14) r = 4
    else if (i === 19) r = (r & 3) | 8
    out += hex[r]
  }
  return out
}

// The text with its placeholders filled. env: {now: Date, random}.
function expand(text, env) {
  var now = env && env.now ? env.now : new Date()
  var random = env && env.random ? env.random : Math.random
  var date = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate())
  var time = pad(now.getHours()) + ":" + pad(now.getMinutes())
  return String(text).replace(/\{(date|time|datetime|uuid)\}/g, function(_, key) {
    switch (key) {
      case "date": return date
      case "time": return time
      case "datetime": return date + " " + time
      case "uuid": return uuid(random)
    }
    return _
  })
}

// The Search Snippets view: one section, filtered by name, keyword and text.
function sections(list, query) {
  var q = String(query || "").trim().toLowerCase()
  var words = q ? q.split(/\s+/) : []
  var rows = list.filter(function(s) {
    var hay = (s.name + " " + s.keyword + " " + s.text).toLowerCase()
    return words.every(function(w) { return hay.indexOf(w) >= 0 })
  }).sort(function(a, b) { return a.name.localeCompare(b.name) })
  if (!rows.length) return []
  return [{ id: "snippets", title: rows.length === 1 ? "1 Snippet" : rows.length + " Snippets", rows: rows.map(function(s) {
    var c = candidate(s)
    c.subtitle = preview(s.text)
    c.typeLabel = s.keyword ? s.keyword : ""
    return { candidate: c, record: null }
  }) }]
}

// The detail pane: the full text above its Information rows.
function detail(s) {
  var info = [{ label: "Name", value: s.name }]
  if (s.keyword) info.push({ label: "Keyword", value: s.keyword })
  info.push({ label: "Characters", value: String(s.text.length) })
  return { text: s.text, info: info }
}

// Snippet rows (root and Search Snippets); root rows add the usual
// favorite/alias actions after these.
function actionsFor() {
  return [
    { id: "open", title: "Paste Snippet", shortcut: "\u21b5", section: "primary", icon: GLYPH },
    { id: "copy-snippet", title: "Copy to Clipboard", shortcut: "Ctrl \u21b5", section: "primary", icon: "" },
    { id: "edit-snippet", title: "Edit Snippet", shortcut: "Ctrl E", section: "snippet", icon: "" },
    { id: "create-snippet", title: "Create Snippet", shortcut: "Ctrl Shift N", section: "snippet", icon: "" },
    { id: "open-snippets-file", title: "Open snippets.json", shortcut: "", section: "snippet", icon: "" },
    { id: "delete-snippet", title: "Delete Snippet", shortcut: "Ctrl D", section: "delete", icon: "" }
  ]
}

// The Create/Edit Snippet form's fields, in order.
var FORM_FIELDS = [
  { name: "name", label: "Name", placeholder: "Snippet name, e.g. Friendly Greeting" },
  { name: "text", label: "Text", placeholder: "Snippet text; {date} {time} {datetime} {uuid} are filled in" },
  { name: "keyword", label: "Keyword", placeholder: "Keyword (optional), e.g. hi" }
]

function formView(snippet, preset) {
  var values = snippet ? { name: snippet.name, text: snippet.text, keyword: snippet.keyword }
    : { name: "", text: String(preset && preset.text || ""), keyword: "" }
  return {
    kind: "snippet-form", title: snippet ? "Edit Snippet" : "Create Snippet",
    original: snippet ? snippet.name : "", values: values, step: 0
  }
}

// The file's new text after adding (or replacing, same name) a snippet.
// entry.original: the name of the snippet being edited, replaced too.
function withSnippet(fileText, entry) {
  var name = String(entry && entry.name || "").trim()
  var body = entry && entry.text !== undefined && entry.text !== null ? String(entry.text) : ""
  if (!name) throw new Error("A snippet needs a name")
  if (!body) throw new Error("A snippet needs text")
  if (body.length > MAX_TEXT) throw new Error("Snippet text is too long")
  var keyword = String(entry.keyword || "").trim().toLowerCase()
  if (/\s/.test(keyword)) throw new Error("A keyword cannot contain spaces")
  var original = String(entry.original || "").trim().toLowerCase()
  var list = rawList(fileText)
  var at = -1
  list = list.filter(function(s, i) {
    var n = String(s && (s.name || s.title) || "").trim().toLowerCase()
    if (original && n === name.toLowerCase() && n !== original) throw new Error("Name already in use")
    var drop = n === name.toLowerCase() || (original && n === original)
    if (drop && at < 0) at = i
    return !drop
  })
  if (keyword && list.some(function(s) { return String(s && s.keyword || "").toLowerCase() === keyword }))
    throw new Error("Keyword “" + keyword + "” is already used")
  var item = { name: name, text: body }
  if (keyword) item.keyword = keyword
  if (at >= 0 && at <= list.length) list.splice(at, 0, item)
  else list.push(item)
  return JSON.stringify({ snippets: list }, null, 2) + "\n"
}

function withoutSnippet(fileText, id) {
  var parsed = parse(fileText)
  var target = parsed.snippets.filter(function(s) { return s.id === id })[0]
  if (!target) throw new Error("No snippet " + id)
  var list = rawList(fileText).filter(function(s) {
    return !(s && String(s.name || s.title || "").trim() === target.name && String(s.text) === target.text)
  })
  return JSON.stringify({ snippets: list }, null, 2) + "\n"
}

function rawList(fileText) {
  var raw = String(fileText || "").trim()
  if (!raw) return []
  var data
  try { data = JSON.parse(raw) } catch (e) { throw new Error("Invalid snippets.json") }
  var list = Array.isArray(data) ? data : (data && Array.isArray(data.snippets) ? data.snippets : null)
  if (!list) throw new Error("snippets.json must be an array or {\"snippets\": [...]}")
  return list.slice()
}

if (typeof module !== "undefined") {
  module.exports = {
    GLYPH: GLYPH, FORM_FIELDS: FORM_FIELDS, sections: sections, detail: detail, actionsFor: actionsFor, formView: formView, parse: parse, candidate: candidate, expand: expand,
    withSnippet: withSnippet, withoutSnippet: withoutSnippet, preview: preview
  }
}
