const test = require("node:test")
const assert = require("node:assert")
const Snippets = require("../core/Snippets.js")
const RootSearch = require("../core/RootSearch.js")

test("parses both file shapes and skips bad entries", () => {
  const a = Snippets.parse('{"snippets":[{"name":"Friendly Greeting","text":"Hello there!","keyword":"HI"},{"name":"x"}]}')
  assert.strictEqual(a.error, "")
  assert.deepStrictEqual(a.snippets, [{ id: "friendly-greeting", name: "Friendly Greeting", text: "Hello there!", keyword: "hi" }])
  assert.strictEqual(Snippets.parse('[{"name":"A","text":"b"},{"name":"A","text":"c"}]').snippets[1].id, "a-2")
  assert.ok(Snippets.parse("{").error)
  assert.deepStrictEqual(Snippets.parse("").snippets, [])
})

test("candidate pastes first, copies second, keyword acts as alias", () => {
  const c = Snippets.candidate(Snippets.parse('[{"name":"Friendly Greeting","text":"Hello there!","keyword":"hi"}]').snippets[0])
  const d = RootSearch.decorate(c, { commands: {}, frecency: {}, nowMs: 0 }, { Frecency: { score: () => 1 } })
  assert.strictEqual(d.alias, "hi")
  const actions = RootSearch.actionsFor(d).map((x) => x.id)
  assert.deepStrictEqual(actions.slice(0, 2), ["open", "copy-snippet"])
})

test("root results and parse errors do not expose snippet bodies", () => {
  const body = "Hello there!"
  const s = Snippets.parse(JSON.stringify([{ name: "Greeting", text: body }])).snippets[0]
  assert.ok(!Snippets.candidate(s).subtitle.includes(body))
  assert.equal(Snippets.sections([s], "there")[0].rows[0].candidate.subtitle, body)
  assert.equal(Snippets.parse(body).error, "not valid JSON")
  assert.throws(() => Snippets.withSnippet(body, s), /Invalid snippets.json/)
})

test("expands placeholders", () => {
  const now = new Date(2026, 0, 5, 9, 7)
  assert.strictEqual(Snippets.expand("{date} {time} {nope}", { now }), "2026-01-05 09:07 {nope}")
  assert.match(Snippets.expand("{uuid}", { now }), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test("create replaces by name and rejects duplicate keywords; delete removes", () => {
  let t = Snippets.withSnippet("", { name: "A", text: "1", keyword: "a" })
  t = Snippets.withSnippet(t, { name: "a", text: "2", keyword: "a" })
  assert.deepStrictEqual(JSON.parse(t).snippets, [{ name: "a", text: "2", keyword: "a" }])
  assert.throws(() => Snippets.withSnippet(t, { name: "B", text: "3", keyword: "a" }))
  t = Snippets.withoutSnippet(t, "a")
  assert.deepStrictEqual(JSON.parse(t).snippets, [])
})

test("editing renames in place and keeps the keyword", () => {
  let t = Snippets.withSnippet("", { name: "A", text: "1", keyword: "a" })
  t = Snippets.withSnippet(t, { name: "B", text: "2" })
  assert.throws(() => Snippets.withSnippet(t, { name: "B", text: "1", original: "A" }), /Name already in use/)
  t = Snippets.withSnippet(t, { name: "A2", text: "1!", keyword: "a", original: "A" })
  assert.deepStrictEqual(JSON.parse(t).snippets.map((s) => s.name), ["A2", "B"])
})

test("Search Snippets filters by every word and sorts by name", () => {
  const list = Snippets.parse('[{"name":"Zeta","text":"z"},{"name":"Friendly Greeting","text":"Hello there!","keyword":"hi"},{"name":"Alpha","text":"a hi"}]').snippets
  assert.deepStrictEqual(Snippets.sections(list, "")[0].rows.map((r) => r.candidate.title), ["Alpha", "Friendly Greeting", "Zeta"])
  assert.deepStrictEqual(Snippets.sections(list, "hi there")[0].rows.map((r) => r.candidate.title), ["Friendly Greeting"])
  assert.deepStrictEqual(Snippets.sections(list, "nope"), [])
  assert.strictEqual(Snippets.formView(list[1]).values.keyword, "hi")
})
