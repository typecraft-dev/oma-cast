const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function method(file, signature, context) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
  const start = source.indexOf('function ' + signature)
  assert.ok(start >= 0)
  return vm.runInNewContext('(' + source.slice(start, source.indexOf('\n  }', start) + 4) + ')', context)
}

function harness(opened) {
  const root = { opened, show() { this.opened = true } }
  const window = {
    stack: [], general: {}, argFocus: -1, query: '',
    get view() { return this.stack.at(-1) },
    get atRoot() { return this.stack.length === 1 },
    popToRoot() { this.stack = [{ kind: 'root' }]; this.query = '' },
    push(view) { this.stack.push(view) }, pop() { this.stack.pop() },
    dismissRequested() { root.opened = false }, setQuery(text) { this.query = text }
  }
  const backend = { callSync: () => ({ ok: true, data: { push: { kind: 'clipboard' } } }) }
  method('Launcher.qml', 'run(commandId)', { root, backend, launcher: window })('builtin:clipboard-history')
  return { root, window, esc: method('ui/LauncherWindow.qml', 'handleEscape(shift)', { window }) }
}

test('Escape closes a direct entry even with a search, resetting the next open', () => {
  const { root, window, esc } = harness(false)
  window.query = 'test'
  esc(false)
  assert.equal(root.opened, false)
  assert.equal(window.view.kind, 'root')
  assert.equal(window.query, '')
})

test('Escape backs out of popups and nested views before closing a direct entry', () => {
  const { root, window, esc } = harness(false)
  window.push({ kind: 'detail' })
  window.actionPanelOpen = true
  esc(false)
  assert.equal(window.actionPanelOpen, false)
  assert.equal(window.view.kind, 'detail')
  esc(false)
  assert.equal(window.view.kind, 'clipboard')
  assert.equal(root.opened, true)
  esc(false)
  assert.equal(root.opened, false)
})

test('Escape returns to root when already open, and Shift+Escape always goes to root', () => {
  for (const opened of [true, false]) {
    const { root, window, esc } = harness(opened)
    esc(!opened)
    assert.equal(root.opened, true)
    assert.equal(window.view.kind, 'root')
  }
})
