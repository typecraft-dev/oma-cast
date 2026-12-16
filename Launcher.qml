import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import qs.Commons
import "ui"

Item {
  id: root

  property string omarchyPath: Quickshell.env("OMARCHY_PATH")
  property var shell: null
  property var manifest: null

  readonly property string pluginId: (root.manifest && root.manifest.id) || "typecraft.omacast"

  property bool opened: false
  property double openedAt: 0


  function open(payloadJson) {
    var payload = ({})
    try { payload = JSON.parse(payloadJson || "{}") } catch (e) { payload = ({}) }
    var wasOpen = root.opened
    root.opened = true
    root.openedAt = Date.now()
    launcher.prepare(payload)
    if (!wasOpen) backend.emit("window.visibilityChanged", { visible: true })
  }

  function close() {
    if (!root.opened) return
    root.opened = false
    backend.emit("window.visibilityChanged", { visible: false })
  }


  function show() {
    if (root.opened) return
    if (root.shell && root.shell.summon(root.pluginId, "{}")) return
    root.open("{}")
  }

  function hide() {
    if (!root.opened) return
    if (root.shell && root.shell.hide(root.pluginId)) {
      root.close()
      return
    }
    root.close()
  }

  function toggle() {
    if (root.opened) root.hide()
    else root.show()
  }

  // A command's own hotkey toggles it: a second press while its view is on
  // screen closes the launcher, as the launcher hotkey does.
  function toggleView(commandId, kind) {
    if (root.opened && launcher.view.kind === kind) root.hide()
    else root.run(commandId)
  }

  function run(commandId) {
    // `omacast run` is explicit, so it skips the confirmation alert.
    var r = backend.callSync("rootSearch.performAction", { id: commandId, action: "open", query: "", confirmed: true })
    if (!r.ok) return r
    var outcome = r.data || {}
    if (outcome.push) {
      root.show()
      launcher.popToRoot()
      // sourceId lets the command's hotkey close the view it opened.
      launcher.push(Object.assign({}, outcome.push, { sourceId: commandId }))
    } else if (outcome.close) {
      root.hide()
      if (outcome.hud) launcher.hud(outcome.hud)
    }
    return r
  }

  Backend {
    id: backend
    appLibrary: root.shell ? root.shell.appLibrary : null
    summon: function(id, payload) { return root.shell ? root.shell.summon(id, payload) : false }
    launcherHasKeyboard: launcher.hasKeyboard
  }

  // A script command's last line of output: a toast if the launcher is still
  // open, else a HUD (SPEC §10.2 Toast → HUD).
  Connections {
    target: backend
    function onNotification(method, data) {
      if (method !== "scriptCommands.finished") return
      if (root.opened && data.mode !== "silent") launcher.showToast(data.style, data.title)
      else launcher.hud(data.title)
    }
  }

  LauncherWindow {
    id: launcher
    shown: root.opened
    backend: backend
    appLibrary: backend.appLibrary
    onDismissRequested: root.hide()
  }

  GlobalShortcut {
    appid: "omacast"
    name: "toggle"
    description: "Toggle omacast"
    onPressed: root.toggle()
  }

  // Toggles Switch Theme directly: hl.dsp.global("omacast:theme").
  GlobalShortcut {
    appid: "omacast"
    name: "theme"
    description: "Toggle omacast Switch Theme"
    onPressed: root.toggleView("builtin:switch-theme", "theme")
  }

  // Toggles Clipboard History directly: hl.dsp.global("omacast:clipboard").
  GlobalShortcut {
    appid: "omacast"
    name: "clipboard"
    description: "Toggle omacast Clipboard History"
    onPressed: root.toggleView("builtin:clipboard-history", "clipboard")
  }

  // Toggles Search Snippets directly: hl.dsp.global("omacast:snippets").
  GlobalShortcut {
    appid: "omacast"
    name: "snippets"
    description: "Toggle omacast Search Snippets"
    onPressed: root.toggleView("builtin:search-snippets", "snippets")
  }

  // Opens Emoji & Symbols directly: hl.dsp.global("omacast:emoji").
  GlobalShortcut {
    appid: "omacast"
    name: "emoji"
    description: "Open omacast Emoji & Symbols"
    onPressed: root.run("builtin:emoji-picker")
  }

  // One global shortcut per command hotkey; HotkeyBinder binds its keys in
  // Hyprland to hl.dsp.global("omacast:hk-…").
  Variants {
    model: backend.hotkeyPlan.binds
    delegate: Component {
      GlobalShortcut {
        required property var modelData
        appid: "omacast"
        name: modelData.name
        description: "omacast hotkey for " + modelData.commandId
        onPressed: root.runHotkey(modelData.commandId)
      }
    }
  }

  // A command's hotkey runs it; pressed again while the view it opened is on
  // screen, it closes the launcher, like the launcher hotkey. [D]
  function runHotkey(commandId) {
    if (root.opened && launcher.view.sourceId === commandId) { root.hide(); return }
    var r = root.run(commandId)
    if (r && r.ok === false) launcher.hud(r.error || "Hotkey failed")
  }

  IpcHandler {
    target: "omacast"

    function toggle(): string {
      root.toggle()
      return root.opened ? "shown" : "hidden"
    }

    function show(): string {
      root.show()
      return "shown"
    }

    function hide(): string {
      root.hide()
      return "hidden"
    }

    function isOpen(): string {
      return root.opened ? "true" : "false"
    }

    function ping(): string {
      return "ok"
    }

    function run(commandId: string): string {
      return JSON.stringify(root.run(commandId))
    }

    function call(method: string, dataJson: string): string {
      var data = null
      if (dataJson && dataJson.length > 0) {
        try { data = JSON.parse(dataJson) } catch (e) {
          return JSON.stringify({ ok: false, error: "data is not JSON: " + e })
        }
      }
      return JSON.stringify(backend.callSync(method, data))
    }
  }
}
