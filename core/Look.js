// Contrast helpers for pairing theme surface colors with text on top of them.
// Pure JS (no Qt or Node imports) so both QML and node:test can load it.

function parseHex(hex) {
  var s = String(hex || "").replace(/^#/, "")
  if (s.length === 3) {
    return {
      r: parseInt(s[0] + s[0], 16) / 255,
      g: parseInt(s[1] + s[1], 16) / 255,
      b: parseInt(s[2] + s[2], 16) / 255,
      a: 1
    }
  }
  if (s.length === 6) {
    return {
      r: parseInt(s.slice(0, 2), 16) / 255,
      g: parseInt(s.slice(2, 4), 16) / 255,
      b: parseInt(s.slice(4, 6), 16) / 255,
      a: 1
    }
  }
  if (s.length === 8) {
    return {
      a: parseInt(s.slice(0, 2), 16) / 255,
      r: parseInt(s.slice(2, 4), 16) / 255,
      g: parseInt(s.slice(4, 6), 16) / 255,
      b: parseInt(s.slice(6, 8), 16) / 255
    }
  }
  return null
}

function toRgba(c) {
  if (!c) return null
  if (typeof c === "string") return parseHex(c)
  if (typeof c.r === "number" && typeof c.g === "number" && typeof c.b === "number") {
    return { r: c.r, g: c.g, b: c.b, a: typeof c.a === "number" ? c.a : 1 }
  }
  return null
}

function composite(over, under) {
  var fg = toRgba(over)
  var bg = toRgba(under)
  if (!fg || !bg) return fg || bg || { r: 0, g: 0, b: 0, a: 1 }
  var a = Math.max(0, Math.min(1, fg.a))
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1
  }
}

function channel(v) {
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
}

function relativeLuminance(c) {
  var rgb = toRgba(c)
  if (!rgb) return 0
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b)
}

function contrastRatio(a, b) {
  var l1 = relativeLuminance(a)
  var l2 = relativeLuminance(b)
  if (l1 < l2) { var t = l1; l1 = l2; l2 = t }
  return (l1 + 0.05) / (l2 + 0.05)
}

// Whether normal `foreground` keeps WCAG AA (>= 4.5:1) contrast on top of
// `selectedBackground` composited over `background`. Translucent-wash themes
// (like default Omarchy themes) keep neutral foreground for subtitles, labels,
// key hints and calculator input; opaque/inverted selection themes fall back
// to `selectedText`.
function selectedSecondaryUsesForeground(background, foreground, selectedBackground) {
  var fg = toRgba(foreground)
  if (!fg) return false
  var surface = composite(selectedBackground, background)
  return contrastRatio(fg, surface) >= 4.5
}

if (typeof module !== "undefined") {
  module.exports = { composite, relativeLuminance, contrastRatio, selectedSecondaryUsesForeground }
}
