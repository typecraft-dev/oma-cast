import QtQuick
import Quickshell
import Quickshell.Io
import "../core/Hotkeys.js" as Hotkeys

// I/O for Record Hotkey: what Hyprland has bound right now, and the generated
// Lua file that holds omacast's hotkeys. It lives in Omarchy's toggles folder,
// which Hyprland loads on every config load, so hotkeys survive a reboot and
// no file of the user's is touched. [D]
Item {
  id: service

  readonly property bool hyprland: !!Quickshell.env("HYPRLAND_INSTANCE_SIGNATURE")
  readonly property string stateHome: Quickshell.env("XDG_STATE_HOME") || (Quickshell.env("HOME") + "/.local/state")
  readonly property string file: service.stateHome + "/omarchy/toggles/hypr/omacast-hotkeys.lua"
  readonly property string manifest: decodeURIComponent(Qt.resolvedUrl("../manifest.json").toString().replace(/^file:\/\//, ""))
  // True once Omarchy's loader for that folder is found.
  property bool available: false

  // The snapshot the recorder reads, fetched each time it opens.
  property var binds: []
  property var keymap: ({})
  property bool ready: false

  signal failed(string message)

  function refresh() {
    service.ready = false
    snapshot.running = false
    snapshot.running = true
  }

  // Makes the file say `content` ("" removes it) and reloads Hyprland if that
  // changed anything.
  property var next: null
  property var applied: null
  function apply(content) {
    if (content === service.applied && !writer.running) return
    service.next = content
    service.write()
  }
  function write() {
    if (writer.running || service.next === null) return
    writer.content = service.next
    service.next = null
    writer.stdinEnabled = true
    writer.running = true
  }

  FileView {
    path: service.hyprland ? (Quickshell.env("OMARCHY_PATH") || "/usr/share/omarchy") + "/default/hypr/toggles.lua" : ""
    printErrors: false
    onLoaded: service.available = true
  }

  // binds as JSON, \x1e, then the keymap of the first layout, which Hyprland
  // resolves bindings against.
  Process {
    id: snapshot
    command: ["bash", "-c",
      'set -o pipefail; hyprctl binds -j || exit; printf "\\036"\n'
      + 'l=$(hyprctl -j getoption input:kb_layout | jq -r \'.str | split(",")[0] // ""\')\n'
      + 'v=$(hyprctl -j getoption input:kb_variant | jq -r \'.str | split(",")[0] // ""\')\n'
      + '[[ $l =~ ^[A-Za-z0-9_-]+$ ]] || l=us\n'
      + '[[ $v =~ ^[A-Za-z0-9_-]*$ ]] || v=\n'
      + 'exec xkbcli compile-keymap --layout "$l" ${v:+--variant "$v"}']
    stdout: StdioCollector {
      onStreamFinished: {
        var parts = text.split("\x1e")
        var binds = null
        try { binds = JSON.parse(parts[0]) } catch (e) {}
        var keymap = Hotkeys.parseKeymap(parts[1] || "")
        if (!binds || !Object.keys(keymap).length) {
          service.failed("Could not read Hyprland's bindings")
          return
        }
        service.binds = binds
        service.keymap = keymap
        service.ready = true
      }
    }
  }

  // The content goes over stdin: it names the user's applications.
  Process {
    id: writer
    property string content: ""
    command: ["bash", "-c",
      'mkdir -p -- "${1%/*}" && cat >"$1.tmp" || exit 1\n'
      + 'if [[ -s $1.tmp ]]; then\n'
      + '  cmp -s -- "$1.tmp" "$1" && exec rm -f -- "$1.tmp"\n'
      + '  mv -f -- "$1.tmp" "$1" || exit 1\n'
      + 'else\n'
      + '  rm -f -- "$1.tmp"; [[ -e $1 ]] || exit 0; rm -f -- "$1" || exit 1\n'
      + 'fi\n'
      + 'omarchy-restart-hyprctl\n'
      + '! hyprctl configerrors | grep -qF omacast-hotkeys',
      "omacast-hotkeys", service.file]
    onStarted: {
      write(writer.content)
      writer.stdinEnabled = false
    }
    onExited: function(exitCode) {
      if (exitCode === 0) service.applied = writer.content
      else service.failed("Could not apply the hotkeys to Hyprland")
      service.write()
    }
  }
}
