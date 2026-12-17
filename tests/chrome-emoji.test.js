const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const vm = require('node:vm')
const { spawnSync } = require('node:child_process')

const source = fs.readFileSync(path.join(__dirname, '../services/ClipboardWriter.qml'), 'utf8')
const writer = { chromeEmojiScript: source.match(/chromeEmojiScript: '([^']+)'/)[1] }
const detect = source.match(/detectEmojiScript: '([\s\S]*?)' \+ writer.chromeEmojiScript \+ '([\s\S]*?)'/)
writer.detectEmojiScript = detect[1] + writer.chromeEmojiScript + detect[2]
const command = vm.runInNewContext('(' + source.match(/function emojiCommand[\s\S]*?\n  }/)[0] + ')', {writer})

test('Chrome and web apps paste UTF-8 once; other apps keep direct typing', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'emoji-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  function fake(name, script) { fs.writeFileSync(path.join(dir, name), '#!/bin/bash\n' + script, {mode: 0o755}) }
  fake('wl-copy', 'echo "copy $* $(/usr/bin/cat)"')
  fake('wtype', 'echo "keys $*"')
  fake('hyprctl', 'echo \'{"class":"chrome-x.com__-Default"}\'')
  fake('jq', 'echo chrome-x.com__-Default')
  for (const app of ['google-chrome', 'chrome-x.com__-Default', 'chromium', '']) {
    const args = [...command(app)]
    assert.equal(args.shift(), 'bash')
    const r = spawnSync('/bin/bash', args, {input: '😂', encoding: 'utf8', env: {PATH: dir}})
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout, 'copy --type text/plain;charset=utf-8 😂\nkeys -M ctrl -k v -m ctrl\n')
  }
  assert.deepEqual([...command('foot')], ['wtype', '-'])
})
