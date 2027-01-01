# Scribiq

A Windows 11 writing app for a family history book.
**Version 0.8.1**

### New in 0.8.1 (notes beside the text, moving text, copies)
- **Notes are beside the text**, in a **Notes** tab on the right that keeps up as you scroll. Click a number to see its note, or a note to see its place in the text. Press **Edit**, or double-click, to change one. Status, checks, synopsis and versions are in the **Details** tab. Printed notes are still at the end of each chapter.
- **Notes travel with their text into another chapter.** Cut text brings its notes; copied text gets copies of them. Sources, pages and comments are kept, and undo puts them back.
- **Fixed:** a note number at the very end of pasted text was lost, leaving its note "unused".
- **Copied text gets its own notes**, so no number is used twice in a chapter.
- **Import from ReTrail** recognises a title shortened with dots, and a web page kept as another type of source. A book or article with several entries in ReTrail comes in as one source, and its pages are offered when you cite it.
- **Check for copies** on the Sources screen lists sources that look like the same one twice. Choose which to keep, or say they are different. Notes stay linked.
- **Link notes to sources** uses a source you already have, rather than suggesting a second copy, and no longer mistakes a full note with a long title for a short one.

### New in 0.8.0 (every source from ReTrail)
- **Import from ReTrail** now brings in records as well as references: certificates, parish and chapel registers, census returns, newspapers, letters, wills, photographs and the rest. Needs the file from ReTrail 0.33.0 or later. The file from ReTrail 0.32.0 still works.
- A certificate you already have is matched by its event, date and people. Both versions are shown, with the short note, and you choose **Replace it** or **Keep Scribiq's**. Nothing is replaced unless you choose it.
- Records print ReTrail's wording, full and short, so both apps agree. You can type over it on the Sources screen; the next import keeps your change and asks if ReTrail's changes too. Empty the wording boxes to use Scribiq's own.
- If the same book or article is both a record and a reference in ReTrail, the second is pointed out and not ticked.
- A book kept as a record brings the page it was used for: it is filled in when you cite it, and you can type over it.
- Certificates, registers and census returns are listed by the people in them.

### New in 0.7.0 (sources from ReTrail, easier notes)
- **Sources › Import from ReTrail:** brings in the file made by ReTrail's **Save for Scribiq** button. Only references in ReTrail come across. If one looks like a source you already have, or has changed, both versions are shown and you choose **Replace it** or **Keep Scribiq's**. Importing again never adds a second copy, and nothing is ever deleted. A copy of the library is kept in Versions first.
- **Add note** opens straight on your sources, with the ones already used in the chapter at the top. Choose one, type the page, press Enter. It tells you whether the note will be full (first time in the chapter) or short (used before).
- **A bibliography at the end of each chapter**, after its notes. Export also offers one list at the back, both, or none.
- **Wording matched to your guide** (University of Queensland Library, "Chicago 18th edition notes and bibliography"), and to ReTrail where the guide is silent:
  - a book from before 1900 gives its place, not its publisher; an undated book says n.d.
  - a magazine is known by its date: *Sight and Sound*, February 2002
  - a web page with no author is listed by its title
  - newspapers keep "The", and give "p. 7", the database and the date you viewed it; the short note gives the paper and date; each article is in the bibliography (Settings can turn that off)
  - a new choice for a newspaper: **Letter to the editor**
  - a short title that is a quotation is kept whole
- Wording for certificates, registers, census, letters and archives is not changed.
- New box for published sources: **Database or online collection**.
- The book still opens in 0.6.5 if you need to go back.

### New in 0.6.5 (words in context)
- Voice › Whole book: **Preview in context** beside each repeated phrase, every row of "How John is named", and a **Look up a word or name** box. Each use is shown in its sentence, with **Open**, **Change this one** and **Change all**. A copy of each changed chapter is saved in Versions first. Chapter text only; notes are not changed.

### New in 0.6.4 (pass history, your own text, source check)
- Every Claude pass, Source check and check of your own text is saved in the book folder (passlog.json) when its reply is checked, with the date and time. Each change's accept or keep decision is saved as you make it.
- Changes you have not confirmed stay listed as **Not confirmed** under **Pass history** in the chapter's Voice panel, which also shows how many are waiting. You can continue a review or discard it. Merging a review keeps undecided changes as they were and says so in the history.
- **My own text** (in Copy for Claude): paste a paragraph or a whole chapter you wrote and compare it with the chapter change by change, then accept or keep each change. Keep note markers such as [N3] where the notes belong.
- Source check: the sources the chapter's notes already cite are sent to Claude and listed as acknowledged, so Claude does not ask for them again. Claims that already carry a note marker are not listed.
- Fixed: a paragraph with a quotation mark was shown as changed when nothing had changed.

### New in 0.6.3 (Chicago 18th audit)
- Notes and bibliography checked rule by rule against the 18th edition and corrected: title case (prepositions of five or more letters capitalised; hyphenated words), italic terms stay italic inside italic titles, journal dates by year, no page range for chapters in the bibliography, access dates only when a source has no date, and placed before the URL, web pages listed under the site's owner, no initial "The" in newspaper names, page ranges with an en dash and Chicago's abbreviation (172–73, 1103–4), no "p." before page numbers in published works, curly quotation marks, single quotation marks inside quoted titles, commas inside nested quotation marks, Chicago ellipses, editions as "2nd ed.", recipients' surnames in short notes for letters, census notes as "1851 census of England", and short titles that end at a natural break.
- Short notes for certificates, registers, census and probate records are built the same way every time (Settings can switch back to your own short titles).
- **Chicago 18th check** at the top of Sources › Source check: every note and bibliography entry in the book is checked, with one-click title case fixes. It is also in the export's Before you publish list.
- tests/ holds the checks against Chicago's own examples (42 pass) and page-range rules.

### New in 0.6.2
- **Several books:** click the book title at the top left (or **Settings › Switch book…**) to open another book or start a new one. Scribiq saves and backs up the open book first. The welcome screen lists recent books.

### Fixed in 0.6.1
- **Show in folder** now opens File Explorer at the exported file. Before, a book title with spaces sent Explorer to Documents instead.
- After an export, a box shows exactly where the file was saved, with **Open in Word**, **Show in folder** and **Copy the location**.

### New in 0.6.0 (Stage 6: family tree)
- **Family** (top bar): import the GEDCOM exported from webtrees. Scribiq keeps a copy in the book folder (family/tree.ged) and never changes your tree. **Update from webtrees** reads a new export; what you've ticked off is kept.
- **Missing from your tree:** your research checked against webtrees. Every birth, baptism, marriage, death, burial, census, probate and voyage record in your sources, and every dated life event in the book, is compared with the tree: people not in the tree, events not in the tree, dates that disagree, fuller dates or places to add, and sources not attached. **Copy for webtrees** gives the person, fact, date in webtrees form (23 JUN 1869), place and the citation. Tick each off when done.
- **Date checks:** book against tree, chapter against chapter, ages in the text, impossible dates in the tree, and places written more than one way.
- **People**, **Places** and **Timeline** (the main person and close family, with the chapter covering each year). **People in this chapter** in the chapter panel.
- **Undo and Redo** buttons in the toolbar. Ctrl+Z and Ctrl+Y now undo everything in the chapter, including notes, scene breaks, editorial notes and inference marks.

### New in 0.5.0 (Stage 5: the whole book)
- **Voice › Whole book** tab: the voice meter for every chapter (sentence length, long sentences, passive verbs, avoided phrases, US spelling, unhedged inference, paragraphs Claude revised that you haven't checked, which voice guide each chapter was revised under). Amber marks figures well above the book's typical figure. Click a chapter to see the sentences, with **Find**.
- **How John is named** across the book (from the style sheet row “Naming John Ellis Stewart”), and **phrases repeated** across chapters.
- **Audit the whole book with Claude:** copy the book in parts into one chat in your Claude project; Claude returns a checklist of voice drift, facts that disagree between chapters, repetition and inference stated as fact. Tick items off; **Find** jumps to the words. Nothing is changed in your chapters. The results say when they're out of date.
- **Out-of-date flags:** a small amber “v1” in the chapter list marks chapters revised under an older voice guide.
- **Export** (top bar) now offers **Draft for review**, **Finished book (Word)** and **Finished book (PDF)**. Finished: page size (Royal, Demy, B5, US trade, A4), font, text size, contents page, page numbers (roman for front matter), chapters on a right-hand page, a **Before you publish** checklist.

### New in 0.4.0 (Stage 4: voice and Claude)
- **Voice screen** (top bar): your rules, style sheet, phrases never to use, and **voice anchors** (select a passage you like in a chapter and press **Voice anchor**). Versioned: **Save as new version** keeps the old one.
- **Export Claude project pack:** three files for your Claude project (voice guide, chapter summaries, project instructions).
- **Claude** button (toolbar): choose **Flow pass**, **Human pass**, **AI check** or **Source check**, copy, paste into a new chat in your Claude project, paste the reply back.
- **Review screen:** every changed paragraph shown word by word, with checks for notes that went missing or moved, changed quotations, removed inference marking or hedging, new names or numbers not elsewhere in the chapter, US spelling and phrases you avoid. **Accept** or **Keep mine** for each; **Merge accepted changes** saves a copy of the chapter in Versions first. Unfinished reviews are kept (**Continue reviewing**).
- Accepted paragraphs are marked **revised by Claude** (a blue line in the margin) until a Human pass or until you press **Mark checked**. Each chapter shows which voice guide version it was last revised under.
- **Source check** pass lists claims needing a source without changing the text, and can add the list to the chapter's research notes.

### New in 0.3.0
- **New look:** navy and stone colours, the chapter on a white page, and drag handles to resize the chapter list and the details panel (double-click a handle to reset).
- **House style for sources:** "vol.", "p.", "pp.", "fol.", "no." always written the same way; GRO index references kept as quarter, year, volume and page; your own "always write it this way" rules (Settings). **Source check › Tidy all** applies them to existing sources.
- **New source like this:** copies a record's pattern for the next certificate or register entry.
- **Quicker linking:** several chapters per Claude request; Claude is shown your finished records as examples of your style; **Confirm repeat citations**; unfinished suggestions are saved (**Continue checking**); "Notes linked: X of Y".
- **Inference marking** (Ctrl+Alt+I): never printed; Scribiq checks the sentence carries a word such as *probably*, *perhaps* or *it seems*.
- **Transcriptions and scans** on each source, kept in the book folder (and so in every backup).
- **Quotation check:** every quotation is checked letter for letter against the transcription of the source cited for it.
- **Evidence notes** on each source: original or copy, firsthand or secondhand, how far you trust it, where and when you viewed it.

### Writing and safety (Stage 1)
- Chapters in a binder you can drag to reorder; numbers update by themselves
- Editor with headings, quotes, scene breaks and editorial notes (amber, never printed)
- Imports your Word draft: chapters, notes and editorial notes, with a check screen first
- Saves about a second after you stop typing (safe saving: no half-written files)
- Versions of every chapter, and of the source library; backups of the whole book to the QNAP every hour and on close
- Restore any version, any backup, anything in the Trash

### Sources (Stage 2)
- **One source library** for the whole book. Each source is entered once; every note points to it. Correct it once and every note updates.
- **17 source types** for family history: book, chapter, journal, newspaper, web page, dictionary/encyclopedia entry, thesis, archival record, birth/death/marriage record, census, parish register, passenger list, will/probate, letter, interview, photograph/map, and "other (typed by hand)".
- **Chicago Manual of Style, 18th edition**, built by one formatter: full note the first time a source is cited in a chapter, shortened note after that, never "ibid."; et al. rules for notes and bibliography; place of publication optional (off by default); commas inside quotation marks; dates as "23 June 1869" (or "June 23, 1869").
- **Link notes to sources** turns your draft's typed notes into linked citations:
  - **Ask Claude** (uses your Claude Pro plan): Scribiq writes a prompt for a chapter's notes, you paste it into your Claude project, then paste the reply back. The reply is checked strictly.
  - **Offline suggestions**: reads standard book, newspaper and record citations.
  - Either way, **every note is shown beside your draft** before you confirm it, with any words that would be lost highlighted in red. Nothing changes until you confirm.
- **Import from ReTrail** (see 0.7.0 above).
- **Import from Zotero** (CSL JSON, RIS or BibTeX), with duplicates detected.
- **Source check**: notes not linked, empty or unreferenced notes, sources never cited, details missing, possible duplicates, and the same archive or place spelled two ways (fixed in one click).
- **Word export with real endnotes**, numbered from 1 in each chapter and printed at the end of that chapter, plus a **bibliography**. (Open the file in Word. LibreOffice and Google Docs put all endnotes at the very end; use the "typed list" export option for those.)

Your book is **not** stored in this repository. It lives in the folder you choose on your PC.

---

## First-time setup

### 1. Put the code on GitHub
1. On GitHub, click **New repository**. Name it `scribiq`. Private is fine. Don't add a README. Click **Create repository**.
2. On the new page, click **uploading an existing file**.
3. Unzip `Scribiq-v0.4.0.zip` on your PC and open the `scribiq` folder inside it.
4. Select **everything** in that folder (Ctrl+A), including the `.github` folder, and drag it onto the GitHub page.
5. Wait until every file is listed, then click **Commit changes**.

### 2. Let GitHub build the installer
1. Click the **Actions** tab. A run called **Build Scribiq for Windows** starts by itself.
2. The first build takes about 15–20 minutes. A green tick means it worked.
3. Go back to the repository's main page. On the right, under **Releases**, click the newest **Scribiq** release.

### 3. Install
1. Download the file ending in **`_x64-setup.exe`**.
2. Double-click it. Windows will say **"Windows protected your PC"** because the app isn't signed with a paid certificate. Click **More info**, then **Run anyway**.
3. Scribiq appears in the Start menu.

### 4. Set up your book (inside Scribiq)
1. Choose **Start a new book**. Enter the title and your name.
2. **Where to keep the book:** a folder on this PC, e.g. Documents.
3. **Backup folder:** a folder on the QNAP.
4. Click **Import Word draft**, choose your .docx, read the check screen, then **Finish import**.

### 5. Link your notes to sources
1. Open a chapter. In the right-hand panel press **Link N notes to sources**.
2. Choose **Ask Claude to read the notes** → **Copy for Claude** → in Claude open your book's project, start a new chat, paste, send → copy Claude's whole reply → paste it into Scribiq → **Check the reply**.
3. Read each note beside your draft. **Confirm** the ones that are right; **Edit source** or fix the page number where needed; **Skip** anything to leave it as draft text for now.
4. Do one chapter at a time. A fresh Claude chat per chapter keeps within your Pro usage.

### Zotero
In Zotero select the items (or a collection), right-click › **Export Items…** › format **CSL JSON** › save. In Scribiq: **Sources › Import from Zotero**.

---

## Updating to a new version
1. Open the repository on GitHub and click **Add file › Upload files**.
2. Drag in everything from the new version's `scribiq` folder (it replaces the old files). **Commit changes**.
3. When the new release appears under **Releases**, download its `_x64-setup.exe` and run it. Your book is not touched.

## Where things are
| In your book folder | What's in it |
|---|---|
| `scribiq-book.json` | Title, chapter order, settings |
| `chapters` | One file per chapter (text and notes) |
| `sources.json` | The source library |
| `attachments` | Scans and photos attached to sources |
| `pending-links.json` | Unfinished “link notes” suggestions |
| `voice.json` | Your voice guide and its earlier versions |
| `pending-pass.json` | An unfinished Claude pass review |
| `snapshots` | Earlier versions of each chapter, and of the library (`_sources`) |
| `trash` | Deleted chapters (restorable) |
| `exports` | Word files you've exported |

Backups are ordinary folders named `Scribiq backup <date> <title>` in your backup folder. The newest 5 are always kept.

## Coming next
All six planned stages are built. Further ideas are added as they come up.
