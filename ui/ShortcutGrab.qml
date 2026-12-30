import Quickshell.Wayland

// While this exists, Hyprland hands every key to the focused window, the ones
// it has bound included (keyboard-shortcuts-inhibit). Its own file, loaded by
// HotkeyRecorder, so a Quickshell without the type only loses this.
ShortcutInhibitor {
  enabled: window !== null
}
