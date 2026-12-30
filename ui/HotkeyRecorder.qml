import QtQuick
import Quickshell
import qs.Commons
import "../core/Hotkeys.js" as Hotkeys

// Record Hotkey, after Raycast's recorder popover (ref 04 §3
// command-hotkey-input): the keys show as they are held, a free combination
// saves at once, and a taken one names what has it; ↵ takes it anyway, ⌫
// removes the current hotkey and Esc cancels.
Rectangle {
  id: recorder

  property var spec: null          // {commandId, title, iconName, current}
  property var backend: null
  property var launcher: null      // the window that takes Hyprland's binds
  property var appLibrary: null
  property var look: null
  property real zoom: 1

  signal finished(string message)  // "" when nothing changed

  property var held: []            // modifiers down before the key
  property var pending: null       // {hotkey, conflict}: taken, waiting for ↵
  property string problem: ""
  readonly property var service: recorder.backend.hotkeys
  readonly property bool grabbed: !!grab.item && grab.item.active
  readonly property bool replaceable: !!recorder.pending && recorder.pending.conflict.kind !== "reserved"

  readonly property color danger: "#e06c75"
  readonly property string shownKeys: recorder.held.length ? Hotkeys.label(recorder.held, "")
    : recorder.pending ? Hotkeys.chordLabel(recorder.pending.hotkey)
    : recorder.spec ? recorder.spec.current : ""
  readonly property string status: !recorder.service.ready ? "Reading your bindings…"
    : recorder.problem ? recorder.problem
    : recorder.pending && !recorder.held.length ? recorder.describe(recorder.pending.conflict)
    : !recorder.grabbed ? "Combinations Hyprland already uses can't be captured here"
    : recorder.spec && recorder.spec.current ? "Press a new combination" : "Press a key combination"

  function px(v) { return Math.round(Style.space(v) * recorder.zoom) }

  function describe(c) {
    if (c.kind === "reserved") return "“" + c.title + "” is omacast's own. Press another."
    if (c.kind === "command") return "Used by " + c.title + ". ↵ moves it here."
    if (c.kind === "launcher") return "omacast uses this for " + c.title + ". ↵ takes it anyway."
    return "Used by “" + c.title + "”. ↵ replaces it while this hotkey is set."
  }

  function save(hotkey, replace) {
    var r = recorder.backend.callSync("settings.updateCommandSettings",
      { commandId: recorder.spec.commandId, hotkey: hotkey, replace: replace })
    if (!r.ok) { recorder.problem = r.error; return }
    if (r.data.conflict) { recorder.pending = { hotkey: hotkey, conflict: r.data.conflict }; return }
    recorder.finished(hotkey ? "Hotkey set: " + Hotkeys.chordLabel(hotkey) : "Hotkey removed")
  }

  function handleKey(event) {
    var bare = Hotkeys.modsOfQt(event.modifiers).length === 0
    if (bare && event.key === Qt.Key_Escape) { recorder.finished(""); return }
    if (!recorder.service.ready || event.isAutoRepeat) return
    var r = Hotkeys.fromKey(event.modifiers, event.nativeScanCode, recorder.service.keymap)
    if (r.held) { recorder.held = r.held; recorder.problem = ""; return }
    recorder.held = []
    if (bare && (event.key === Qt.Key_Backspace || event.key === Qt.Key_Delete)) {
      if (recorder.spec.current) recorder.save(null, false)
      return
    }
    if (bare && (event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) {
      if (recorder.replaceable) recorder.save(recorder.pending.hotkey, true)
      return
    }
    recorder.pending = null
    recorder.problem = r.error || ""
    if (r.hotkey) recorder.save(r.hotkey, false)
  }

  function released(event) {
    var own = Hotkeys.modifierOf(recorder.service.keymap[event.nativeScanCode])
    if (own) recorder.held = recorder.held.filter(function(m) { return m !== own })
  }

  Loader {
    id: grab
    source: Qt.resolvedUrl("ShortcutGrab.qml")
    onLoaded: item.window = recorder.launcher
  }

  color: Util.alpha("#000000", 0.35)

  MouseArea { anchors.fill: parent; onClicked: recorder.finished("") }

  Rectangle {
    anchors.centerIn: parent
    width: Math.min(recorder.px(380), parent.width - recorder.px(24))
    height: column.implicitHeight + recorder.px(32)
    radius: Style.cornerRadius
    color: recorder.look.background
    border.width: 1
    border.color: Util.alpha(recorder.look.foreground, 0.18)

    MouseArea { anchors.fill: parent }

    Column {
      id: column
      anchors.left: parent.left
      anchors.right: parent.right
      anchors.top: parent.top
      anchors.margins: recorder.px(16)
      spacing: recorder.px(14)

      Row {
        anchors.horizontalCenter: parent.horizontalCenter
        spacing: recorder.px(8)

        Image {
          anchors.verticalCenter: parent.verticalCenter
          width: recorder.px(20)
          height: width
          sourceSize.width: width * Screen.devicePixelRatio
          sourceSize.height: height * Screen.devicePixelRatio
          fillMode: Image.PreserveAspectFit
          source: !recorder.spec ? "" : recorder.appLibrary ? recorder.appLibrary.iconSource(recorder.spec.iconName)
            : Quickshell.iconPath(recorder.spec.iconName, "application-x-executable")
        }
        Text {
          anchors.verticalCenter: parent.verticalCenter
          width: Math.min(implicitWidth, column.width - recorder.px(28))
          textFormat: Text.PlainText
          text: recorder.spec ? recorder.spec.title : ""
          elide: Text.ElideRight
          color: recorder.look.foreground
          font.family: recorder.look.fontFamily
          font.pixelSize: Math.round(Style.font.title * recorder.zoom)
          font.bold: true
        }
      }

      // What is held or recorded; an example while there is nothing to show.
      KeyHint {
        anchors.horizontalCenter: parent.horizontalCenter
        keys: recorder.shownKeys || "Super Shift S"
        opacity: recorder.shownKeys ? 1 : 0.3
        color: recorder.pending && !recorder.held.length ? recorder.danger : recorder.look.foreground
        fontFamily: recorder.look.fontFamily
        pixelSize: Math.round(Style.font.title * recorder.zoom)
        zoom: recorder.zoom * 1.4
      }

      Text {
        width: parent.width
        horizontalAlignment: Text.AlignHCenter
        wrapMode: Text.Wrap
        textFormat: Text.PlainText
        text: recorder.status
        color: recorder.problem || (recorder.pending && !recorder.held.length) ? recorder.danger : recorder.look.foreground
        opacity: recorder.problem || recorder.pending ? 1 : 0.65
        font.family: recorder.look.fontFamily
        font.pixelSize: Math.round(Style.font.bodySmall * recorder.zoom)
      }

      Row {
        anchors.horizontalCenter: parent.horizontalCenter
        spacing: recorder.px(18)

        Repeater {
          model: [
            { key: "Esc", title: "Cancel", shown: true },
            { key: "⌫", title: "Remove", shown: !!(recorder.spec && recorder.spec.current) },
            { key: "↵", title: recorder.pending && recorder.pending.conflict.kind === "command" ? "Move" : "Replace", shown: recorder.replaceable }
          ]

          Row {
            required property var modelData
            visible: modelData.shown
            spacing: recorder.px(6)

            KeyHint {
              anchors.verticalCenter: parent.verticalCenter
              keys: modelData.key
              color: recorder.look.foreground
              fontFamily: recorder.look.fontFamily
              zoom: recorder.zoom
            }
            Text {
              anchors.verticalCenter: parent.verticalCenter
              textFormat: Text.PlainText
              text: modelData.title
              color: recorder.look.foreground
              opacity: 0.65
              font.family: recorder.look.fontFamily
              font.pixelSize: Math.round(Style.font.caption * recorder.zoom)
            }
          }
        }
      }
    }
  }
}
