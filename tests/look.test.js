const test = require("node:test")
const assert = require("node:assert/strict")
const Look = require("../core/Look.js")

function rgba(hex, a = 1) {
  const s = hex.replace(/^#/, "")
  return {
    r: parseInt(s.slice(0, 2), 16) / 255,
    g: parseInt(s.slice(2, 4), 16) / 255,
    b: parseInt(s.slice(4, 6), 16) / 255,
    a
  }
}

test("default translucent-wash themes keep foreground for selected secondary text", () => {
  // Tokyo Night: #a9b1d6 at 0.08 alpha over #1a1b26 -> ~7.0:1 with foreground
  assert.equal(
    Look.selectedSecondaryUsesForeground(rgba("#1a1b26"), rgba("#a9b1d6"), rgba("#a9b1d6", 0.08)),
    true
  )
  // Catppuccin Latte (light theme): #4c4f69 at 0.08 alpha over #eff1f5 -> ~6.3:1
  assert.equal(
    Look.selectedSecondaryUsesForeground(rgba("#eff1f5"), rgba("#4c4f69"), rgba("#4c4f69", 0.08)),
    true
  )
})

test("opaque inverted selection themes switch selected secondary text to selectedText", () => {
  // Aqua Daydream: #d9e8df at 0.94 alpha over #0b2529 -> ~1.22:1 with #e2f2ea
  assert.equal(
    Look.selectedSecondaryUsesForeground(rgba("#0b2529", 0.92), rgba("#e2f2ea"), rgba("#d9e8df", 0.94)),
    false
  )
  // Saga: solid #ffe1e1 over #05080a -> ~1.16:1 with light foreground
  assert.equal(
    Look.selectedSecondaryUsesForeground(rgba("#05080a"), rgba("#ffe1e1"), rgba("#ffe1e1", 1.0)),
    false
  )
  // Moodpeak: solid #4ecdc4 over #181c22 -> ~1.54:1 with light foreground
  assert.equal(
    Look.selectedSecondaryUsesForeground(rgba("#181c22"), rgba("#e6edf3"), rgba("#4ecdc4", 1.0)),
    false
  )
})

test("contrastRatio matches WCAG bounds for black and white", () => {
  assert.ok(Math.abs(Look.contrastRatio("#ffffff", "#000000") - 21) < 0.01)
  assert.ok(Math.abs(Look.contrastRatio("#123456", "#123456") - 1) < 0.001)
})
