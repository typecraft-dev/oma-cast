import QtQuick
import "../core/Countdown.js" as Countdown

Item {
  id: root

  property var state: null
  signal finished(int seconds, string name)

  function status() { return Countdown.status(root.state, Date.now()) }

  function arm(timer) {
    wakeUp.stop()
    root.state = timer
    if (timer) {
      wakeUp.interval = Math.max(1, timer.endsAt - Date.now())
      wakeUp.start()
    }
  }

  function start(seconds, name) {
    root.arm(Countdown.start(seconds, name, Date.now()))
    return root.status()
  }

  function cancel() {
    var previous = root.status()
    root.arm(null)
    return previous.running
  }

  function perform(id, action) {
    var result = Countdown.perform(root.state, id, action, Date.now())
    root.arm(result.timer)
    return result
  }

  Timer {
    id: wakeUp
    repeat: false
    onTriggered: {
      var timer = root.state
      if (!timer) return
      if (Date.now() < timer.endsAt) {
        root.arm(timer)
        return
      }
      root.state = null
      root.finished(timer.seconds, timer.name)
    }
  }
}
