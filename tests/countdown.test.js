// Countdown parser (core/Countdown.js): "timer 5" and friends.
const test = require("node:test")
const assert = require("node:assert")
const Countdown = require("../core/Countdown.js")

test("a bare number is minutes", () => {
  assert.deepStrictEqual(Countdown.parse("timer 5"), { seconds: 300 })
  assert.deepStrictEqual(Countdown.parse("Timer 5"), { seconds: 300 })
  assert.deepStrictEqual(Countdown.parse("timer 1.5"), { seconds: 90 })
})

test("units and combos", () => {
  assert.deepStrictEqual(Countdown.parse("timer 5m"), { seconds: 300 })
  assert.deepStrictEqual(Countdown.parse("timer 5 min"), { seconds: 300 })
  assert.deepStrictEqual(Countdown.parse("timer 90s"), { seconds: 90 })
  assert.deepStrictEqual(Countdown.parse("timer 2 hours"), { seconds: 7200 })
  assert.deepStrictEqual(Countdown.parse("timer 1h30m"), { seconds: 5400 })
  assert.deepStrictEqual(Countdown.parse("timer 1h 30"), { seconds: 5400 })
})

test("clock form", () => {
  assert.deepStrictEqual(Countdown.parse("timer 1:30"), { seconds: 90 })
  assert.deepStrictEqual(Countdown.parse("timer 5:00"), { seconds: 300 })
  assert.deepStrictEqual(Countdown.parse("timer 1:00:00"), { seconds: 3600 })
})

test("a name after the duration", () => {
  assert.deepStrictEqual(Countdown.parse("timer 5 pasta"), { seconds: 300, name: "pasta" })
  assert.deepStrictEqual(Countdown.parse("timer 1h30m foco"), { seconds: 5400, name: "foco" })
  assert.deepStrictEqual(Countdown.parse("timer 5 min com molho"), { seconds: 300, name: "com molho" })
  assert.deepStrictEqual(Countdown.parse("timer 1:30 alongamento"), { seconds: 90, name: "alongamento" })
  assert.deepStrictEqual(Countdown.parse("timer 5 Pasta  Com   Molho"), { seconds: 300, name: "Pasta Com Molho" })
})

test("cancel", () => {
  assert.deepStrictEqual(Countdown.parse("timer cancel"), { cancel: true })
  assert.deepStrictEqual(Countdown.parse("timer stop"), { cancel: true })
})

test("not a timer", () => {
  assert.strictEqual(Countdown.parse("timer"), null)
  assert.strictEqual(Countdown.parse("timers"), null)
  assert.strictEqual(Countdown.parse("timer 0"), null)
  assert.strictEqual(Countdown.parse("timer 5x"), null)
  assert.strictEqual(Countdown.parse("timer pasta 5"), null)
  assert.strictEqual(Countdown.parse("timer 25 hours"), null)
  assert.strictEqual(Countdown.parse("time 5"), null)
  assert.strictEqual(Countdown.parse(""), null)
})

test("labels and clocks", () => {
  assert.strictEqual(Countdown.label(300), "5 min")
  assert.strictEqual(Countdown.label(5400), "1 h 30 min")
  assert.strictEqual(Countdown.label(45), "45 s")
  assert.strictEqual(Countdown.label(3600), "1 h")
  assert.strictEqual(Countdown.label(0), "0 s")
  assert.strictEqual(Countdown.clock(252), "4:12")
  assert.strictEqual(Countdown.clock(5), "0:05")
  assert.strictEqual(Countdown.clock(3725), "1:02:05")
})

test("presets", () => {
  assert.deepStrictEqual(Countdown.presets().map((p) => p.seconds), [60, 180, 300, 600, 1500])
})

test("row ids", () => {
  assert.deepStrictEqual(Countdown.fromId("timer:300"), { seconds: 300 })
  assert.deepStrictEqual(Countdown.fromId("timer:cancel"), { cancel: true })
  assert.deepStrictEqual(Countdown.fromId("timer:running"), { running: true })
  assert.deepStrictEqual(Countdown.fromId("timer:300:pasta%20com%20molho"), { seconds: 300, name: "pasta com molho" })
  assert.strictEqual(Countdown.fromId("volume-set:40"), null)
  assert.strictEqual(Countdown.fromId("timer:0"), null)
})

test("candidate", () => {
  const start = Countdown.candidate({ seconds: 300 })
  assert.strictEqual(start.id, "timer:300")
  assert.strictEqual(start.kind, "timer")
  assert.strictEqual(start.timerAction, "start")
  assert.match(start.title, /5 min/)

  const named = Countdown.candidate({ seconds: 300, name: "pasta" })
  assert.strictEqual(named.id, "timer:300:pasta")
  assert.match(named.title, /pasta/)
  assert.deepStrictEqual(Countdown.fromId(named.id), { seconds: 300, name: "pasta" })

  const cancel = Countdown.candidate({ cancel: true })
  assert.strictEqual(cancel.id, "timer:cancel")
  assert.strictEqual(cancel.timerAction, "cancel")

  const running = Countdown.candidate({ running: true }, { remaining: 252, name: "pasta" })
  assert.strictEqual(running.id, "timer:running")
  assert.strictEqual(running.timerAction, "running")
  assert.match(running.title, /pasta · 4:12 left/)
})

test("timer names keep their case and clock fields must be in range", () => {
  assert.deepStrictEqual(Countdown.parse("TIMER 1H30M Earl Grey"), { seconds: 5400, name: "Earl Grey" })
  assert.strictEqual(Countdown.parse("timer 1:60"), null)
  assert.strictEqual(Countdown.parse("timer 1:60:00"), null)
  assert.strictEqual(Countdown.fromId("timer:86401"), null)
})

test("a timer action can start, extend and cancel one countdown", () => {
  const now = 1000
  const result = Countdown.perform(null, "timer:90:Earl%20Grey", "open", now)
  assert.deepStrictEqual(Countdown.status(result.timer, now + 3000), { running: true, seconds: 90, name: "Earl Grey", remaining: 87 })
  const extended = Countdown.perform(result.timer, "timer:running", "add-minute", now + 3000)
  assert.strictEqual(Countdown.status(extended.timer, now + 3000).remaining, 147)
  assert.strictEqual(Countdown.status(extended.timer, extended.timer.endsAt).running, false)
  const canceled = Countdown.perform(extended.timer, "timer:cancel", "open", now + 4000)
  assert.deepStrictEqual(Countdown.status(canceled.timer, now + 4000), { running: false, seconds: 0, name: "", remaining: 0 })
  assert.throws(() => Countdown.perform(null, "timer:running", "add-minute", now), /No timer is running/)
})
