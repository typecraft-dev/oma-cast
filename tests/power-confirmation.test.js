const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const RootSearch = require('../core/RootSearch.js')

// Exercise the launcher handlers without loading Qt or exposing a real backend.
function method(file, signature, context) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8')
  const start = source.indexOf('function ' + signature)
  assert.ok(start >= 0)
  return vm.runInNewContext('(' + source.slice(start, source.indexOf('\n  }', start) + 4) + ')', context)
}

test('Tiny shortcut prompts and ignores plain Enter and key repeat', () => {
  let count = 0
  const window = { confirmAlert() { count++ } }
  const root = { show() {} }
  method('Launcher.qml', 'run(commandId)', { root, launcher: window, RootSearch })('omarchy:system.tiny')
  assert.equal(window.alert.spec.title, 'Reboot into Tiny')
  const Qt = { Key_Return: 1, Key_Escape: 2, ControlModifier: 4 }
  const key = method('ui/LauncherWindow.qml', 'handleKey(event)', { window, Qt })
  key({ key: 1 })
  key({ key: 1, modifiers: 4, isAutoRepeat: true })
  assert.equal(count, 0)
  key({ key: 1, modifiers: 4 })
  assert.equal(count, 1)
  key({ key: 2 })
  assert.equal(window.alert, null)
})
