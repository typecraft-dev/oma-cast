const test = require("node:test")
const assert = require("node:assert/strict")
const childProcess = require("child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const host = require("./host")

test("host.power: sleep invokes PowerShell SetSuspendState to force true sleep", async () => {
  const spawned = []
  const orig = childProcess.spawn
  childProcess.spawn = (bin, args, opts) => {
    spawned.push({ bin, args, opts })
    return { unref() {} }
  }
  try {
    host.power("sleep", 0)
    assert.equal(spawned.length, 0, "sleep is delayed past unmap")
    await new Promise(r => setTimeout(r, 450))
    assert.equal(spawned.length, 1)
    assert.equal(spawned[0].bin, "powershell.exe")
    assert.ok(spawned[0].args.includes("-Command"))
    assert.ok(spawned[0].args.some(a => a.includes("[System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)")))
    assert.equal(spawned[0].opts.windowsHide, true)
  } finally {
    childProcess.spawn = orig
  }
})

test("host.focusAppWindow: without a renderer bridge it answers false", async () => {
  // Plain node has no ipcRenderer: the send throws, settle(false) runs
  // once, and the 2.5 s safety timer is cleared — the launch fallback
  // still happens and the process can exit.
  const results = []
  host.focusAppWindow("Notion", taken => results.push(taken))
  await new Promise(r => setTimeout(r, 10))
  assert.deepEqual(results, [false])
})

test("host.power: shutdown and restart invoke shutdown.exe", () => {
  const spawned = []
  const orig = childProcess.spawn
  childProcess.spawn = (bin, args, opts) => {
    spawned.push({ bin, args, opts })
    return { unref() {} }
  }
  try {
    host.power("shutdown", 0)
    assert.equal(spawned.length, 1)
    assert.equal(spawned[0].bin, "shutdown.exe")
    assert.deepEqual(spawned[0].args, ["/s", "/t", "0", "/c", "oma-cast"])

    host.power("restart", 0)
    assert.equal(spawned.length, 2)
    assert.equal(spawned[1].bin, "shutdown.exe")
    assert.deepEqual(spawned[1].args, ["/r", "/t", "0", "/c", "oma-cast"])
  } finally {
    childProcess.spawn = orig
  }
})

test("host.copyFile: spawns Set-Clipboard -LiteralPath with single-quote escaping", () => {
  const spawned = []
  const orig = childProcess.spawn
  childProcess.spawn = (bin, args, opts) => {
    spawned.push({ bin, args, opts })
    return { unref() {} }
  }
  try {
    host.copyFile("C:\\Users\\O'Brien\\notes (1).txt")
    assert.equal(spawned.length, 1)
    assert.equal(spawned[0].bin, "powershell.exe")
    assert.equal(spawned[0].opts.windowsHide, true)
    const cmd = spawned[0].args[spawned[0].args.length - 1]
    assert.equal(cmd, "Set-Clipboard -LiteralPath 'C:\\Users\\O''Brien\\notes (1).txt'")
  } finally {
    childProcess.spawn = orig
  }
})

test("host.openWith: dispatches notepad, photos, vlc, vim and reports missing apps", () => {
  const spawned = []
  const opened = []
  const origSpawn = childProcess.spawn
  const origOpenExternal = host.openExternal
  const origPath = process.env.PATH
  const origPF = process.env.ProgramFiles
  const origPF86 = process.env["ProgramFiles(x86)"]
  const tmpBin = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-bin-"))
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "oma-cast-empty-"))
  childProcess.spawn = (bin, args, opts) => {
    spawned.push({ bin, args, opts })
    return { unref() {} }
  }
  host.openExternal = url => opened.push(url)
  try {
    assert.deepEqual(host.openWith("notepad", "C:\\a\\my file.txt"), { ok: true })
    assert.equal(spawned[0].bin, "notepad.exe")
    assert.deepEqual(spawned[0].args, ["C:\\a\\my file.txt"])

    assert.deepEqual(host.openWith("photos", "C:\\a\\my pic.png"), { ok: true })
    assert.deepEqual(opened, ["ms-photos:viewer?fileName=" + encodeURIComponent("C:\\a\\my pic.png")])

    // Missing binaries report a structured failure instead of throwing or silently succeeding.
    process.env.PATH = emptyDir
    process.env.ProgramFiles = emptyDir
    process.env["ProgramFiles(x86)"] = emptyDir
    assert.deepEqual(host.openWith("vlc", "C:\\a\\v.mp4"), { ok: false, error: "VLC was not found" })
    assert.deepEqual(host.openWith("vim", "C:\\a\\t.txt"), { ok: false, error: "Vim was not found" })
    assert.deepEqual(host.openWith("bogus", "C:\\a\\t.txt"), { ok: false, error: "Unknown app bogus" })
    assert.deepEqual(host.openWith("notepad", ""), { ok: false, error: "No file path" })

    // Present binaries launch with their expected argv / Start-Process command.
    const fakeVlc = path.join(tmpBin, "vlc.exe")
    const fakeVim = path.join(tmpBin, "vim.exe")
    fs.writeFileSync(fakeVlc, "")
    fs.writeFileSync(fakeVim, "")
    process.env.PATH = tmpBin

    assert.deepEqual(host.openWith("vlc", "C:\\a\\my video.mp4"), { ok: true })
    assert.equal(spawned[1].bin, fakeVlc)
    assert.deepEqual(spawned[1].args, ["C:\\a\\my video.mp4"])

    assert.deepEqual(host.openWith("vim", "C:\\a\\O'Brien notes.txt"), { ok: true })
    assert.equal(spawned[2].bin, "powershell.exe")
    assert.equal(spawned[2].opts.windowsHide, true)
    const vimCmd = spawned[2].args[spawned[2].args.length - 1]
    assert.equal(vimCmd, "Start-Process -FilePath '" + fakeVim + "' -ArgumentList '\"C:\\a\\O''Brien notes.txt\"'")
  } finally {
    childProcess.spawn = origSpawn
    host.openExternal = origOpenExternal
    process.env.PATH = origPath
    if (origPF === undefined) delete process.env.ProgramFiles; else process.env.ProgramFiles = origPF
    if (origPF86 === undefined) delete process.env["ProgramFiles(x86)"]; else process.env["ProgramFiles(x86)"] = origPF86
    fs.rmSync(tmpBin, { recursive: true, force: true })
    fs.rmSync(emptyDir, { recursive: true, force: true })
  }
})
