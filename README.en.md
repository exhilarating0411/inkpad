<img src="public/icons/icon-192.png" width="72" height="72" alt="">

# NeatNotes

Write by hand, annotate a photo, add text and tables, or turn your notes into a Markdown document. NeatNotes saves your work on this device automatically. You can start without an account.

**[Open NeatNotes](https://exhilarating0411.github.io/inkpad/)** · [Download Android APK](https://github.com/exhilarating0411/inkpad/releases/download/v1.1.1/NeatNotes-1.1.1.apk) · [Download for Windows](https://github.com/exhilarating0411/inkpad/releases/latest) · [中文指南](README.md)

## Choose your device

- **Web** — Open [NeatNotes](https://exhilarating0411.github.io/inkpad/) in your browser and bookmark it.
- **Windows** — Under **Assets** on the [latest release](https://github.com/exhilarating0411/inkpad/releases/latest), download and run `NeatNotes-Setup-x.y.z.exe`. On first launch, choose a folder for your notes. The suggested location is `Documents\NeatNotes`. To use an existing NeatNotes desktop folder, select it here.
- **Android APK preview** — [Download NeatNotes-1.1.1.apk](https://github.com/exhilarating0411/inkpad/releases/download/v1.1.1/NeatNotes-1.1.1.apk), open the file and follow the installation prompts. Use Android 8.0 or later with an up-to-date Android System WebView or Chrome (108+). You can take notes offline from the first launch.
- **Android web app** — Open the site in Chrome. In the **⋮** menu, choose the option to install the web app and follow the prompts. [Chrome installation help](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en)
- **iPhone and iPad** — Open the site in Safari. Choose **Share → Add to Home Screen**, enable **Open as Web App** if offered, then tap **Add**. [Apple installation help](https://support.apple.com/guide/iphone/iphea86e5236/ios)

**Going offline?** Open the web app online once if you use it. Wait for synced pages to download, then open the pages you'll need so their pictures can load. Try reopening them offline before leaving.

> The web app stores notes in your browser, the Android APK in its own app data, and Windows in your chosen folder. Before switching to the APK, [sync your notes](#sync-between-devices) and connect the same repository in the APK. Uninstalling the APK or clearing app or site data can erase unsynced work.

## Write your first note

Tap **My first page** and give it a title. Choose **Pen** and sketch something. Then choose **Text** (T), tap an empty spot and type a keyword to help you find the page later.

To start another page, open the page list with the top-left sidebar button and tap **+** next to the section name in the list. Choose **Handwriting page** for a free canvas or **Document** for Markdown.

### Handwriting pages

- **Draw and erase.** Pick **Pen** or **Highlighter** and use the different-sized dots to set the thickness. **Eraser** removes a whole stroke. Use Undo to bring it back.
- **Change colours.** Tap a swatch for a favourite or the rainbow button for the full palette. Pen and text each have 24 colours, and the highlighter has 12. Each tool remembers its own colour. A selected extra colour appears beside the three shortcuts while in use.
- **Pan and zoom.** Pinch to zoom or tap the percentage to reset. With a mouse, hold Space and drag to pan, or hold Ctrl/⌘ and scroll to zoom.
- **Use a stylus.** Once a pen is detected, your finger pans by default. While writing, double-tap with a finger to switch to the eraser and back. Tap the finger button to draw with your finger again.
- **Apple Pencil.** New strokes made with **Pen** on iPad keep the width you choose. Older strokes retain their original appearance. Update the Windows app to 1.1.1 or later to see the same fixed-width strokes on your computer.
- **Select and move.** With **Select & move**, draw a loop around strokes, drag a rectangle or tap an item. Drag the selection to move it and its corner handle to resize it. Use **Duplicate** for a quick copy, or **Copy** and paste on another page.
- **Type and add pictures.** Choose **Text** and tap to type. Drag the grey bar to move the box. Add pictures using the picture button, drag and drop, or paste. If a **Paste here** box opens, tap it and choose **Paste**.
- **Make a table.** The table button inserts a 3 × 3 table. Tap a cell to see row and column controls. Drag a column border to adjust its width. Tab moves forward, Shift+Tab moves back, and Tab in the last cell adds a row. You can also paste a block of spreadsheet cells onto the canvas.
- **Change the look.** Open **Paper** for colours, dots, grids or lines. The next page uses your last choice. Use **Theme** in the top right for Light, Dark or Auto.

### Markdown documents

Choose **Write**, **Split** or **Preview**. Use the toolbar for headings, lists, pictures, links, tables and formulas. Try pasting this into the editor.

```markdown
# Monday's class

Today we reviewed $E=mc^2$.

- [x] Organise notes
- [ ] Finish exercises
```

Tick a task in the preview to update the source. In the editor, Ctrl/⌘ + B, I and K apply bold, italics and links.

## Organise and find notes

1. Tap the notebook name in the top left to switch notebooks or choose **New notebook**.
2. Use **+** beside the coloured tabs at the top to create a section. Tap the active tab again to rename it, change its colour or move it.
3. Open **⋯** beside a page for **Add sub-page**, **Make sub-page**, **Promote** or **Move to section…**. Drag **≡** vertically to reorder, sideways to nest up to three levels, or onto another section tab to move a page and its children.
4. Tap the magnifying glass for recent pages. Type to search titles, text boxes, tables and Markdown in this notebook. Choose **Search all notebooks** to widen the search. Handwriting and text in images aren't searchable.

> Deleting a page moves its children up one level. Deleting a section or notebook removes all its pages. Deletions sync across devices. There is no in-app trash folder.

## Track habits with the calendar

All notebooks share one calendar. Find it below the page list, or use the calendar button at the top when the list is hidden.

- Use **+ Add an item** or **⋯ → Edit items** to create a habit and choose a colour.
- Tap a date, then a coloured circle to mark it or the pencil to write a note. To mark several days, tap the item name, drag across dates and tap the item again to finish.
- Use **⋯ → Statistics** for totals, gaps and streaks. **Export as PDF** includes monthly calendars, notes and statistics.
- Removing an item clears its marks from the displayed month onward. Earlier months keep their marks.

## Export your notes

| What you need | Where to go |
| --- | --- |
| A page and its children | Open the page's **⋯** menu and choose **Export as PDF** or **Export with sub-pages (PDF)**. |
| A section or notebook | Tap the active tab for **Export section (PDF)** or the notebook name for **Export notebook (PDF)**. |
| A document with selectable text | In the document, choose **Print / PDF** and save as PDF in the print dialog. |
| Markdown source | Choose **⤓ .md**. The file keeps local image references without bundling the pictures. |

For menu exports, wait for **Download** or **Share / Save to Files**. Each canvas fits on one PDF page. Documents are split across A4 pages. Ink stays sharp as vectors, while typed text, tables and document content are embedded as images.

## Sync between devices

Sync is optional. Connecting uploads local notes and calendar data to a GitHub repository.

1. [Create a private GitHub repository](https://github.com/new) just for your notes, such as `inkpad-notes`. Choose **Private** and add a README. Keep this separate from the public NeatNotes source repository.
2. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new). Set a name and expiry. Under **Repository access**, choose **Only select repositories** and select your notes repository. Grant **Contents** permission to **Read and write**, then generate and copy the token. [GitHub token help](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
3. Tap the sync dot in the top right or **Sync is off** below the page list. Enter your GitHub username, repository name alone and token. If the branch differs from `main`, set it under **Advanced**. Tap **Connect**.
4. Wait for **Synced**, then connect your other device to the same repository and branch. You can use a separate token per device. Open a page to check the text and pictures.

Keep tokens private. The web app saves the token in your browser. Only connect on devices you trust. Notes in the private repository have no additional end-to-end encryption.

## Troubleshooting

- **Only page titles arrived.** Page contents download in batches and pictures load as needed. Stay online and open the page. Tap **Sync now** in sync settings. If the first device shows **not uploaded yet**, let it finish uploading.
- **Stop syncing.** Choose **Turn off** in sync settings. Your local notes and the copy on GitHub remain. For a separate Windows backup, use **Show in Explorer**, close NeatNotes and copy the entire notes folder. Use **Change…** in sync settings to move or switch folders.
- **Update the app.** Open the page list and look for **Update now** on the web or **Restart to update** on Windows. On Android install the newer APK signed with the same key over the existing app. Keep the current app installed to preserve your data.

## Keyboard shortcuts

On Mac or iPad, use ⌘ for Ctrl and ⌥ for Alt.

| Keys | Action |
| --- | --- |
| Alt + 1 through 5 | Select, Pen, Highlighter, Eraser, Text |
| V / P / H / E / T | Same tools when not typing on the canvas |
| Ctrl + Z / Ctrl + Shift + Z | Undo / Redo |
| Ctrl + C / X / V / D | Copy / Cut / Paste / Duplicate a selection |
| Arrow keys / Shift + arrows | Nudge a selection / move it farther |
| Delete | Delete a selection |
| Ctrl + K | Search, or insert a link in the Markdown editor |

---

Free and open source under the [MIT License](LICENSE). For development and build instructions, see the [maintenance guide in Chinese](AGENTS.md).
