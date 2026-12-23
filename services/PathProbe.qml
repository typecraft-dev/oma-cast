import QtQuick
import Quickshell.Io

// Says which of a query's readings as a path (RootSearch.pathReadings) exists
// on disk. The paths go to a constant script on stdin, never its argv: the
// query may be a half-typed line that isn't a path at all.
Item {
  id: probe

  property var pending: null
  property var running: null

  function cancel() {
    probe.pending = null
    timeout.stop()
  }

  // callback({ path, directory }), or callback(null) when none exists.
  function check(paths, callback) {
    probe.pending = { paths: paths, callback: callback }
    timeout.restart()
    if (!proc.running) probe.start()
  }

  function start() {
    probe.running = probe.pending
    proc.reply = ""
    proc.stdinEnabled = true
    proc.running = true
  }

  function finish(request, hit) {
    if (probe.pending !== request) return
    probe.cancel()
    request.callback(hit)
  }

  // Prints "<line number> file|directory" for the first path that exists.
  // Devices, sockets and pipes don't count: there is nothing to open.
  readonly property string script: 'n=0; hit=
while IFS= read -r path; do
  if [[ ! $hit ]]; then
    if [[ -d $path ]]; then hit="$n directory"; elif [[ -f $path ]]; then hit="$n file"; fi
  fi
  n=$((n + 1))
done
printf %s "$hit"'

  // A path on a dead network mount can block; search goes on without it.
  Timer {
    id: timeout
    interval: 500
    onTriggered: {
      proc.running = false
      if (probe.pending) probe.finish(probe.pending, null)
    }
  }

  Process {
    id: proc
    property string reply: ""
    command: ["bash", "-c", probe.script]
    stdout: StdioCollector { id: output; onStreamFinished: proc.reply = output.text }
    onStarted: {
      write(probe.running.paths.join("\n") + "\n")
      proc.stdinEnabled = false
    }
    onExited: function(exitCode) {
      var request = probe.running
      probe.running = null
      var m = exitCode === 0 ? /^(\d+) (file|directory)$/.exec(proc.reply) : null
      if (probe.pending === request) probe.finish(request, m ? { path: request.paths[Number(m[1])], directory: m[2] === "directory" } : null)
      // A newer query arrived while this one was being checked.
      else if (probe.pending) Qt.callLater(function() { if (probe.pending && !proc.running) probe.start() })
    }
  }
}
