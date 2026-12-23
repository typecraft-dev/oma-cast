const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const Calculator = require("../core/Calculator.js")
const Schema = require("../core/Schema.js")

// Backend.qml's own functions, run against plain-object stores.
const source = fs.readFileSync(path.join(__dirname, "../Backend.qml"), "utf8")
function extract(name) {
  const match = source.match(new RegExp(`^  function ${name}\\([\\s\\S]*?^  }$`, "m"))
  assert.ok(match, name + " not found in Backend.qml")
  return match[0]
}

function harness(searchHistory) {
  const store = (doc) => ({ loaded: true, doc, update(fn) { fn(this.doc) } })
  const context = {
    Calculator, Schema, Date, String, Error,
    calculatorStore: store({ history: [] }),
    frecencyStore: store({ items: {}, searchHistory }),
    clipboard: { copy() {}, paste() {} }
  }
  vm.createContext(context)
  vm.runInContext(["saveCalculation", "deleteCalculations", "calculatorAction"].map(extract).join("\n"), context)
  context.backend = { emit() {}, saveCalculation: context.saveCalculation, deleteCalculations: context.deleteCalculations }
  return {
    act: context.calculatorAction,
    recall: () => Array.from(context.frecencyStore.doc.searchHistory),
    saved: () => Array.from(context.calculatorStore.doc.history)
  }
}
const entry = (query, result) => ({ query, result, copy: result, kind: "number" })

test("using an answer puts its formula in the search history", () => {
  for (const action of ["open", "paste-answer", "copy-question-answer"]) {
    const h = harness(["firefox"])
    h.act(action, entry("12 * 7", "84"), "")
    assert.deepEqual(h.recall(), ["12 * 7", "firefox"], action)
    assert.equal(h.saved()[0].result, "84")
  }
})

test("deleting a calculation removes its formula from the search history", () => {
  const h = harness(["firefox"])
  h.act("open", entry("12 * 7", "84"), "")
  h.act("open", entry("1 + 1", "2"), "")
  const saved = h.saved()
  saved[0].id = "a"
  saved[1].id = "b"
  h.act("delete-entry", null, "b")
  assert.deepEqual(h.recall(), ["1 + 1", "firefox"])
  h.act("delete-all-entries", null, "")
  assert.deepEqual(h.recall(), ["firefox"])
  assert.equal(h.saved().length, 0)
})
