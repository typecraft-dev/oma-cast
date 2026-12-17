import QtQuick
import Quickshell.Io
import Quickshell.Wayland

// Copies (and optionally pastes) text without putting it in any process's
// argv, where other local users could read it from /proc. The text goes to
// wl-copy on stdin; the paste is Ctrl+Shift+V in terminals and otherwise
// Shift+Insert, the keystroke omarchy-clipboard-paste-text sends.
Item {
  id: writer

  property bool launcherHasKeyboard: false
  property var queued: null
  signal failed(string message)

  // Chromium editors can ignore Unicode keysyms even when wtype succeeds.
  // Ask Hyprland only if the active toplevel hasn't caught up yet.
  function emojiCommand(appId) {
    if (!appId) return ["bash", "-c", writer.detectEmojiScript]
    if (/^(google-chrome|chrome|chromium)([-.]|$)/i.test(appId))
      return ["bash", "-c", writer.chromeEmojiScript]
    return ["wtype", "-"]
  }

  readonly property string chromeEmojiScript: 'wl-copy --type "text/plain;charset=utf-8" && exec wtype -M ctrl -k v -m ctrl'
  readonly property string detectEmojiScript: 'class=$(hyprctl activewindow -j 2>/dev/null | jq -r ".class // empty" 2>/dev/null)
if [[ ${class,,} =~ ^(google-chrome|chrome|chromium)([-.]|$) ]]; then
  ' + writer.chromeEmojiScript + '
else
  exec wtype -
fi'

  // Only picker symbols take this path, never arbitrary clipboard contents.
  function insertEmoji(symbol) { writer.send({ emoji: true, text: String(symbol) }) }

  // Like AppFocuser, wait for keyboard release, not an unmap: the launcher
  // stays mapped while hidden. If the handoff stalls, copy without typing.
  onLauncherHasKeyboardChanged: if (!writer.launcherHasKeyboard) writer.flush()
  Timer {
    id: handoffTimeout
    interval: 500
    onTriggered: {
      if (writer.queued && writer.queued.emoji) writer.copy(writer.queued.text)
    }
  }

  function copy(text, mime) { writer.send({ text: String(text), mime: mime || "", paste: false }) }
  function paste(text, mime) { writer.send({ text: String(text), mime: mime || "", paste: true }) }
  // A file of ours (a Clipboard History image or long text): its path and
  // MIME type are on the command line, never its contents.
  function copyFile(path, mime, paste) { writer.send({ file: String(path), mime: String(mime), paste: !!paste }) }

  function send(item) {
    writer.queued = item
    handoffTimeout.stop()
    writer.flush()
  }

  function flush() {
    var item = writer.queued
    if (!item) return
    if (item.emoji && writer.launcherHasKeyboard) {
      if (!handoffTimeout.running) handoffTimeout.start()
      return
    }
    handoffTimeout.stop()
    if (proc.running) return
    writer.queued = null
    proc.text = item.file ? "" : item.text
    proc.emoji = !!item.emoji
    proc.command = item.emoji ? writer.emojiCommand(ToplevelManager.activeToplevel?.appId)
      : ["bash", "-lc", item.paste ? writer.pasteScript : writer.copyScript, "omacast-copy", item.mime || "", item.file || ""]
    proc.stdinEnabled = !item.file
    proc.running = true
  }

  // Constant scripts: no caller text ever reaches the command line. $1 is a
  // MIME type, $2 a file to copy instead of stdin.
  readonly property string copyScript: 'if [[ $2 ]]; then exec wl-copy ${1:+--type "$1"} <"$2"; else exec wl-copy ${1:+--type "$1"}; fi'
  // Wait for the launcher to unmap, as omarchy-clipboard-paste-text does.
  // Terminals take Ctrl+Shift+V (SPEC §5.3): most map Shift+Insert to the
  // primary selection, and Herdr passes it to the pane's program.
  readonly property string pasteScript: 'if [[ $2 ]]; then wl-copy ${1:+--type "$1"} <"$2"; else wl-copy ${1:+--type "$1"}; fi || exit; sleep 0.15
class=$(hyprctl activewindow -j 2>/dev/null | jq -r ".class // empty" 2>/dev/null)
case ${class,,} in
  *alacritty*|*kitty*|foot|footclient|*wezterm*|*ghostty*|*konsole*|*gnome-terminal*|*gnome.terminal*|*ptyxis*|*herdr*)
    wtype -M ctrl -M shift -k v -m shift -m ctrl 2>/dev/null || true ;;
  *) wtype -M shift -k Insert -m shift 2>/dev/null || true ;;
esac'

  Process {
    id: proc
    property string text: ""
    property bool emoji: false
    onStarted: {
      if (!proc.stdinEnabled) return
      write(proc.text)
      proc.text = ""
      proc.stdinEnabled = false
    }
    onExited: function(exitCode) {
      if (exitCode !== 0) writer.failed(proc.emoji ? "Could not insert emoji" : "Could not copy to the clipboard")
      writer.flush()
    }
  }
}
