# NeatNotes

A small OneNote-style notes app that runs in the browser and installs as an app on Windows, Mac, iPad and iPhone.

## Features (phase 1)

- Free canvas pages: scroll and zoom anywhere
- **Pen** and **highlighter**; the pen writes like a gel pen (even width, no pressure variation) and is drawn slightly ahead of the pencil tip to feel more direct. Lines stay round even when the device sends pen positions less often (gaps are filled along a curve), and sync waits for a pause in writing before doing its heavier work
- **Palm rejection**: once a pen is used, fingers scroll and pinch instead of drawing (toggle with the ✋ button)
- **Double-tap with a finger** to switch pen ⇄ eraser (Safari doesn't let web apps see the Apple Pencil's own double-tap)
- **Tool shortcuts**: **Alt+1 … Alt+5** (⌥1 … ⌥5 on Mac/iPad) pick Select, Pen, Highlighter, Eraser and Text in toolbar order, also while typing in a text box. Outside a text box V, P, H, E and T work too.
- **Colours**: the toolbar shows black (white on dark paper), red and blue for the pen and text, and yellow, green and blue for the highlighter; the rainbow button opens all colours.
- **Text boxes**: pick the **T** tool and click anywhere to type. A new box is as wide as fits on screen (up to 640 px). Drag the grey bar on top to move a box. Pick a colour and size (small, medium or large) for each box.
- **Tables**: the table button puts a 3 × 3 table in the middle of the screen, with the cursor in its first cell. The first row is the header (bold, shaded). **Tab** / **Shift+Tab** go to the next / previous cell, Tab in the last cell adds a row, and ↑ / ↓ at the start / end of a cell go to the cell above / below. While a cell has the cursor, the bar above the table inserts rows above or below and columns left or right, or deletes the row or column. Drag a column border to make it wider or narrower, the grey bar on top to move the table, and its corner handle (Select tool) to make the whole table wider or narrower. The text colour and size buttons work on tables too. Copying a table also gives tab-separated text, so it pastes into Excel or Numbers as cells; pasting cells copied from a spreadsheet makes a new table. Each cell is saved and synced on its own, so editing different cells on two devices keeps both. Older app versions cannot show tables: update every device first.
- **Images**: paste (Ctrl/⌘+V or the clipboard button), insert from file or photos, or drag and drop. Move and resize them freely.
  The paste button reads the clipboard directly (Safari shows a small **Paste** bubble to tap). Only if that is refused, it opens a "Paste here" box: tap it and choose Paste.
- **Select tool**: draw a loop around handwriting to select it (a lasso; a straight drag selects a rectangle instead), or tap a line, picture or text box. Drag inside the selection to move it. Drag the round handle at its bottom-right corner to make it bigger or smaller: handwriting keeps its shape and its lines get thicker or thinner with it, typed text changes size too (undo with Ctrl/⌘+Z). A single picture or text box keeps its own handle (a text box then only gets wider or narrower and rewraps).
- **Copy, cut, paste, duplicate**: the bar above a selection (Copy · Cut · Duplicate · Delete), or Ctrl/⌘+C, X, V, D. Pasting into this app gives real ink again (also on another page, or another Apple device through Universal Clipboard); pasting into other apps (chat, Word, Notes…) gives a picture of the selection, plus any typed text.
- Undo and redo, multiple pages, and everything is saved on the device (IndexedDB), so it works offline
- **Paper**: the page button in the toolbar sets each handwriting page's colour (white, cream, yellow, green, blue, purple, pink, gray) and pattern (plain, dots, grid or lines). New pages use the paper picked last. PDF export keeps it.
- **Light / Dark / Auto** theme (the ◐ button, top right). Black ink and text turn white on dark paper; printing is always light.
- The **version** (build time · commit) is shown at the bottom of the page list. When a newer version is online it says so; close the app completely and open it again to update (on iPad, twice).

## Organising pages

Like OneNote: **notebooks → sections → pages → sub-pages**.

- **Notebooks**: the 📓 button at the top left switches notebooks and creates, renames, exports or deletes them.
- **Sections** are the small coloured tabs along the top (e.g. Probability, Calculus, Linear Algebra). **+** adds one. Tap the open tab again (or right-click any tab) to rename it, change its colour, move it left/right or to another notebook, export it, or delete it.
- **Pages** of the open section are listed on the left; the ▯ button at the top left hides the list while writing. On narrow screens the list slides over the page.
- **Sub-pages**, up to 3 levels. ▾ / ▸ collapses and expands a page's sub-pages (remembered on each device). Drag the ≡ handle up/down to reorder, sideways to nest or un-nest, or onto a section tab to move the page there. The ⋯ menu also has **Add sub-page**, **Make sub-page**, **Promote** and **Move to section…**.
- Deleting a page keeps its sub-pages (they move up one level). Deleting a section or notebook deletes its pages.
- **Search** (🔍 or Ctrl/⌘+K) looks in the open notebook; one tap widens it to all notebooks. It finds titles, typed text boxes, tables and documents (not handwriting). With an empty search box it shows the recently edited pages.
- Older data with folders is converted automatically: each top-level folder becomes a section, a sub-folder becomes a page with its pages as sub-pages, and pages outside folders go to an “Unsorted” section.

## Export to PDF

Export a page (with its sub-pages), a section or a whole notebook from its menu. The PDF is made on the device and downloaded directly (on iPad: **Share / Save to Files**).

- Handwriting stays sharp vector ink; each handwriting page becomes one PDF page as big as its content, so nothing is cut.
- Documents are laid out like the preview (formulas, tables, pictures) on A4 pages, broken between paragraphs.
- Bookmarks follow notebook → section → page → sub-page.
- Typed text, tables and documents are embedded as high-resolution images, so any language works but the text cannot be selected in the PDF.

## Documents (phase 2)

Tap **+** → **Document** for formal writing in Markdown:

- Write / Split / Preview views; the source itself shows headings, bold and italics
- Toolbar for headings, bold, italic, strikethrough, code, lists, checklists, quotes, links, tables, code blocks and dividers
- Math with KaTeX: `$E=mc^2$` inline, `$$ ... $$` as a block
- Pictures: picture button, paste or drag and drop (stored on the device as `inkpad-img:` links)
- Tick checkboxes directly in the preview
- Enter continues lists; Ctrl/⌘+B, I and K for bold, italic and link
- **⤓ .md** downloads the Markdown file; **Print / PDF** prints only the document (choose “Save as PDF”; the browser keeps the text selectable)

## Calendar

A small calendar at the bottom of the page list keeps track of things day by day (a habit, a symptom, a cycle). There is one calendar for all notebooks; it syncs with the notes but is not a page. When the page list is hidden, the calendar button in the top bar opens it.

- Tap a day: a strip of colour circles appears under it; tap a circle to mark the day, ✎ for a short note. A marked day gets a ring around its date, split into one arc per item.
- Tap an item under the calendar to mark several days in a row: tap or drag across days, then tap the item again.
- ‹ › page through the months; tap the month to come back to this one. Weeks start on Sunday.
- **⋯ → Edit items**: add, rename, recolour or remove items. An item shows from the month it was added; removing it hides it from the month shown on, and earlier months keep it. So every new month simply carries on.
- **⋯ → Statistics**: days per item and month (darker = more often), and for each item the total, the average per month, the last time, the average gap and how long it lasts, with a strip of every day. Choose the last 3 or 6 months, this year or everything.
- **⋯ → Export as PDF**: a page per month (with the notes), then the statistics.
- “Today” comes from the device's clock, so it works offline; marks are stored as dates, so every device shows them on the same day.

## Sync (phase 3)

Notes sync through a **private** GitHub repository; the app itself is published on GitHub Pages.

- Tap the sync line at the bottom of the page list → enter your GitHub user name, the notes repository and an access token.
- Every device keeps a full copy and works offline. Changes are uploaded about 1.5 s after you stop writing and when you switch away from the app; other devices look for changes every 5 s while open, so an edit usually shows up elsewhere within about 5 s.
- GitHub allows about 500 writes an hour. Each upload costs 3, and uploads are spaced to stay well below the limit: short pauses upload at once, long continuous writing uploads about every half minute. If GitHub still asks to slow down, the app waits as long as asked and continues by itself.
- Each upload is a new small file, so devices never overwrite each other; edits from different devices are merged (text written on two devices is kept from both).
- A page stays marked for upload until GitHub has really received it, so a sync cut off by closing the tab is redone next time. On every start the app also compares each page with what GitHub has and uploads anything missing.
- The sync line (and the dot at the top right) shows how many pages are **not uploaded yet**; the dot turns amber while anything is waiting.
- Many small files are merged into one snapshot automatically to keep the repository small.

Repository layout: `v2/workspace/` (page list), `v2/pages/<id>/` (page contents), `images/` (pictures). Older app versions wrote `workspace/` and `pages/`; those files are still read and are merged into `v2/` over time. Update every device: an older version does not see changes stored in `v2/`.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173 , also prints a Network address for other devices on your Wi-Fi
npm run build    # production build in dist/
```

## Windows app

NeatNotes is also a Windows program that keeps the notes as **ordinary files in a folder you choose** instead of in the browser. It is the same app (same features, same GitHub sync), so the Windows program, the website and the iPad all stay in sync.

- **Install**: download `NeatNotes-Setup-x.y.z.exe` from the [releases](https://github.com/exhilarating0411/inkpad/releases) and run it. It installs for your Windows user only (no administrator needed). Windows may warn about an unknown publisher (the app is not code-signed): choose *More info → Run anyway*.
- **Notes folder**: on first start NeatNotes asks where to keep the notes (suggested: `Documents\NeatNotes`). To use notes you already have, choose their folder. Change it later in the sync settings (the line at the bottom of the page list) → *Change…*: to an empty folder the notes are moved; to a folder that already has NeatNotes notes you can combine both or use only those.
- The folder has the same layout as the GitHub notes repository (`v2\…`, `images\…`). Every change is a new file and existing files are never changed, so the folder can be backed up at any time or kept in OneDrive: files that arrive from another computer appear in the open pages. This computer's own sync bookkeeping and the (encrypted) GitHub token stay in `%AppData%\NeatNotes`.
- **Updates**: NeatNotes looks for a new version on start and every few hours, downloads it in the background and shows *Restart to update*; otherwise it is installed the next time NeatNotes is closed.

For development:

```bash
npm run desktop        # build the page and run the app
npm run desktop:dev    # run the app on the Vite dev server (start `npx vite --port 5199` first)
npm run desktop:package  # make the installer in release/
```

(In VS Code's terminal run `set ELECTRON_RUN_AS_NODE=` first.) A new version is released by setting `version` in `package.json` and pushing a matching tag (`git tag v1.0.1 && git push origin v1.0.1`): GitHub Actions builds the installer and publishes the release, and installed apps update from it.

## Shortcuts

| Key | Action |
|---|---|
| Alt+1 … Alt+5 (⌥ on Mac/iPad) | Select / Pen / Highlighter / Eraser / Text, also while typing in a text box |
| V / P / H / E / T | Select / Pen / Highlighter / Eraser / Text (not inside a text box) |
| Ctrl/⌘+Z, Ctrl/⌘+Shift+Z | Undo / Redo |
| Ctrl/⌘+C, X, V, D | Copy / Cut / Paste / Duplicate |
| Arrow keys (Shift: 10×) | Nudge the selection |
| Delete | Delete selection |
| Space + drag, middle mouse, wheel | Scroll |
| Ctrl/⌘ + wheel, trackpad pinch | Zoom |

## Roadmap

1. ✅ Canvas, text, images, pen
2. ✅ Markdown documents
3. ✅ Sync between devices through a private GitHub repository, with the app hosted on GitHub Pages
4. ✅ Windows app that keeps the notes in a folder of files

## License

NeatNotes is free and open source under the [MIT License](LICENSE).
