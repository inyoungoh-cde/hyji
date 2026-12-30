# Changelog

All notable changes to HYJI will be documented in this file.

> **Versioning note (2.0):** releases before 2.0 were renumbered to a simpler two-part
> scheme — `1.0.x` became `1.x` and `0.1.x` became `0.(x+1)` (so 0.1.0→0.1 … 0.1.7→0.8,
> 1.0.0→1.0 … 1.0.7→1.7). The original git tags are kept and noted next to each entry;
> installer files and download links are unchanged.

## [3.7] - 2026-12-30

### Changed

- **Auto Fit Width now stays fitted.** It used to fit once, at the moment a paper opened, while the window was still at its small starting size. Maximizing the window, starting HYJI on another monitor, or showing and hiding a panel afterwards left the page at the old width. The page now follows the window until you zoom yourself; *Fit* (Ctrl+0) makes it follow again, and the *Fit* button is blue while it does. Ticking **Tools → Auto Fit Width on Open** also fits the paper on screen, and a tab that was closed starts fresh when reopened.
- **Enter splits a note where the caret is.** With the caret inside a bullet, Enter moves the text after it into a new bullet and Shift+Enter into a new sub-bullet. Backspace at the start of a bullet joins it with the one above. A 🔗 link stays with its sentence.
- **Zooming keeps your place** in the document, also after switching tabs and changing monitors. Focus Mode no longer changes a tab's own zoom.
- **Esc closes one thing at a time**, the one opened last. Closing a memo no longer leaves Focus Mode as well.
- **Search in a PDF covers the whole document**, not only the pages shown so far, and starts from the page you are on (PDFium engine). Results opened from the library search land on the chosen page with both engines.

### Fixed

- **Backups could miss your latest changes.** Automatic, manual and exit backups copied only the main database file, while recent changes can sit in a second one. Backups now contain everything. **Please make a new backup after updating.**
- **Restore from Backup** checks the file first, and keeps your current data as *hyji-before-restore.db* in HYJI's data folder.
- **Notes**: fast typing could store an older version of the text; links could point to the wrong bullet after editing; Undo works across all edits, and Edit → Undo / Redo now work.
- **Memos** being edited were lost when switching or closing the tab. They are now saved.
- **Shortcuts** did nothing while their panel was hidden (Ctrl+G, Ctrl+M, Ctrl+Shift+S), with Caps Lock on, or at all (Ctrl+Shift+N). They no longer act behind an open dialog, and F5 / Ctrl+R no longer reload the app.
- **Ctrl+wheel** over the sidebar or notes no longer zooms the PDF.
- **Sidebar** filters, sorting, open folders and selection survive hiding the sidebar; sorting and open folders are also kept between launches. Clicking a keyword in the graph now really filters the list, and *All* in Selection Mode selects the papers that match the filters.
- **Clicking 🔗** scrolls to the sentence itself, not to the middle of its page.
- **Importing**: PDFs dropped together are imported one after another (only the first was used); title and project can be set while a paper is open; a PDF that belongs to another paper can't be attached twice; a failed copy is reported.
- **Smart Paste → Apply to** no longer blanks fields the pasted text doesn't contain.
- **Save annotations to PDF** asks before writing into the PDF you are reading, no longer adds the same marks again on a second save, and says so when there is nothing to save.
- **Search index**: papers added while indexing was running were skipped until later; Rebuild could end without rebuilding; Reset to Blank left the text of deleted PDFs in the database.
- **Export** reports an error when the file can't be written.

## [3.6] - 2026-12-24

### Added

- **PDFs stay connected when you rename or move them.** HYJI now remembers which file a paper uses, not only its path. Rename the PDF, move it to another folder, rename or move the folder it is in (or any folder above it), even swap two file names: as long as it stays on the same drive, the paper follows it, with a one-line notice. This is checked at launch, when you return to the HYJI window and when you open a paper. A project's PDF folder is followed the same way.
- **A clear screen when a PDF can't be found**, instead of *Failed to load PDF* with a system error. It shows the last known location, looks for the file near it, and offers *Reconnect* or *Locate file…*. It also tells you when the file is in the Recycle Bin or its drive is not connected. Notes, highlights and memos are kept.
- **Tools → Find Missing PDFs…** lists every paper whose PDF is gone, with the new location found for it, and reconnects them all at once. *Search a folder…* looks somewhere else, for example on another drive. A file counts as found when its contents are identical, or when your highlighted sentences, the first page or the title match; a file that only has the same name is listed but not ticked.

### Fixed

- **Opening a renamed or moved PDF from Explorer, or importing it again, no longer creates a second entry** — it reconnects the paper you already have.
- **"Copy into project" no longer overwrites a different PDF with the same file name.** The new one is saved as *name (2).pdf*.

### Notes

- Papers added before 3.6 are recorded the first time 3.6 starts. PDFs that were moved before that are found by file name, so one that was also renamed has to be located by hand once.
- After a move to another drive, HYJI finds the PDF by its contents when you search the new folder or open the file.
- All of this happens on your computer; nothing is sent anywhere.

## [3.5] - 2026-12-23

### Added

- **Memos show when you hover the marked text.** Rest the pointer anywhere on the text a memo is attached to and a card with the memo appears next to it; click the text to edit the memo, right-click for *Edit memo* / *Delete memo*. The 📝 icon in the page margin still works as before.
- **Drag and drop anywhere in the project tree.** Folders and papers can now be dragged freely:
  - **Papers**: drop on the upper or lower half of another paper to put it before or after that paper (with a blue insertion line); drop on a folder to move it there. Works across folders and with a multi-selection, which keeps its order. Positions are kept by the *Order* sort; under another sort, dropping on a paper moves it into that paper's folder.
  - **Folders**: drop on the top or bottom edge of a folder to put it before or after it, or on the middle to nest it inside (*A ▸ B ▸ C*, any depth). Drop on *All Papers* to move a folder back to the top level. A folder can't be dropped into itself or its own subfolders.
  - A collapsed folder opens when you hold a drag over it, and the list scrolls when you drag near its top or bottom edge.
- **Preferences → Import destination.** Choose where new papers go when no folder is selected: *Unassigned* (default) or a folder you pick. It applies to PDFs opened from Explorer, and to Import PDF / drag-and-drop / Smart Paste while *All Papers* is selected (with a folder selected in the sidebar, that folder is still used). If the chosen folder is deleted, its parent takes over (or Unassigned).
- Right-clicking a folder now offers **New Subfolder** (was "New Folder", which already created a subfolder but didn't say so).

### Changed

- **Deleting a folder moves its contents up one level** instead of sending its papers to Unassigned and deleting its subfolders: delete *A* inside *RFP* and A's papers and subfolders move into *RFP*. Deleting a top-level folder sends its papers to Unassigned and makes its subfolders top-level folders. Deleting a folder now asks for confirmation and says where its contents will go.

### Fixed

- **Links and citation previews now work under highlights, underlines, strikeouts and memos.** The annotation overlay used to sit on top of the page and swallow the pointer, so a citation such as [51] inside a highlighted sentence could neither be clicked nor show its preview card. The overlay no longer takes pointer events; right-clicking a highlight still offers *Delete*, and text selection across highlighted text is unaffected.

## [3.4] - 2026-09-29

### Added

- **Citation preview on hover.** Rest the pointer on an in-text citation link such as [47] and a small card shows what it refers to — `[47] Tang et al.` / **Contrastive boundary learning for point cloud segmentation** / `CVPR` 2022 — without leaving the page. Clicking still jumps to the bibliography with *Back to reading*, as before. Works for PDFs whose citations are real links (virtually all LaTeX/hyperref papers); PDFs without internal links show no card.
  - **View → Citation Preview on Hover** chooses the fields: *Authors (First Author et al.)*, *Title*, *Venue (Abbreviated, e.g. ECCV)* and *Year* — all on by default, remembered across launches; turning all four off disables the card. Each field has its own look (label chip + authors, bold title, venue pill, muted year) so they stay distinguishable in any combination.
  - Links to figures, tables, sections and footnotes show the target's caption or first line instead.
  - In PDF dark mode the card switches to a light palette so it stays readable against the darkened page.
  - **Accuracy, measured on 12 papers from a real library:** the right bibliography entry was found for every reference link that has one (all numbered styles, plus two-column author-year SIGGRAPH/ACM style and APA-style author-year, including entries that continue across a column or page break). Splitting entries into author / title / venue / year was checked by hand on a 343-entry gold set: author and year 100 %, title and venue ≥ 99 % (97.5 % on the held-out part), 94 % of venues recognised by name. When a split is uncertain, the card shows the entry text verbatim rather than a wrong field.
- **Venue name list grew from 235 to 302 entries**, with aliases for common spellings (CVPR's 2025 name, "Adv. Neural Inform. Process. Syst.", T-PAMI, TOG and IJCV variants, arXiv/CoRR) — used by the preview and by exports' abbreviation styles.

## [3.3] - 2026-09-29

3.3 is the first installer to carry the 3.2 changes below — the 3.2 release build failed in CI (the npm `@tauri-apps/api`, `plugin-updater` and `plugin-process` packages had drifted to newer minor versions than their Rust crates, which the Tauri CLI refuses to bundle). The JS packages are now pinned to the crates' versions.

### Added

- **Tools → Auto Fit Width on Open** (a check item, **on by default**). A paper opened in a tab you haven't zoomed yet starts at fit-width instead of 100 %, so you no longer have to press Fit every time you open a file or restart the app. Uncheck it to open papers at 1:1 (100 %) — each tab still remembers the zoom you set on it for the rest of the session, and Focus Mode keeps fitting as before. The setting is remembered across launches.

### Changed

- **Dashboard → Projects shows the real folder tree.** Instead of a flat row of folder chips, projects are listed in the same parent → child hierarchy as the sidebar and the "Move to" menu, each level indented under a guide line. The number next to a folder is the papers it holds including its subfolders; hover a folder to see how many are directly inside it. Click a folder to select it, as before.
- A newly opened tab no longer inherits the previous tab's zoom level; its starting size is always either fit-width or 1:1, depending on the option above.

## [3.2] - 2026-09-29 (not released — shipped in 3.3)

### Changed

- **PDFium is now the only engine the viewer uses.** 3.0 moved rasterization to PDFium but kept pdf.js for the text layer, links, search and text extraction — so every open paper was parsed twice, selection boxes came from a different engine than the glyphs, and full-page bitmaps had to cross the IPC bridge in one piece. All of that now runs on PDFium (new Rust commands for per-character text boxes, links, sub-rectangle rendering, search, page text, metadata and PNG output):
  - **Selection and highlights use the engine's own character boxes** — the band you see is exactly where the text was drawn. Measured against the old pdf.js layer on 12 real papers, the two engines agreed to 0.5 pt at the 95th percentile anyway, and on PDFs with `/UserUnit` PDFium is the one that is right (pdf.js's spans were half the width of its own canvas text).
  - **Search highlights exactly the matched characters** (per line) instead of whole text runs, and the count refreshes as more pages render.
  - **Large files stop being parsed twice.** The 736-page / 260 MB proceedings volume now runs with the main process at ~65 MB and the WebView at ~210 MB while open (3.1: ~45 MB + ~650 MB); a full-text indexing pass no longer pins the whole document to the viewer's handle (background scans open their own handle and release it).
  - **Any zoom level renders** — pages above 16 MB of pixels are fetched in horizontal strips, so 400 % on a 125 % monitor no longer falls back to the classic renderer.
  - **Printing** renders each page to a temporary PNG on the Rust side and overlays your highlights, underlines, strikeouts and memos as CSS; nothing is held in JavaScript memory, and the highlight colours are preserved on paper (`print-color-adjust`).
  - Search indexing, keyword / metadata / DOI extraction and annotation import no longer use pdf.js either (annotation import reads the file with pdf-lib).
  - The classic pdf.js renderer remains selectable in Preferences → PDF render engine and is still the automatic fallback when the PDFium library is unavailable.
- **Known limitation (PDFium engine):** PDFs that attach `/ActualText` to equations (some LaTeX workflows) expose the LaTeX source instead of the visible symbols to PDFium, so those formulas cannot be selected or searched under the PDFium engine — switch to pdf.js (classic) for such a document. Text lying outside the page's CropBox is ignored.

### Added

- **Help → Check for Updates…** HYJI can now look for a newer release itself. The check is one HTTPS request to `github.com` (this repository's release feed, `latest.json`) and happens only when you click the menu item; the dialog says so in its footer. Result: "You're up to date (3.x)" or "HYJI 3.y is available" with the release notes and a **Download & install** button that fetches the signed installer from GitHub Releases, verifies its signature, shows download progress, and restarts HYJI into the new version. In offline mode the item explains that offline mode must be turned off first and sends nothing.
- **Optional check at launch.** Preferences → Network & privacy gains "Check for updates automatically at launch" — **off by default**, disabled while offline mode is on. When on, the same single request runs ~5 s after startup and only shows the dialog if a newer version exists. (Until now the bundled updater was never called, so no check ever happened; that remains the default.)

## [3.1] - 2026-09-28

### Fixed

- **3.0 text looked soft — blurrier than the engine actually drew.** The PDFium bitmap was displayed through a CSS box sized to the fractional page width (e.g. 1077.12 px) and positioned on fractional device pixels, so the compositor bilinear-resampled every page by a fraction of a pixel. pdf.js's soft antialiasing hid that; PDFium's hinted 1-px stems turned into gray smears. Measured against a reference render at the same page width, the displayed text's edge sharpness was 0.76× (portrait monitor, Focus Mode) and 0.84× (125 % monitor, fit width) of what PDFium produced. The canvas is now sized exactly to its backing store (`backing / devicePixelRatio`) and drawn with nearest-neighbour sampling; the same scenes now measure **1.00×** and **0.96×**, and the portrait Focus Mode capture is pixel-for-pixel the reference render.
- **PDFium stem darkening now defaults to Off.** With hinted glyphs the multiply pass mostly turned 1-px stems into 2-px ones (42 / 46 % → 25 / 56 % at 1 / 2 px) — heavier, but read as blur. Off is the crispest and matches Edge's viewer; Subtle / Standard / Strong stay available in Preferences → PDF text rendering. (pdf.js's own setting is unchanged.)

## [3.0] - 2026-09-28

### Changed

- **New page renderer: PDFium.** Pages are now rasterized by PDFium — the engine behind Chrome's and Edge's PDF viewers — instead of pdf.js. pdf.js draws glyphs without font hinting, so on standard-DPI monitors (a 1080×1920 portrait display at 100 %, a FHD laptop) stroke weight wobbled from letter to letter; the 2.2/2.3 stem darkening made text darker but could not make it *even*, and that unevenness is what reads as "grainy" or "smeared" after moving a paper from a 125 % monitor to a 100 % one for Focus Mode. Measured on the same portrait monitor, same page, same width (vertical stem widths 1 / 2 / 3 / 4–6 px): pdf.js + darkening **9 / 61 / 19 / 12 %**, Edge **50 / 41 / 6 / 2 %**, HYJI 3.0 **43 / 46 / 8 / 4 %** — strokes are now one or two pixels wide like every other hinted viewer.
  - Only rasterization changed. Text selection, highlights, links, search, metadata extraction and annotation import/export still run on pdf.js, so nothing about notes or annotations moves.
  - **Verified against the old renderer, not just eyeballed.** A new offline harness (`tools/render-verify/`) renders the same pages with pdf.js and PDFium at identical pixel sizes and checks structural similarity plus *dilated ink coverage* — the share of ink one engine drew that the other didn't. Across 12 real papers from a library plus synthetic fixtures (/Rotate 90 & 270, inset and offset CropBox, UserUnit, AP-stream Highlight/Underline/StrikeOut/Text annotations, an image-only scanned page, mixed page sizes; 110 pages in all) the content pdf.js drew that PDFium missed is ≤ 0.002 % on every page — including Korean/CID fonts — and pixel sizes matched exactly on every page.
  - **Large files get faster again.** PDFium opens through random file access: the 736-page / 260 MB proceedings volume loads in ~15 ms with a ~30 MB working set and renders a page in ~6 ms.
  - **Preferences → PDF render engine** lets you switch back to *pdf.js (classic)* per document set if something ever renders differently; the app also falls back to pdf.js automatically when the PDFium library cannot be loaded, and the Preferences panel says which engine is active.
  - **PDF text rendering** (stem darkening) now remembers a separate strength per engine. PDFium's hinted glyphs need a much lighter touch: its scale is Off / Subtle 0.2 / Standard 0.35 / Strong 0.5, default *Standard*, which lands on Edge/Acrobat ink density (measured mean ink luminance 91.8 vs Edge 93.5 at 0.35; the old 0.65 would over-darken). Your pdf.js setting is kept untouched for the classic engine.
  - Dark mode's figure protection (photos keep true colours while text inverts) now takes image bounds straight from PDFium instead of decoding the page a second time with pdf.js.
  - Print uses the same engine as the screen.

### Fixed

- Two renders of the same page could interleave during fast tab switches or monitor moves and leave duplicated text layers behind; page renders are now generation-checked.
- "Import Annotations from PDF" releases the renderer's file handle before rewriting the PDF in place.

### Internal

- `pdfium.dll` (bblanchon/pdfium-binaries, Chromium 8066) is bundled as an app resource; `npm run pdfium:fetch` downloads it for local builds and the release workflow fetches it in CI. New Rust module `src-tauri/src/pdfium.rs` (document cache keyed by path + mtime + size, refcounted handles, async commands on the blocking pool, RGBA pages over the binary IPC channel, image-region extraction with form-XObject recursion, rotation/CropBox unit tests).

## [2.8] - 2026-09-28

### Changed

- **One triage scale instead of Status × Importance.** The two three-step fields (Surveyed / Fully Reviewed / Revisit Needed × Noted / Potentially Relevant / Must-Cite) made nine combinations, most of which never drove a decision. Each paper now has a **Level** — ★ Noted · ★★ Relevant · ★★★ Core — and an independent **⚑ Revisit** to-do flag.
  - Existing libraries convert automatically on first launch: Importance → Level (Noted → ★, Potentially Relevant → ★★, Must-Cite → ★★★), Status "Revisit Needed" → ⚑ on. Surveyed / Fully Reviewed fold into the level (a reviewed paper's weight is what its level says). The old columns are kept in the database untouched, so a pre-2.8 backup restores cleanly.
  - The **same glyphs everywhere** — sidebar rows (★★ ⚑ after the title), PAPERS filter chips (★ ★★ ★★★ | ⚑), sort options (Level ★, Revisit ⚑), the tracker's segmented level picker + Revisit toggle, the viewer toolbar badges, dashboard counts, CSV export (`level`, `revisit`). Shape carries the meaning; the gray → orange → red ramp (unchanged from the old importance colors) and the yellow flag are only a secondary cue, so the mapping reads without a legend and without relying on color.
- **Swipe right on a sidebar row now toggles ⚑ Revisit** (2.7 cycled the reading status); the backdrop shows "⚑ Revisit" or "⚑ Clear revisit" while dragging.

### Removed

- Legacy `PaperList` component (superseded by the project tree since 1.x, unused).

## [2.7] - 2026-09-28

### Fixed

- **Large PDFs (conference proceedings volumes, scanned books) took seconds to open and spiked memory by gigabytes** — every open pushed the whole file through the Tauri IPC bridge into JS memory (a 260 MB volume meant a 260 MB response, a 260 MB JS buffer and a worker copy), and the keyword scan and the search indexer each read it again; the keyword scan additionally decoded the entire file into a JS string on the UI thread. Files over 20 MB are now streamed to pdf.js in 512 KB ranges on demand, so only the bytes needed for the pages you actually look at are read. Measured on a 736-page, 260 MB volume (same machine, same file): hand-over → first page **2.5 s → 0.9 s**, main-process peak **1.95 GB → 45 MB**, WebView peak **1.6 GB → ~0.65 GB**.
- Search-index writes are batched (40 pages per statement) — a 700-page volume previously issued ~700 separate inserts.
- A PDF handed to HYJI by file association could be dropped if the window remounted while the path was being read from the launch queue.

### Added

- **Multi-select in the sidebar** — Ctrl+click toggles papers, Shift+click selects a range. Right-click then acts on the whole selection (*Move N papers to…*, *Delete N papers*), the Delete key deletes it, Esc clears it, and dragging any selected paper onto a folder moves them all. *Export Selected…* accepts these selections too.
- **"Move to" shows the real folder tree** — nested folders are indented under guide lines (KIST ▸ RFP ▸ papers) and the current folder is marked, instead of a flat list.
- **Swipe gestures on paper rows** — drag a row left to reveal *Delete* (drag it all the way to go straight to the confirmation); drag right to advance the reading status (Surveyed → Fully Reviewed → Revisit Needed).
- **View → Reset Panel Sizes** restores the default sidebar and tracker widths; double-clicking a splitter resets that one panel.

## [2.6] - 2026-08-04

### Fixed

- **Papers got slower to open the longer HYJI ran — sometimes never finishing** — every tab open/switch/close left the parsed PDF (fonts, page structures, the whole file buffer) behind in pdf.js's worker memory. With a 60+ paper library the worker heap eventually filled up and new documents could hang forever. Documents are now released on every tab switch and close; the metadata- and keyword-scanning paths had the same leak (one document per scanned PDF) and were fixed too.
- **Opening a paper rendered the entire document up front** — every page (canvas + text layer + link layer, plus a second full decode per page for figure detection) was built immediately on open. Now only the pages around the viewport render, with one page of look-ahead as you scroll, and on long documents (40+ pages) far-off pages are released while reading so canvas memory stays bounded.
- **Figure detection now runs only when needed** — the extra per-page decode that locates bitmap figures (for dark-mode counter-invert and stem-darkening clipping) is skipped when PDF dark mode is off and stem darkening is inactive, roughly halving page render work in the default light-mode setup on high-DPI monitors.
- **Launch no longer re-reads keyword-less PDFs** — papers whose keyword auto-extraction had found nothing were re-read in full on every single launch; the "nothing found" result is now remembered per paper.
- A page whose first render was interrupted (e.g. by an immediate tab switch) could previously be skipped forever; renders now retry cleanly.

### Changed

- Full-text search indexing and keyword/metadata extraction moved to a **dedicated background PDF worker** — a first-run library index used to share the viewer's worker, so every page you tried to open queued behind the indexing of the whole library.
- A "Loading PDF…" indicator is shown while a document loads (previously just a blank gray area).

## [2.5] - 2026-07-21

### Fixed

- **"Request failed: error sending request" on Fetch metadata** — a momentary network/DNS drop failed the lookup instantly: the 2.4 retry only covered HTTP 429/503 responses, not connection-level failures. Those now retry too (up to 3 attempts, 1.5 s apart), and if all attempts fail the error dialog shows the underlying cause (DNS, timeout, …) instead of a bare "error sending request".
- **Dialogs taller than the window now scroll** — the shared modal (Preferences, Export, Import, Smart Paste, shortcuts) is capped to the viewport height with a pinned header and a scrollable body; previously a tall dialog (e.g. Preferences after the new sections) was simply cut off with no way to reach the bottom. The first-lookup notice got the same safety cap.

### Added

- **Windows system proxy support** for metadata lookups — requests now honor the proxy configured in Windows settings (previously only direct connections worked).

### Note

- The one-time "before the first online lookup" notice is per user profile, not per install — it does not reappear after reinstalling because consent is remembered in app data. Reset to Blank (Tools) clears it along with everything else.

## [2.4] - 2026-07-21

### Fixed

- **"Fetch metadata" failing with HTTP 429** — Crossref serves requests without a contact address from a shared *anonymous pool* that is intermittently rate-limited; since the v2.0 privacy cleanup removed the developer email from the request signature, lookups landed in that pool and could get 429 on the very first click. Three-part fix:
  - Transient 429/503 responses are now retried automatically (up to 3 attempts, honoring the server's `Retry-After`).
  - If Crossref still fails, HYJI scans the PDF for an arXiv ID and falls back to the arXiv API — previously the fallback was skipped whenever the DOI field was already filled.
  - Preferences → Network & privacy gains an **optional polite-pool email**: if you enter a contact address, it is appended to the request signature and Crossref serves you from a dedicated, generously-limited "polite pool". Strictly opt-in — leave it empty to stay anonymous (the default; nothing extra is sent). The first-lookup notice mentions this.
- The lookup `User-Agent` now reports the real app version automatically (was a hardcoded "2.x").

## [2.3] - 2026-07-21

### Added

- **Adjustable text stroke weight** — Preferences gains a **PDF text rendering** section with four levels: Off / Subtle / Standard / Strong. The stem-darkening pass introduced in 2.2 used one fixed strength; how heavy text should look is a matter of taste (and of the specific monitor), so now you pick. Changes apply instantly to the open PDF — flip through the options and keep what reads best. Default is Standard (the 2.2 behavior); high-DPI monitors (125%+ scale) remain unaffected as before.

## [2.2] - 2026-07-21

### Improved

- **Darker, Acrobat-like text on standard-DPI monitors** — pdf.js draws glyphs with plain grayscale antialiasing and no hinting, so on a 100%-scale monitor (e.g. an FHD portrait display) text rendered noticeably thinner and lighter than Adobe Acrobat's stem-darkened output. HYJI now applies a stem-darkening pass on such displays (the page is multiplied with itself, squaring the midtones): antialiased glyph edges get pulled darker and edge contrast increases, while white paper stays white. Photos and figures are automatically clipped out of the pass (using the same bitmap-region detection as dark mode) so their colors are untouched. High-DPI displays (≥150% scale) don't need it and are skipped. Tuned side-by-side against Acrobat on a 1080×1920 portrait monitor.

## [2.1] - 2026-07-20

### Fixed

- **Sharp PDF rendering when moving between monitors with different display scales** (e.g. a 125% main monitor → a 100% portrait monitor). Two layers of the bug were fixed:
  - Page canvases were cached per zoom level only, so after a monitor move the old bitmap was resampled to the new pixel ratio and every page turned blurry. The render cache now keys on zoom × `devicePixelRatio` and all pages re-render on a ratio change (text layer and highlight overlay rebuilt to match).
  - The ratio change itself was easy to miss: WebView2 can fire the resolution media-query event *before* `devicePixelRatio` reports the new value, and no further signal follows — the stale, blurry canvas then sticks (this is exactly what the first 2.1 build shipped with). Detection now uses three redundant signals (resolution media query, viewport resize, native Windows DPI-change event via Tauri) and re-reads the ratio several times after each until it settles. Verified on a 125% → 100% portrait-monitor move: canvas backing now matches the monitor 1:1 right after the move.
- **Focus Mode stays crisp on resize** — Focus Mode computed its fit-to-width scale once on entry; resizing the window (or moving it to a portrait/secondary monitor) afterwards stretched the existing canvas instead of re-rendering. The viewer now watches its own size while Focus Mode is active and re-renders at the exact new fit-width scale.

## [2.0] - 2026-07-20

### Added

- **Offline mode** — Preferences gains a **Network & privacy** section with an "Offline mode" switch. Turning it on grays out "Fetch metadata" and guarantees HYJI makes no network requests at all. The section also states HYJI's network policy in one paragraph: the only online feature is the user-initiated metadata lookup, which sends a paper's DOI/arXiv ID — nothing else — directly to `api.crossref.org` or `export.arxiv.org`.
- **First-lookup notice** — the first time you click "Fetch metadata", a one-time dialog explains exactly what will be sent and where, and that PDFs, notes, and your library never leave the computer. Confirm once and it never asks again; Cancel sends nothing.

### Changed

- **Versioning simplified** — release numbers move to a two-part scheme (see note above); this release is **2.0**. The Windows build/installer version is `2.0.0` (installers require three-part versions).
- **Cleaner request signature** — online lookups now identify the app by its GitHub repository URL only; the developer's personal email was removed from the `User-Agent`.

## [1.7] - 2026-07-20 *(git tag v1.0.7)*

### Fixed

- **Text-selection highlight visible again while dragging** — the previous whitespace-bleed mitigation (span marking by `scaleX` threshold) over-matched normal word spans, making drag selection nearly invisible in many PDFs. Selection suppression now applies only to whitespace-only spans: you see what you select, and the full-line flash from stretched space spans stays suppressed.

## [1.6] - 2026-07-20 *(git tag v1.0.6)*

### Added

- **Dark mode keeps figures natural** — photos and figures are no longer shown as negatives in PDF dark mode: HYJI locates every bitmap image on the page (via the render operator list) and counter-inverts exactly those regions, so text reads light-on-dark while figures keep their true colors.
- **Search covers your notes** — the library search overlay now also matches Summary, Differentiation, Questions, and Abstract text, not just titles/authors/venues.

### Fixed

- **File → Export Selected…** is now grayed out when nothing is selected (previously it opened an explanatory dialog).

## [1.5] - 2026-07-20 *(git tag v1.0.5)*

### Added

- **Fetch metadata online** — a "🌐 Fetch metadata (DOI / arXiv)" button in the tracker's metadata section looks the paper up on Crossref (falling back to the arXiv API). The DOI or arXiv ID is taken from the paper's DOI field or extracted automatically from the first pages of the PDF. A confirmation dialog shows exactly which fields would change (old value struck through) — untick anything you want to keep, then Apply. Fills title, authors, year, venue (normalized), type, publisher, pages, DOI, abstract, and link.
- Requests go directly from your machine with a polite `User-Agent` (no account, no proxy, no tracking); the feature simply does nothing when offline. This is a deliberate, narrow exception to the "no web scraping" non-goal — lookup only, never bulk downloading.

## [1.4] - 2026-07-20 *(git tag v1.0.4)*

### Added

- **Unified full-text search** — one Spotlight-style overlay searches paper titles/authors/venues *and the actual text of every PDF* (Korean and English; SQLite FTS5 trigram index, with a substring scan for 1–2 character queries). `Ctrl+Shift+F` opens it over the whole library; `Ctrl+F` opens the same overlay pre-scoped with a **"This document only"** checkbox, so in-document search is simply a filter, not a separate feature. Results show the matching page with a highlighted snippet — Enter or click jumps there, and the query carries into the classic in-page match navigator (▲▼) so the hit is highlighted on arrival.
- **Toolbar search box** — the toolbar now shows a persistent Search box; clicking or focusing it summons the overlay scoped to the open document. No retyping, no mode buttons.
- **Background indexing** — PDFs are indexed automatically a few seconds after launch and whenever new papers are imported; opening the document-scoped search indexes that paper on demand if needed. Tools → Rebuild Search Index… re-extracts everything from scratch.

### Changed

- `Ctrl+F` / Edit → Find in PDF now opens the unified overlay (document scope) instead of the small inline bar; the inline bar still appears for stepping through matches after a jump. The sidebar paper filter remains available via the ⌕ button in the PAPERS section.

## [1.3] - 2026-07-20 *(git tag v1.0.3)*

### Added

- **Underline & strikeout** — the selection context menu now offers Underline and Strikeout rows next to Highlight, in the same four colors. They render as clean lines in the viewer, survive printing, and export to PDF as standard `/Underline` and `/StrikeOut` annotations that other viewers understand.
- **Import annotations from other viewers** — Tools → Import Annotations from PDF… finds highlights, underlines, strikeouts, and sticky notes created in Adobe Acrobat (or any other viewer) and imports them into HYJI as native, editable annotations. Comments on highlights and sticky-note text become HYJI memos. After a confirmation, the originals are moved out of the PDF file so nothing displays twice — "Save annotations to PDF" writes everything back in standard form.

## [1.2] - 2026-07-20 *(git tag v1.0.2)*

### Added

- **PDF dark mode** — `Ctrl+D`, View → PDF Dark Mode, or the toolbar moon button inverts the rendered page for night reading (soft 92% inversion so whites don't glare). Highlight colors, text selection, and search matches keep their true colors over the darkened page. The setting persists across sessions.
- **Abstract in the tracker panel** — the abstract stored since v0.8 finally has a UI: an editable Abstract field in the metadata section.
- **DOI quick-open** — a `↗` button next to the DOI field opens the paper on doi.org in the system browser.
- **Backup on exit** — if auto-backup is enabled and the database changed since the last backup, HYJI takes one final backup as it closes (the interval timer alone could miss recent edits).

### Fixed

- **About dialog version** — now read from the app manifest at runtime; it was hardcoded and still showed "1.0.0" after updates.

## [1.1] - 2026-07-20 *(git tag v1.0.1)*

### Added

- **Multi-tab PDF viewing** — Open papers side by side in a browser-style tab strip: one tab per paper, `＋` to import, per-tab `✕`, middle-click close, `Ctrl+W` to close the active tab. Each tab remembers its own zoom level and reading position, and open tabs are restored on the next launch. Double-click the active tab title to rename the paper.
- **Single-instance app** — Opening a PDF from Explorer while HYJI is already running now opens it as a new tab in the existing window instead of launching a second window. Forwarded files are queued Rust-side, so nothing is lost even if the app is still starting up.
- **CJK / CID font rendering** — pdf.js CMap tables, standard fonts, and wasm image decoders are now bundled with the app. Korean/Japanese/Chinese PDFs (Adobe-Korea1, Identity-H CID fonts, etc.) render their text correctly instead of showing an empty layout skeleton.
- **Annotation interoperability** — "Save annotations to PDF" now writes real, standard `/Highlight` annotations (QuadPoints + Multiply-blend appearance streams; memo text stored as the annotation comment) instead of burning opaque rectangles. Highlights and memos made in HYJI are visible and editable in Adobe Acrobat and other viewers; highlights made in other viewers render in HYJI. Page rotation (`/Rotate 90/180/270`) and CropBox offsets are handled correctly.
- **RIS export** — The Export dialog gains an RIS (`.ris`) format alongside BibTeX/Word/CSV, with journal-name formatting (full / abbreviated). Author lists are recovered from the preserved raw BibTeX so `Last, First` names export as correct individual `AU` lines.
- **Print** — File → Print… and `Ctrl+P` print the open PDF (high-resolution render with highlights included), joining the existing toolbar button.
- **Startup layout preference** — Preferences gains a "Startup layout" section: Remember last layout / Full workspace / Viewer only. Viewer-only starts HYJI with all panels closed for people who use it purely as a PDF reader; panel visibility now persists across sessions.
- **Any-drive support** — PDFs on non-C: drives (D:, E:, USB sticks, network paths) now open and import correctly; the file-system permission scope previously covered only the user-profile folders.

### Fixed

- **Annotations not loading with hidden panels** — Highlights now load whenever a paper opens, even in Focus Mode or viewer-only layout (loading was previously tied to the tracker panel being visible).
- **Data loading tied to the sidebar** — Papers, projects, and keywords now load at app level; starting with a hidden sidebar no longer shows an empty Dashboard and empty tab strip.
- **Duplicate imports** — Importing or drag-dropping a PDF that is already in the library now activates the existing paper instead of creating a duplicate entry (which split notes/highlights across two records).
- **Duplicate menu handlers** — Edit → Delete Paper no longer shows two confirmation dialogs; `Ctrl+/` no longer opens two stacked shortcut modals; the dead Edit → Select Mode item was removed.
- **Menu items silently ignored while their panel was hidden** — Export All…, New Project, Find Paper, Keyword Graph (`Ctrl+G`), Expand Metadata (`Ctrl+M`) etc. now auto-show the panel they need instead of doing nothing.
- **Focus Mode dead-ends** — Closing the last tab (or returning to the Dashboard) while in Focus Mode no longer strands the app with all panels hidden and `Esc`/`Ctrl+L` unresponsive.
- **Deleting a project made its papers vanish** — Papers of a deleted project folder now immediately reappear under UNASSIGNED.
- **Stale search state across tabs** — The in-PDF search query and match count reset when switching tabs.
- **RIS field integrity** — Newlines inside abstracts no longer produce malformed RIS records.

## [1.0] - 2026-04-30 *(git tag v1.0.0)*

### Official Release

- All features from v0.1 through v0.8 are now production-ready
- New app icon with improved visibility at small sizes
- PDF internal reference click with return-to-position and extended flash animation (3.5s)
- Updated README with "Why HYJI?" section highlighting key differentiators

### Fixed

- **Highlight gaps at spaces** — Stored highlights now merge adjacent rects per line so word-gap spaces are filled, giving a clean continuous highlight instead of a striped appearance
- **Empty bullet lines visible in note editors** — Blank lines in Summary, Differentiation, and Questions no longer render as visible empty rows; the stored index is preserved so linked bullets remain correctly anchored

### Changed

- **File menu** — Removed "Preferences…" from File menu; now only accessible via Tools menu
- **Tools menu** — Added "Reset to Blank (Clear All Data)…" for wiping the database back to a blank state; Preferences moved to the very bottom of the menu

## [0.8] - 2026-04-29 *(git tag v0.1.7)*

### Added
- **Export dialog with citation styles** — File → Export Selected… / Export All… opens a dialog where you pick output format (LaTeX `.bib`, Word references `.txt`, CSV, or Copy to clipboard), citation style (IEEE / ACS / Nature / APA / MLA), starting number (or no numbers), and journal-name format (full / abbr with dots / abbr no dots). Live preview updates as you change options.
- **RIS import** — Smart Paste detects pasted RIS records (anything starting with `TY  -`); dragging a `.ris` file onto the window also opens Smart Paste pre-filled with the parsed entry. Maps TY/AU/TI/JO/PY/VL/IS/SP/EP/DO/PB/UR/KW/AB to HYJI fields.
- **Reference types** — `papers` table gains `ref_type`, `publisher`, `edition`, `chapter`, `pages`, `doi`, `abstract_text`. The tracker metadata panel now has a Type dropdown (Article / Conference / Book / Book chapter / Thesis / Misc) and shows Publisher/Edition/Chapter conditionally. BibTeX export emits the matching `@article` / `@inproceedings` / `@book` / `@inbook` / `@phdthesis` / `@misc` and includes Pages/DOI fields.
- **Venue/journal abbreviation mapping** — Replaced the inline 40-entry venue map with a 247-entry JSON dataset (`src/lib/venues.json`) covering ISO 4 / CASSI conventions. New `formatVenue(input, "full" | "abbr" | "abbr_nodots")` accepts any form (full, abbreviation, or short code) and returns the requested form. Imports normalize to the full name; exports format on the fly.
- **Focus Mode** — `Ctrl+L` (or View → Focus Mode) hides the sidebar and tracker panel and applies Fit Width on the PDF. Toggle off with `Ctrl+L` again or `Esc`. A small `Focus` pill in the toolbar exits as well. Manually re-opening either panel auto-deactivates focus.
- **Auto-backup** — File / Tools → Preferences… opens a settings dialog with auto-backup options: enable, folder, interval (5/10/30 min or 1 hour), only-on-change, keep last N. The Rust backend writes a `hyji_config.json` next to the database, runs a 60s ticker thread that copies the SQLite file to the backup folder when dirty + interval has elapsed, and rotates old backups.

### Changed
- **File menu restructure** — "Export Selection Mode" → "Selection Mode" (Ctrl+Shift+S); the three "Export All (.bib / Word / CSV)" items collapse into "Export Selected…" and "Export All…", both routed to the new export dialog. Added "Preferences…" above Exit (and a duplicate in Tools).
- **View menu** — Added "Focus Mode" (Ctrl+L) and "Expand Metadata" (Ctrl+M) entries to match what the keyboard shortcuts already supported.

## [0.7] - 2026-04-29 *(git tag v0.1.6)*

### Added
- **PDF file association — open PDFs directly from Windows Explorer** — Setting HYJI as the default `.pdf` handler now works as expected: double-clicking any PDF launches HYJI and auto-imports the file as an unassigned paper. Backend stashes the launch-time argv path in a `PendingOpenFile` state; the frontend invokes `take_pending_open_file` on mount, runs `extractPdfMeta` for the title, and creates the paper with `project_id = null` so it lands under the existing **Unassigned** section. Drag it into a project folder later when you're ready.

### Fixed
- **Sidebar/menu scrollbars were nearly invisible** — Bumped the global scrollbar from 6px / `--border` color to 8px / 40 % white (60 % on hover, 4 px radius). Affects the project tree, tracker panel, PDF viewer, and every popup menu.
- **Right-click "Move to" menu got cut off with many projects** — Both the project and paper context menus now apply `max-height: calc(100vh - 40px)` with `overflow-y: auto`, and a new `ClampedMenu` wrapper measures the menu after render and shifts it upward (and inward) so it never overflows the window edges. Mouse-wheel scrolling is contained to the menu (`overscroll-behavior: contain`).

## [0.6] - 2026-04-09 *(git tag v0.1.5)*

### Fixed
- **Keyword graph shakes while typing notes** — Editing any note field (Summary, Differentiation, Questions) triggered `updatePaper` → `fetchPapers`, which produced a new `papers` array reference. This caused `projectPaperIds` to rebuild a new `Set`, invalidating the `scopedKeywords` → `nodes` memo chain and restarting the D3 simulation on every keystroke. Fixed by deriving a stable string key from paper IDs only; the Set (and everything downstream) now only rebuilds when papers are actually added, removed, or moved — not when their content changes.

## [0.5] - 2026-04-09 *(git tag v0.1.4)*

### Added
- **Auto context menu on text selection** — Dragging to select text in the PDF now shows the highlight/memo/send menu automatically (80 ms after mouse release). Right-click still works as before.
- **Context menu viewport clamping** — Menu is repositioned so it never overflows the screen edge.
- **Selection cleared on menu dismiss** — Clicking outside the context menu now also clears the text selection, consistent with native PDF reader behavior.

### Fixed
- **Garbled keyword extraction from hyphenated PDF titles** — When a PDF's text layer encodes the title without word spaces or with line-break hyphens (e.g. "CORRE- SPONDENCE…"), `extractFromTitle` now joins hyphenated breaks before splitting and returns `[]` for any word longer than 18 chars, preventing word-fragment keywords like `corre`, `turefinetuning` from appearing in the graph.
- **First-page keyword scan rejects concatenated text** — Added `looksGarbled()` validation to the first-page "Keywords:" regex match: if extracted tokens contain obvious word concatenations (token > 18 chars, or token ends with a known multi-syllable suffix with a prefix), the batch is discarded and falls through to the title fallback.
- **Stopword list expanded** — Added `improves`, `improved`, `improving`, `minimal`, `minimum`, `maximum`, `better`, `best`, `good`, `simple`, `without` to reduce noise in title-based keyword extraction.

## [0.4] - 2026-04-08 *(git tag v0.1.3)*

### Fixed
- **XMP keyword extraction** — Keywords stored exclusively in XMP metadata (e.g. Oxford Academic / JCDE journals) were not extracted because pdfjs transfers (detaches) the raw `ArrayBuffer` to its worker thread on load, leaving the bytes empty for subsequent reads. Fixed by searching the raw PDF bytes for `<pdf:Keywords>` **before** passing them to pdfjs, and giving pdfjs a copy (`bytes.slice()`) so the original buffer remains intact.

## [0.3] - 2026-04-07 *(git tag v0.1.2)*

### Fixed
- **Keyword duplication on paper import** — Two React effects (`regenForPaper` in PdfViewer and `autoExtractForPapers` in KeywordGraph) fired concurrently on every paper open, causing a race condition that inserted the same keywords twice. Fixed by removing the redundant auto-regen from PdfViewer, switching all keyword inserts to `INSERT OR IGNORE`, and adding a `UNIQUE(paper_id, keyword)` index with a dedup migration to clean up existing duplicates.
- **Keyword graph nodes clumped after Regenerate Keywords** — After running Tools → Regenerate Keywords, D3 initialized fresh nodes at ~(0, 0) and `forceCenter` pulled them all to the canvas center before `forceManyBody` could push them apart. Fixed by pre-placing new nodes in a circle around the center before handing them to the force simulation.

### Added
- **Import PDF button in sidebar Projects header** — Two icon buttons now sit next to the "PROJECTS" label: a folder icon (📁+) for New Folder and a document icon (📄+) for Import PDF. Removes the need to use File menu or keyboard shortcut for the most common action.

### Removed
- Plain `+` button (New Blank Paper) from the Papers section header — superseded by the Import PDF button in the Projects header.

## [0.2] - 2026-04-06 *(git tag v0.1.1)*

### Improved
- Questions section color changed to more vivid violet (#7c3aed) for better readability against dark background
- All font sizes converted from px to rem units for consistent scaling across displays

### Added
- Text size options in View menu: Default / Large / X-Large
- About HYJI modal GitHub button now opens repository in browser
- Help → GitHub Repository menu item linked to repository

### Removed
- Text size keyboard shortcuts (Ctrl+Shift+. / Ctrl+Shift+,) removed to avoid conflicts

## [0.1] - 2026-04-06 *(git tag v0.1.0)*

### Added
- Three-panel resizable layout (sidebar, PDF viewer, tracker)
- Built-in PDF viewer with zoom, page navigation, text search, continuous scroll, Ctrl+Wheel zoom
- Multi-color text highlighting (yellow, green, blue, pink, orange) with SVG overlay rendering (no overlap artifacts)
- Margin memos on highlighted text — click icon to expand/edit
- Bidirectional PDF-to-notes linking (Send to Differentiation / Send to Questions); click 🔗 on linked bullet to jump back to exact PDF location with flash animation
- Structured research notes: Summary, Differentiation, Questions with contenteditable bullet editor (Enter/Shift+Enter/Backspace behavior)
- Collapsible metadata section with title, authors, year, venue, link, keywords (collapsed by default — notes first)
- Smart Paste: BibTeX, citation string, or arXiv ID auto-parsing with raw BibTeX preserved verbatim on export
- Venue name mapping: long conference names auto-shortened (e.g. CVPR, NeurIPS)
- Project folder tree with collapsible folders, drag-to-reorder, inline F2 rename
- Paper items shown inline under project folders; right-click project for subfolder, rename, delete, PDF folder settings
- Keyword graph in sidebar: D3 force-directed, auto-extracted from PDF metadata and title; click node to filter papers
- BibTeX export: individual "Copy BibTeX" button + batch .bib export via select mode
- JSON / CSV full database export
- Notion database export script generator (Python, notion-client)
- Save highlights to PDF as standard annotations (pdf-lib)
- Print support with highlights rendered (high-res 3x scale via iframe)
- Notion-style dashboard with recent papers, reading stats, and quick actions
- About HYJI dialog with app icon and version info
- Keyboard Shortcuts modal (Ctrl+/)
- Paper filters: by status (Surveyed / Fully Reviewed / Revisit Needed) and importance
- Paper sort: by order, date read, year, title, author, importance
- Paper search: Ctrl+Shift+F searches title, authors, venue, summary
- Auto-save: all changes written to SQLite immediately
- Dark theme with iOS-inspired clean aesthetic
- Auto-updater via GitHub Releases (checks on launch, one-click install)
- Windows .msi installer via Tauri bundler
- PDF drag-and-drop import with copy-into-project or link-from-location choice
- PDF metadata extraction from first page (title, authors, year, venue)
- Clickable hyperlinks in PDF (external URLs → system browser; internal refs → scroll + flash)
