// File search matching (SPEC §8.6 "name match first, then path, sorted by
// recency"). Pure: entries are {p: path, n: name, d: isDir, m: mtimeMs}.
// The walker that produces them lives in electron/src/file-index.js; this
// module only ranks and shapes them, so both platforms can share it. [D]

// SPEC default excludes; AppData added for Windows (huge, low value) [D].
var DEFAULT_EXCLUDE_DIRS = ["node_modules", ".git", ".cache", "CACHEDIR.TAG", ".jj", "AppData"]

function isHidden(name) {
  var n = String(name || "")
  return n.charAt(0) === "." || n.charAt(0) === "$"   // dotfiles + Windows hidden/系统 prefixes
}

// Case-insensitive subsequence: every char of `needle` appears in `hay`
// in order. Returns 0 for no match, otherwise a quality score in (0, 1]
// that rewards contiguous and early matches. Cheap enough for 100k rows.
// The L variants take already-lowered strings so match() can lower each
// entry once per query (or reuse the index's cached nl/pl) instead of
// once per token — the per-keystroke cost that made typing arrive a word
// at a time. [D]
function subsequenceL(n, h) {
  if (!n) return 1
  var i = 0, qi = 0, score = 0, streak = 0, first = -1
  if (n.length > h.length) return 0
  for (; qi < n.length; qi++) {
    var ch = n.charAt(qi)
    var at = h.indexOf(ch, i)
    if (at < 0) return 0
    if (first < 0) first = at
    streak = (at === i && i > 0) ? streak + 1 : 0
    score += 1 + streak * 0.5 - Math.min(at - i, 10) * 0.02
    i = at + 1
  }
  // Whole-query position bonus: matches near the start rank higher.
  score += Math.max(0, 8 - first) * 0.1
  return score / (n.length + 2)
}

function subsequence(needle, hay) {
  return subsequenceL(String(needle || "").toLowerCase(), String(hay || "").toLowerCase())
}

// Quality of one token against a single string: exact > prefix > word >
// substring > subsequence.
function tokenScoreL(t, s) {
  if (!t) return 1
  if (s === t) return 100
  if (s.indexOf(t) === 0) return 80
  if (s.indexOf(t) > 0) {
    var before = s.charAt(s.indexOf(t) - 1)
    if (before === " " || before === "-" || before === "_" || before === "." || before === "/") return 70
    return 60
  }
  var sub = subsequenceL(t, s)
  return sub > 0 ? 30 + sub * 20 : 0
}

function tokenScore(token, text) {
  return tokenScoreL(String(token || "").toLowerCase(), String(text || "").toLowerCase())
}

// Order per SPEC: all-token name matches first, then name+path mixes, then
// path-only; within a tier by quality, then recency (mtime), then name.
// Returns the top `limit` matches: [{entry, tier, quality}].
function match(entries, query, opts) {
  opts = opts || {}
  var limit = opts.limit || 30
  // nameOnly (the root-search app-query guard): a single-token name query
  // ("files", "notes") must match the file NAME. Without it a path-only
  // hit — C:\…\Files\data.db for "files" — fills the Files section and
  // an app search looks like a file search. Path bags stay for
  // multi-token and path-like queries (see backend.js). [D]
  var nameOnly = !!opts.nameOnly
  var tokens = String(query || "").trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0 || !entries || entries.length === 0) return []
  var minQuality = opts.minQuality || 0
  var out = []
  for (var e = 0; e < entries.length; e++) {
    var entry = entries[e]
    // Lower once per entry per query (the file-index caches nl/pl, so
    // this is usually free) instead of once per token per entry.
    var nl = entry.nl !== undefined ? entry.nl : String(entry.n || "").toLowerCase()
    var pl = null
    if (!nameOnly) pl = entry.pl !== undefined ? entry.pl : String(entry.p || "").toLowerCase()
    var quality = 0
    var allInName = true
    var ok = true
    for (var t = 0; t < tokens.length; t++) {
      var nameScore = tokenScoreL(tokens[t], nl)
      if (nameScore > 0) { quality += nameScore; continue }
      if (nameOnly) { ok = false; break }
      allInName = false
      var pathScore = tokenScoreL(tokens[t], pl)
      if (pathScore > 0) { quality += pathScore * 0.5; continue }
      ok = false
      break
    }
    if (!ok || quality < minQuality) continue
    var tier = allInName ? 0 : (tokens.length > 1 ? 1 : 2)
    out.push({ entry: entry, tier: tier, quality: quality })
  }
  out.sort(function(a, b) {
    if (a.tier !== b.tier) return a.tier - b.tier
    if (a.quality !== b.quality) return b.quality - a.quality
    var am = Number(a.entry.m) || 0
    var bm = Number(b.entry.m) || 0
    if (am !== bm) return bm - am
    return String(a.entry.n).length - String(b.entry.n).length
  })
  return out.slice(0, limit)
}

// The row shape ResultRow renders (glyph in the bundled Nerd Font).
function candidate(entry) {
  var dir = !!entry.d
  return {
    id: "file:" + entry.p,
    type: "file",
    kind: "file",
    title: entry.n,
    subtitle: parentOf(entry.p),
    typeLabel: dir ? "Folder" : "File",
    glyph: dir ? "" : "",   // nf-fa-folder / nf-fa-file
    glyphFont: "",
    path: entry.p,
    isDir: dir,
    rootSearch: { when: "searching" }
  }
}

function parentOf(p) {
  var s = String(p || "").replace(/[\\/]+$/, "")
  var at = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"))
  return at > 0 ? s.slice(0, at) : s
}

function extOf(p) {
  var s = String(p || "").replace(/[\\/]+$/, "")
  var slash = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"))
  var base = slash >= 0 ? s.slice(slash + 1) : s
  var dot = base.lastIndexOf(".")
  // Leading dot (e.g. ".bashrc", ".env") is a dotfile name, not an extension.
  return dot > 0 ? base.slice(dot).toLowerCase() : ""
}

var IMAGE_EXTS = {
  ".png": 1, ".jpg": 1, ".jpeg": 1, ".gif": 1, ".bmp": 1, ".webp": 1,
  ".svg": 1, ".ico": 1, ".tif": 1, ".tiff": 1, ".heic": 1, ".heif": 1, ".avif": 1
}

var VIDEO_EXTS = {
  ".mp4": 1, ".mkv": 1, ".avi": 1, ".mov": 1, ".wmv": 1, ".flv": 1,
  ".webm": 1, ".m4v": 1, ".mpg": 1, ".mpeg": 1, ".3gp": 1, ".ts": 1, ".mts": 1, ".vob": 1
}

// Known binary / container extensions where Vim or Notepad would show junk.
// Everything else (code, text, configs, extensionless files like Makefile) gets
// Open in Vim and Open in Notepad. [D]
var BINARY_EXTS = {
  ".mp3": 1, ".wav": 1, ".flac": 1, ".aac": 1, ".ogg": 1, ".m4a": 1, ".wma": 1, ".opus": 1,
  ".zip": 1, ".7z": 1, ".rar": 1, ".tar": 1, ".gz": 1, ".bz2": 1, ".xz": 1, ".iso": 1,
  ".exe": 1, ".dll": 1, ".msi": 1, ".sys": 1, ".so": 1, ".dylib": 1, ".bin": 1, ".wasm": 1,
  ".pdf": 1, ".doc": 1, ".docx": 1, ".xls": 1, ".xlsx": 1, ".ppt": 1, ".pptx": 1,
  ".odt": 1, ".ods": 1, ".odp": 1,
  ".db": 1, ".sqlite": 1, ".sqlite3": 1,
  ".ttf": 1, ".otf": 1, ".woff": 1, ".woff2": 1,
  ".lnk": 1, ".pyc": 1, ".class": 1, ".o": 1, ".obj": 1
}

// File rows: Open / Reveal in Explorer, type-matched Open-with actions
// (Photos for images, VLC for video, Vim + Notepad for text/other files),
// Copy File, and Copy Path. No favorites or aliases — those settings would
// outlive the file. [D]
function actionsForFile(candidateRow) {
  var list = [
    { id: "open", title: "Open", shortcut: "↵", section: "primary", icon: "\uf08e" },
    { id: "reveal", title: "Reveal in Explorer", shortcut: "Ctrl ↵", section: "primary", icon: "\uf06e" }
  ]
  if (candidateRow && !candidateRow.isDir) {
    var ext = extOf(candidateRow.path)
    if (IMAGE_EXTS[ext]) {
      list.push({ id: "open-photos", title: "Open in Photos", shortcut: "", section: "open-with", icon: "\uf03e" })
    } else if (VIDEO_EXTS[ext]) {
      list.push({ id: "open-vlc", title: "Open in VLC", shortcut: "", section: "open-with", icon: "\uf03d" })
    } else if (!BINARY_EXTS[ext]) {
      list.push({ id: "open-vim", title: "Open in Vim", shortcut: "", section: "open-with", icon: "\uf120" })
      list.push({ id: "open-notepad", title: "Open in Notepad", shortcut: "", section: "open-with", icon: "\uf15c" })
    }
  }
  list.push({ id: "copy-file", title: "Copy File", shortcut: "", section: "copy", icon: "\uf0c5" })
  list.push({ id: "copy-path", title: "Copy Path", shortcut: "Ctrl Shift C", section: "copy", icon: "\uf0c5" })
  return list
}

if (typeof module !== "undefined") {
  module.exports = {
    DEFAULT_EXCLUDE_DIRS: DEFAULT_EXCLUDE_DIRS,
    isHidden: isHidden,
    subsequence: subsequence,
    tokenScore: tokenScore,
    match: match,
    candidate: candidate,
    parentOf: parentOf,
    extOf: extOf,
    actionsForFile: actionsForFile
  }
}
