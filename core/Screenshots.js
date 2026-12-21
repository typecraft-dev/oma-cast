// Screenshots browsing for the Search Screenshots grid. Pure logic:
// directory discovery, find output parsing, date labels, search, grid lines,
// candidates and actions. QML's ScreenshotsService runs find and calls this.

var COLUMNS = 4
var MAX_ENTRIES = 200

var IMAGE_MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif"
}

var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function extension(name) {
  var base = String(name || "").split("/").pop()
  var dot = base.lastIndexOf(".")
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ""
}

function isImage(name) {
  return !!IMAGE_MIME[extension(name)]
}

function mimeFor(name) {
  return IMAGE_MIME[extension(name)] || ""
}

function basename(path) {
  var value = String(path || "")
  return value.slice(value.lastIndexOf("/") + 1)
}

// Legacy captures live directly in ~/Pictures with a screenshot-* name while
// newer Omasnap captures have their own folder. Filter the shared folder so
// ordinary photos do not fill the grid.
function isLegacyScreenshotName(name) {
  return /screenshot/i.test(basename(name))
}

function expandPath(value, home) {
  var raw = String(value || "").trim()
  if (!raw) return ""
  var root = String(home || "").replace(/\/+$/, "")
  if (raw === "~") raw = root || "/"
  else if (raw.indexOf("~/") === 0) raw = root + raw.slice(1)
  if (raw.charAt(0) !== "/") raw = (root || "/") + "/" + raw
  raw = raw.replace(/\/+$/, "")
  return raw || "/"
}

function envDirs(value, home) {
  var out = []
  var parts = String(value || "").split(":")
  for (var i = 0; i < parts.length; i++) {
    var path = expandPath(parts[i], home)
    if (path) out.push(path)
  }
  return out
}

// Directory order: Omasnap/Omarchy override, Pictures/Screenshots, legacy
// Pictures, then configured screenshotDirs. Strict means only files named
// like screenshots are included from that directory.
function resolveDirs(home, configured, env) {
  var specs = []
  var byPath = ({})
  function add(path, strict) {
    if (!path) return
    if (Object.prototype.hasOwnProperty.call(byPath, path)) {
      if (!strict) specs[byPath[path]].strict = false
      return
    }
    byPath[path] = specs.length
    specs.push({ path: path, strict: !!strict })
  }
  var vars = env || ({})
  var override = String(vars.OMASNAP_SCREENSHOT_DIR || vars.OMARCHY_SCREENSHOT_DIR || "")
  var overrides = envDirs(override, home)
  for (var i = 0; i < overrides.length; i++) add(overrides[i], false)
  add(expandPath("~/Pictures/Screenshots", home), false)
  add(expandPath("~/Pictures", home), true)
  var extra = Array.isArray(configured) ? configured : []
  for (var j = 0; j < extra.length; j++) {
    if (typeof extra[j] === "string" && extra[j].trim()) add(expandPath(extra[j], home), false)
  }
  return specs
}

function insideDir(path, dir) {
  if (dir === "/") return path.charAt(0) === "/"
  return path.indexOf(dir + "/") === 0
}

// GNU find -printf '%T@\t%p\n' output. A path inside any non-strict directory
// passes; a path only inside a strict directory must look like a screenshot.
// Duplicate paths from overlapping directories collapse to one row.
function parseListing(text, specs) {
  var dirs = Array.isArray(specs) ? specs : []
  if (dirs.length === 0) return []
  var lines = String(text || "").split("\n")
  var seen = ({})
  var out = []
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/\r$/, "")
    if (!line) continue
    var tab = line.indexOf("\t")
    if (tab <= 0) continue
    var stamp = parseFloat(line.slice(0, tab))
    var path = line.slice(tab + 1)
    if (!isFinite(stamp) || path.charAt(0) !== "/") continue
    var name = basename(path)
    if (!isImage(name)) continue
    var inNonStrict = false
    var inStrict = false
    for (var j = 0; j < dirs.length; j++) {
      var spec = dirs[j]
      if (!spec || !spec.path || !insideDir(path, spec.path)) continue
      if (spec.strict) inStrict = true
      else { inNonStrict = true; break }
    }
    if (!inNonStrict && (!inStrict || !isLegacyScreenshotName(name))) continue
    if (seen[path]) continue
    seen[path] = true
    out.push({
      name: name,
      path: path,
      mimeType: mimeFor(name),
      modifiedAt: Math.round(stamp * 1000)
    })
  }
  out.sort(function(a, b) {
    if (b.modifiedAt !== a.modifiedAt) return b.modifiedAt - a.modifiedAt
    return a.path < b.path ? -1 : (a.path > b.path ? 1 : 0)
  })
  return out.slice(0, MAX_ENTRIES)
}

function pad2(value) {
  return value < 10 ? "0" + value : String(value)
}

function clockLabel(ms, hour12) {
  var d = new Date(ms)
  var hours = d.getHours()
  var minutes = pad2(d.getMinutes())
  if (!hour12) return pad2(hours) + ":" + minutes
  var suffix = hours >= 12 ? "PM" : "AM"
  var shown = hours % 12
  if (shown === 0) shown = 12
  return shown + ":" + minutes + " " + suffix
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function dateLabel(ms, nowMs, hour12) {
  var d = new Date(ms)
  var n = new Date(nowMs)
  var time = clockLabel(ms, hour12)
  if (sameDay(d, n)) return "Today, " + time
  var yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1)
  if (sameDay(d, yesterday)) return "Yesterday, " + time
  var year = d.getFullYear() === n.getFullYear() ? "" : " " + d.getFullYear()
  return d.getDate() + " " + MONTHS[d.getMonth()] + year + ", " + time
}

function fileUrl(path) {
  return "file://" + String(path || "").split("/").map(function(part) {
    return encodeURIComponent(part)
  }).join("/")
}

function idFor(path) {
  return "screenshot:" + String(path || "")
}

function candidate(entry, label) {
  return {
    id: idFor(entry.path),
    type: "command",
    kind: "screenshot",
    title: String(entry.name || basename(entry.path)),
    subtitle: String(label || ""),
    typeLabel: "Screenshot",
    glyph: "",
    iconName: "",
    path: String(entry.path || ""),
    imageSource: String(entry.imageSource || fileUrl(entry.path)),
    mimeType: String(entry.mimeType || mimeFor(entry.name)),
    modifiedAt: Number(entry.modifiedAt) || 0,
    rootSearch: { when: "always" }
  }
}

// Search recent screenshots by filename or date label, keeping newest first.
function search(entries, query, nowMs, hour12) {
  var list = Array.isArray(entries) ? entries : []
  var tokens = String(query || "").toLowerCase().trim().split(/\s+/).filter(function(t) { return t.length > 0 })
  var out = []
  for (var i = 0; i < list.length; i++) {
    var entry = list[i]
    if (!entry || !entry.path) continue
    var label = dateLabel(Number(entry.modifiedAt) || 0, nowMs, hour12)
    if (tokens.length > 0) {
      var haystack = (String(entry.name || "") + " " + label).toLowerCase()
      var match = true
      for (var j = 0; j < tokens.length; j++) {
        if (haystack.indexOf(tokens[j]) < 0) { match = false; break }
      }
      if (!match) continue
    }
    out.push(candidate(entry, label))
  }
  return out
}

// One section with no title so the launcher renders the grid without a header.
function sections(entries, query, nowMs, hour12) {
  var rows = search(entries, query, nowMs, hour12)
  return rows.length ? [{ id: "screenshots", title: "", rows: rows }] : []
}

// Packs sections into grid lines: [{section}, {cells: [candidate…]}].
function gridLines(sectionList, columns) {
  var out = []
  for (var s = 0; s < sectionList.length; s++) {
    out.push({ section: sectionList[s] })
    var rows = sectionList[s].rows
    for (var i = 0; i < rows.length; i += columns) out.push({ cells: rows.slice(i, i + columns) })
  }
  return out
}

function actionsFor(entry) {
  return [
    { id: "copy-image", title: "Copy Image", shortcut: "↵", section: "primary", icon: "\uf0c5" },
    { id: "open-screenshot", title: "Open", shortcut: "Ctrl ↵", section: "primary", icon: "\uf15c" },
    { id: "show-in-files", title: "Show in File Manager", shortcut: "", section: "primary", icon: "\uf07c" },
    { id: "copy-path", title: "Copy Path", shortcut: "Ctrl Shift C", section: "copy", icon: "\uf0c5" },
    { id: "delete-screenshot", title: "Move to Trash", shortcut: "Ctrl D", section: "delete", icon: "\uf1f8" }
  ]
}

function aboutFor(c) {
  return [
    { label: "Name", value: c.title },
    { label: "Path", value: c.path },
    { label: "Captured", value: c.subtitle },
    { label: "Type", value: c.typeLabel || "Screenshot" }
  ].filter(function(r) { return r.value })
}

if (typeof module !== "undefined") {
  module.exports = {
    COLUMNS: COLUMNS,
    MAX_ENTRIES: MAX_ENTRIES,
    isImage: isImage,
    mimeFor: mimeFor,
    basename: basename,
    isLegacyScreenshotName: isLegacyScreenshotName,
    resolveDirs: resolveDirs,
    parseListing: parseListing,
    dateLabel: dateLabel,
    fileUrl: fileUrl,
    idFor: idFor,
    candidate: candidate,
    search: search,
    sections: sections,
    gridLines: gridLines,
    actionsFor: actionsFor,
    aboutFor: aboutFor
  }
}
