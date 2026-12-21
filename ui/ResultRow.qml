import QtQuick
import Quickshell
import qs.Commons

Item {
  id: row

  required property int index
  required property string rowKind
  required property string itemId
  required property string title
  required property string subtitle
  required property string glyph
  required property string glyphFont
  required property string iconName
  required property string typeLabel
  required property string alias
  required property bool checked
  required property bool iconless
  required property bool disabled
  required property bool favorite
  required property string calcInput
  required property string calcResult
  required property string calcInputCaption
  required property string calcResultCaption
  required property string cellsJson

  // Emoji grid line (rowKind "emoji-row"): up to `columns` cells; the
  // selected one is selectedColumn.
  property int selectedColumn: 0
  property int columns: 8
  readonly property var cells: row.isGrid && row.cellsJson ? JSON.parse(row.cellsJson) : []
  readonly property real cellWidth: row.width / row.columns
  function columnAt(x) { return Math.max(0, Math.min(row.cells.length - 1, Math.floor(x / row.cellWidth))) }

  property bool selected: false
  property var look: null
  property var appLibrary: null
  property real zoom: 1

  signal hovered(int index, var item, var mouse)
  signal clicked(int index, int column)

  readonly property bool isSection: row.rowKind === "section"
  readonly property bool isCalculator: row.rowKind === "calculator"
  readonly property bool isEmojiRow: row.rowKind === "emoji-row"
  readonly property bool isScreenshotRow: row.rowKind === "screenshot-row"
  readonly property bool isGrid: row.isEmojiRow || row.isScreenshotRow
  function px(v) { return Math.round(Style.space(v) * row.zoom) }

  width: ListView.view ? ListView.view.width : 0
  height: row.isSection ? (row.title ? px(30) : px(6)) : (row.isCalculator ? px(118) : row.isGrid ? Math.round(row.cellWidth * 0.86) : px(42))

  // Grid tiles: emoji symbols (ref 04 §2 grid views) and screenshot
  // thumbnails. The selected cell is filled and outlined.
  Repeater {
    model: row.isGrid ? row.cells : []
    delegate: Rectangle {
      required property var modelData
      required property int index
      readonly property bool current: row.selected && index === row.selectedColumn
      x: index * row.cellWidth + row.px(3)
      y: row.px(3)
      width: row.cellWidth - row.px(6)
      height: row.height - row.px(6)
      radius: Style.cornerRadius
      color: current ? row.look.selectedBackground : Util.alpha(row.look.foreground, 0.04)
      border.width: current ? Math.max(1, Style.space(2)) : 0
      border.color: row.look.accent

      Text {
        visible: !row.isScreenshotRow
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: modelData.symbol
        font.pixelSize: Math.round(parent.height * 0.5)
      }

      Item {
        visible: row.isScreenshotRow
        anchors.fill: parent
        anchors.margins: row.px(5)

        Rectangle {
          id: shotPreview
          anchors.left: parent.left
          anchors.right: parent.right
          anchors.top: parent.top
          height: parent.height - row.px(38)
          radius: Math.max(2, row.px(4))
          color: Util.alpha(row.look.foreground, 0.06)
          clip: true

          Image {
            id: shotImage
            anchors.fill: parent
            anchors.margins: row.px(2)
            source: row.isScreenshotRow ? String(modelData.imageSource || "") : ""
            fillMode: Image.PreserveAspectFit
            asynchronous: true
            cache: true
            smooth: true
            sourceSize.width: Math.max(1, Math.round(width * Screen.devicePixelRatio))
            sourceSize.height: Math.max(1, Math.round(height * Screen.devicePixelRatio))
          }

          Text {
            anchors.centerIn: parent
            visible: shotImage.status !== Image.Ready
            textFormat: Text.PlainText
            text: shotImage.status === Image.Error ? "" : ""
            color: row.look.foreground
            opacity: 0.35
            font.family: row.look.fontFamily
            font.pixelSize: row.px(20)
          }
        }

        Text {
          id: shotTitle
          anchors.left: parent.left
          anchors.right: parent.right
          anchors.top: shotPreview.bottom
          anchors.topMargin: row.px(4)
          textFormat: Text.PlainText
          text: String(modelData.title || "")
          color: row.look.foreground
          opacity: 0.9
          elide: Text.ElideMiddle
          font.family: row.look.fontFamily
          font.pixelSize: Math.round(Style.font.bodySmall * row.zoom)
        }

        Text {
          anchors.left: parent.left
          anchors.right: parent.right
          anchors.top: shotTitle.bottom
          anchors.topMargin: row.px(1)
          textFormat: Text.PlainText
          text: String(modelData.subtitle || "")
          color: row.look.foreground
          opacity: 0.55
          elide: Text.ElideRight
          font.family: row.look.fontFamily
          font.pixelSize: Math.round(Style.font.caption * row.zoom)
        }
      }
    }
  }


  // The inline calculator (ref 04 §1 Calculator): question on the left,
  // answer on the right, each with a caption, an arrow between them.
  Loader {
    active: row.isCalculator
    anchors.fill: parent
    sourceComponent: Rectangle {
      anchors.fill: parent
      radius: Style.cornerRadius
      color: row.selected ? row.look.selectedBackground : Util.alpha(row.look.foreground, 0.04)
      border.width: 1
      border.color: Util.alpha(row.look.foreground, row.selected ? 0 : 0.08)

      Repeater {
        model: row.isCalculator ? [
          { text: row.calcInput, caption: row.calcInputCaption, answer: false },
          { text: row.calcResult, caption: row.calcResultCaption, answer: true }
        ] : []

        delegate: Item {
          required property var modelData
          required property int index
          x: index === 0 ? 0 : parent.width / 2 + row.px(20)
          width: parent.width / 2 - row.px(20)
          height: parent.height

          Text {
            id: calcText
            textFormat: Text.PlainText
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.verticalCenter: parent.verticalCenter
            anchors.verticalCenterOffset: -row.px(10)
            width: parent.width - row.px(24)
            horizontalAlignment: Text.AlignHCenter
            text: modelData.text
            color: modelData.answer && row.selected ? row.look.accent : row.look.foreground
            font.family: row.look.fontFamily
            font.pixelSize: Math.round(Style.font.heading * 1.25 * row.zoom)
            font.weight: modelData.answer ? Font.DemiBold : Font.Normal
            fontSizeMode: Text.HorizontalFit
            minimumPixelSize: Math.round(Style.font.body * row.zoom)
            elide: Text.ElideRight
          }

          Rectangle {
            visible: modelData.caption.length > 0
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: calcText.bottom
            anchors.topMargin: row.px(8)
            width: Math.min(captionText.implicitWidth + row.px(16), parent.width - row.px(24))
            height: captionText.implicitHeight + row.px(6)
            radius: height / 2
            color: Util.alpha(row.look.foreground, 0.08)

            Text {
              id: captionText
              anchors.centerIn: parent
              width: Math.min(implicitWidth, parent.parent.width - row.px(40))
              textFormat: Text.PlainText
              text: modelData.caption
              color: row.look.foreground
              opacity: 0.7
              font.family: row.look.fontFamily
              font.pixelSize: Math.round(Style.font.caption * row.zoom)
              elide: Text.ElideRight
            }
          }
        }
      }

      Rectangle {
        anchors.centerIn: parent
        width: row.px(28)
        height: row.px(28)
        radius: width / 2
        color: Util.alpha(row.look.foreground, 0.08)
        Text {
          anchors.centerIn: parent
          textFormat: Text.PlainText
          text: "→"
          color: row.look.foreground
          opacity: 0.7
          font.family: row.look.fontFamily
          font.pixelSize: Math.round(Style.font.body * row.zoom)
        }
      }
    }
  }

  Text {
    visible: row.isSection && row.title.length > 0
    textFormat: Text.PlainText
    anchors.left: parent.left
    anchors.leftMargin: row.px(12)
    anchors.bottom: parent.bottom
    anchors.bottomMargin: row.px(6)
    text: row.title
    color: row.look.foreground
    opacity: 0.5
    font.family: row.look.fontFamily
    font.pixelSize: Math.round(Style.font.caption * row.zoom)
    font.weight: Font.DemiBold
  }

  Rectangle {
    visible: !row.isSection && !row.isCalculator && !row.isGrid
    anchors.fill: parent
    radius: Style.cornerRadius
    color: row.selected ? row.look.selectedBackground : "transparent"
    opacity: row.disabled ? 0.45 : 1

    Item {
      id: iconBox
      width: row.iconless ? 0 : row.px(22)
      height: row.px(22)
      anchors.left: parent.left
      anchors.leftMargin: row.px(12)
      anchors.verticalCenter: parent.verticalCenter

      Image {
        // Not `visible`: that turns false whenever the launcher hides, which
        // dropped every icon and reloaded it blank on the next open.
        readonly property bool wanted: row.iconName.length > 0 && row.glyph.length === 0
        anchors.fill: parent
        visible: wanted
        fillMode: Image.PreserveAspectFit
        asynchronous: true
        // Keep the old icon while a new source or size decodes, instead of a
        // blank frame (Qt 6.8+).
        retainWhileLoading: true
        sourceSize.width: width * Screen.devicePixelRatio
        sourceSize.height: height * Screen.devicePixelRatio
        source: !wanted ? "" : (row.appLibrary ? row.appLibrary.iconSource(row.iconName) : Quickshell.iconPath(row.iconName, "application-x-executable"))
      }

      Text {
        anchors.centerIn: parent
        visible: row.glyph.length > 0
        textFormat: Text.PlainText
        text: row.glyph
        color: row.selected ? row.look.accent : row.look.foreground
        font.family: row.glyphFont || row.look.fontFamily
        font.pixelSize: row.glyphFont === "omarchy" ? row.px(14) : row.px(17)
      }
    }

    Row {
      id: accessories
      anchors.right: parent.right
      anchors.rightMargin: row.px(12)
      anchors.verticalCenter: parent.verticalCenter
      spacing: row.px(10)

      Rectangle {
        visible: row.alias.length > 0
        anchors.verticalCenter: parent.verticalCenter
        height: aliasText.implicitHeight + row.px(4)
        width: aliasText.implicitWidth + row.px(12)
        radius: row.px(4)
        color: "transparent"
        border.width: 1
        border.color: Util.alpha(row.look.foreground, 0.3)
        Text {
          id: aliasText
          anchors.centerIn: parent
          textFormat: Text.PlainText
          text: row.alias
          color: row.look.foreground
          opacity: 0.7
          font.family: row.look.fontFamily
          font.pixelSize: Math.round(Style.font.caption * row.zoom)
        }
      }

      Text {
        visible: row.favorite
        anchors.verticalCenter: parent.verticalCenter
        textFormat: Text.PlainText
        text: ""
        color: row.look.accent
        opacity: 0.8
        font.family: row.look.fontFamily
        font.pixelSize: Math.round(Style.font.caption * row.zoom)
      }

      Text {
        visible: row.checked
        anchors.verticalCenter: parent.verticalCenter
        textFormat: Text.PlainText
        text: "✓"
        color: row.look.accent
        font.family: row.look.fontFamily
        font.pixelSize: Math.round(Style.font.body * row.zoom)
      }

      Text {
        anchors.verticalCenter: parent.verticalCenter
        textFormat: Text.PlainText
        text: row.typeLabel
        color: row.look.foreground
        opacity: 0.45
        font.family: row.look.fontFamily
        font.pixelSize: Math.round(Style.font.bodySmall * row.zoom)
      }
    }

    Row {
      anchors.left: iconBox.right
      anchors.leftMargin: row.iconless ? 0 : row.px(10)
      anchors.right: accessories.left
      anchors.rightMargin: row.px(10)
      anchors.verticalCenter: parent.verticalCenter
      spacing: row.px(8)
      clip: true

      Text {
        id: titleText
        textFormat: Text.PlainText
        text: row.title
        color: row.look.foreground
        font.family: row.look.fontFamily
        font.pixelSize: Math.round(Style.font.title * row.zoom)
        elide: Text.ElideRight
        width: Math.min(implicitWidth, parent.width)
      }

      Text {
        textFormat: Text.PlainText
        text: row.subtitle
        visible: text.length > 0
        color: row.look.foreground
        opacity: 0.5
        font.family: row.look.fontFamily
        font.pixelSize: Math.round(Style.font.body * row.zoom)
        anchors.baseline: titleText.baseline
        elide: Text.ElideRight
        width: Math.max(0, Math.min(implicitWidth, parent.width - titleText.width - parent.spacing))
      }
    }
  }

  MouseArea {
    anchors.fill: parent
    enabled: !row.isSection
    hoverEnabled: true
    cursorShape: Qt.PointingHandCursor
    onPositionChanged: function(mouse) { row.hovered(row.index, row, mouse) }
    onClicked: function(mouse) { row.clicked(row.index, row.isGrid ? row.columnAt(mouse.x) : 0) }
  }
}
