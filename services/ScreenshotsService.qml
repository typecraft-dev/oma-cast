import QtQuick
import Quickshell.Io
import "../core/Screenshots.js" as Screenshots

// Lists recent screenshot files for the Search Screenshots grid. One find
// process runs on open and while the view is visible, so new captures appear
// without a daemon. Directory rules and parsing live in core/Screenshots.js.
Item {
  id: service

  property string home: ""
  property var configuredDirs: []
  property string omasnapDir: ""
  property string omarchyDir: ""
  property bool active: false
  property bool loaded: false
  property var items: []
  property int revision: 0
  property bool pending: false

  readonly property var dirs: Screenshots.resolveDirs(service.home, service.configuredDirs, {
    OMASNAP_SCREENSHOT_DIR: service.omasnapDir,
    OMARCHY_SCREENSHOT_DIR: service.omarchyDir
  })

  signal message(string level, string text, var metadata)

  onDirsChanged: if (service.loaded || service.active) service.refresh()
  onActiveChanged: if (service.active) service.refresh()

  function activate() { service.active = true }
  function deactivate() { service.active = false }

  function refresh() {
    if (service.dirs.length === 0) {
      service.finish([])
      return
    }
    if (scanProc.running) {
      service.pending = true
      return
    }
    scanProc.requestDirs = service.dirs
    scanProc.collected = ""
    var paths = service.dirs.map(function(spec) { return spec.path })
    var script = "for d in \"$@\"; do if [ -d \"$d\" ]; then find -H \"$d\" -maxdepth 1 -type f -printf '%T@\\t%p\\n' 2>/dev/null; fi; done; exit 0"
    scanProc.command = ["bash", "-c", script, "omacast-screenshots"].concat(paths)
    scanProc.running = true
  }

  function finish(next) {
    if (JSON.stringify(next) !== JSON.stringify(service.items)) {
      service.items = next
      service.revision++
    }
    service.loaded = true
    if (service.pending) {
      service.pending = false
      service.refresh()
    }
  }

  function remove(path) {
    var next = service.items.filter(function(entry) { return entry.path !== path })
    if (next.length === service.items.length) return
    service.items = next
    service.revision++
  }

  Process {
    id: scanProc
    property var requestDirs: []
    property string collected: ""
    stdout: SplitParser {
      onRead: function(line) { scanProc.collected += line + "\n" }
    }
    onExited: function(exitCode, exitStatus) {
      try {
        service.finish(Screenshots.parseListing(scanProc.collected, scanProc.requestDirs))
      } catch (error) {
        service.message("error", "screenshots", "could not parse screenshot list: " + error, null)
        service.finish([])
      }
    }
  }

  Timer {
    id: poll
    interval: 1500
    repeat: true
    running: service.active
    onTriggered: service.refresh()
  }
}
