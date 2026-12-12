# ClearStage

Free, simple presentation software for schools, churches and events.

## Installing

### Windows

1. Download `ClearStage-Windows.zip` from the Releases page on GitHub and unzip it.
2. **Double-click `Install ClearStage`.** That's it.

- It installs just for you, so it doesn't need admin rights or any other software.
- The first install downloads about 110 MB, so give it a couple of minutes.
- When it finishes, ClearStage opens by itself. From then on, start it from the **desktop shortcut** or the **Start menu**, like any other app.
- **You can delete the downloaded folder afterwards.** ClearStage installs into your own AppData folder and keeps everything there (see *Where ClearStage keeps things* below). The `source code` folder is only the app's code, for anyone curious; nothing you make is ever saved in it.
- **Updates are automatic.** ClearStage checks GitHub for new versions, downloads them in the background, and installs them when you close it (or press the green **Update** button). Settings → About & help → **Check for updates** checks straight away. Your playlists, library, media, workspaces, logos, themes and settings are all kept.
- **To uninstall:** Windows Settings → Apps → Installed apps → ClearStage → Uninstall. It asks whether to remove **the app only** (your playlists, library and media stay for next time) or **everything** ClearStage has put on the PC. If you choose everything, it offers to save a backup copy to your Desktop first. Your shared folder is never touched.
- **On another PC:** download and install it there too. To keep workspaces the same on both, set up sharing (see *Sharing between PCs*).

The first time, Windows may say "Windows protected your PC" because the installer isn't signed yet. Choose **More info**, then **Run anyway**.

If the install stops with an error, the message says why, and a log is saved in `%LOCALAPPDATA%\ClearStage\logs`.

### Mac (beta)

1. Download `ClearStage-Mac.dmg` from the Releases page on GitHub and open it.
2. Drag **ClearStage** into **Applications**, then open it from there.
3. The first time, the Mac says it can't check the app because it isn't signed by Apple yet. Click **Done**, go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.

- Shortcuts use **⌘** where Windows uses Ctrl: ⌘F to search, ⌘C and ⌘V to copy and paste, and so on.
- If the Mac asks whether ClearStage can find devices on your network or accept incoming connections, choose **Allow**. The phone remote and sharing between computers need it.
- When a new version is out, ClearStage tells you and opens the download page. Drag the new copy into Applications to replace the old one. Everything you've made is kept.
- PowerPoints come in as editable slides. Exact PowerPoint import needs Windows with PowerPoint installed.
- To uninstall, drag ClearStage from Applications to the Bin. Your data stays in `~/Library/Application Support/ClearStage` until you delete that folder.

## Everyday use

1. **Choose a workspace.** Each workspace (a hall, chapel or campus) has its own playlists, logo and output screen. The Library is shared between them. Add, rename or recolour workspaces from the home screen or Settings → Workspaces & logos.
2. **Drag files into the playlist.** You can drop PowerPoint, PDF, Word, photos, videos, music and SongSelect lyric files. Everything is *copied* into ClearStage, so files never go missing.
   - Drop files onto a **section header** to add them to that section.
   - Drag a **section header** to move the whole section: everything under it moves too.
   - Drop onto a **Library folder** to keep something for reuse (logos, the school song, title slides).
   - **Backgrounds:** the photos and looping videos that come with ClearStage are in **BACKGROUNDS › STOCK**, split into **PHOTOS** and **VIDEOS**. If any go missing, Settings → Backups & data → **Refresh stock backgrounds** puts them back.
   - **Between folders:** drag a presentation onto the top or bottom edge of a closed folder (a line shows where it will go) to put it there, outside any folder. The middle of a folder still puts it inside.
   - **Folders can go inside folders:** drag a folder onto another, or right-click a folder → **New folder inside** or **Move into**. They nest the same way in the Library folder in File Explorer.
   - **The Library folder in File Explorer** stays in step with ClearStage. Delete a folder there and it leaves ClearStage too: the folder, anything inside it and its items go to **Settings → Recycle bin** (and Windows' Recycle Bin), so you can bring it back. Items still used in a playlist stay in that playlist.
   - **Picking several Library items:** Shift-click picks everything between two items; Ctrl-click adds or removes one. Then drag them into the playlist or onto a folder, or right-click to add, move, copy or delete them together. (The playlist, slides and Recycle bin work the same way.)
3. **Click a slide to put it on screen.** Use the arrow keys, Page Up/Down, Space or a clicker to move through the slides. Moving on carries straight through to the next item in the playlist.
4. **Clear all** (F1) goes back to the workspace logo. **Fade to black** (B) is separate.

## Shortcuts worth knowing

| Key | What it does |
|---|---|
| → ↓ Space PgDn | Next slide |
| ← ↑ PgUp | Previous slide |
| F1 / F2 / F3 / F4 | Clear all / slide / media / audio |
| F5 | Logo |
| B or . | Fade to black |
| Ctrl F | Search everything, look up a Bible reference, run commands |
| Ctrl E | Edit the selected item |
| Ctrl + / Ctrl − / Ctrl 0 | Bigger / smaller / normal slide thumbnails |
| ? or F12 | Show every shortcut |
| Esc (on the output) | Close the output window |

You can change any shortcut in Settings → Keyboard shortcuts.

**The Ctrl F search box does a lot:**
- **Bible:** type a reference like `jn 3:16-18` or `ps 23 esv`. Enter adds the passage to the playlist; Shift+Enter adds it and puts it on screen.
- **Filters:** `song:`, `img:`, `video:`, `audio:` or `bible:` narrow the results.
- **Commands:** start with `>`. For example:
  - `> timer 5:00` or `> countdown 9:00am`
  - `> wheel Year 7, Year 8, Year 9`
  - `> text Please be seated`
  - `> web example.com`
  - `> test bars`

## Saving, deleting and the Recycle bin

- **Everything saves automatically.** There is no Save button.
- Deleting a playlist, library item, folder, template, theme or workspace asks first, then moves it to the **Recycle bin** (Settings → Recycle bin). Restore it any time in the next 30 days. Tick several items to restore or delete them together, or use **Empty Recycle bin**.
- A backup of all content is made every day (Settings → Backups & data).

## Videos and music

- **No output on?** The live preview still works like a real screen: videos play, wheels spin, games and clocks move, and sound comes out of this computer. Everything on the right can be used as normal.
- While a video or music is playing, a **transport** appears under the live preview: play/pause, back to start, ±10 seconds, a scrub bar with time left, volume, and **sound meters** that show whether sound is actually coming through ("🔊 Sound" / "No sound yet" / "🔇 Muted").
- Slide thumbnails show 🔊 when a video has sound (🔇 when it has none or is muted) and how long it runs. 🎬 marks a slide with a video on it.

## Selecting several things

- **Playlist:** click an item, then Shift+click (or Shift+↑/↓) for a range, or Ctrl+click to add one at a time. A bar appears with Combine, Copy and Remove.
- **Slides:** Ctrl+click or Shift+click thumbnails (a normal click still puts a slide live). Shift+←/→ extends the selection.
- Ctrl+C copy · Ctrl+X cut · Ctrl+V paste · Ctrl+D duplicate · Delete removes · Ctrl+A selects all.
- **Copies are always independent.** Changing a copy never changes the original. Use *Paste linked* (right-click → Edit) only if you want two places to share one item. Library items also go into playlists as independent copies.

## Dropping files in

- Several photos/videos dropped in at once become **one presentation** with a slide each.
- Drop onto an existing presentation (it lights up with **Add to "…"**) to add the slides to it. Drag a photo/video item, or slides from another presentation, onto a presentation to move them in.
- Drop on empty space to make a new presentation.
- Nothing loops unless you ask: use the loop button on the video/music controls, or right-click → Loop.

## Panels

Drag the dividers to resize the side panels. Drag one all the way to the edge to tuck that panel away into a small icon; click the icon to bring it back.

## Backups and sharing your setup

- Everything is backed up automatically (when ClearStage opens, every 30 minutes if something changed, and when it closes) into a **User Backups** folder that a factory reset never touches. Settings → Backups & data → **Restore** puts any backup back.
- **Change backup folder…** lets you keep backups on OneDrive for extra safety.
- **Export setup…** saves your themes, workspaces with logos, plugins, folders, templates and preferences to one file. Someone else uses **Import a setup…** to bring it in.

## Starting fresh

Settings → Backups & data → **Reset to factory settings** restarts ClearStage as if it was just installed. Nothing is deleted: your old content and settings go into a "Before reset" folder, and the same screen lets you **Restore** them.

## Playlists

- **Double-click** an item or section name to rename it.
- **Save as template** (⋯ menu) asks whether to keep the media or only the sections. If a template already has that name, you can replace it (the old one goes to the Recycle bin) or cancel. Manage or delete templates from *New from template → Manage templates…*.
- The **⋯** menu next to the playlist name has: new playlist, start from one of your templates, import a run sheet, save the current playlist as a template.
- **Run sheets:** paste the organiser's email, or drop their Word document onto the playlist name bar. Each line becomes a section header, and existing sections are moved into the same order.
- **Right-click a section header** to rename it, change its colour, add an operator note, or **link it to a folder**. A linked section updates itself when files are added to or removed from that folder (handy for weekly notices).
- **Right-click an item** to edit it, loop it, set auto-advance, save it to the Library, or re-import a PowerPoint the other way (Exact or Editable).

## PowerPoint

- **Exact** (the default) uses PowerPoint on this PC to copy every slide perfectly. The slides become pictures, so the text can't be edited.
- **Editable** turns the slides into ClearStage slides you can change. Complex layouts and animations may not survive.
- Old `.ppt` files and Keynote files need PowerPoint (or exporting from Keynote first).

## Adding things (＋ Add)

**Claude artifacts and web pages:** drop in an artifact you downloaded — HTML pages (.html), React components (.jsx / .tsx), Markdown (.md), Mermaid diagrams (.mmd), SVG, PNG or PDF. Pages show live on the output; Markdown becomes text slides. React and Mermaid pages need the internet the first time they show.

Files · song from SongSelect · paste lyrics · Bible reading · blank slides · section header · separator · countdown · website · app or window (live) · camera or capture card · **Add-ons → Wheel spinner**

- **Wheel spinner:** put it on screen, press **Spin** (or S, or use the phone). With "Remove each name after it's picked" turned on, the winner stays on screen until the next spin and is then removed. Use **Reset** to put everyone back.
- **Plugin backgrounds:** a wheel, name picker, clock or game starts with its usual look as a locked **Background** layer at the bottom of the slide. Click it in Layers to change its colour or moving glow, or delete it and give the slide your own colour, photo or video. Picking a slide photo or video removes it for you.
- **Live tools** (right-hand panel) grows to fit the controls of whatever is live, so nothing is cut off. If the panel runs out of room, it scrolls.

## Phone / iPad remote

Settings → Phone remote shows an address like `http://10.x.x.x:8765/`. Open it on a phone, iPad or another computer on the same network (on a phone or iPad, add it to the home screen). It arranges itself for each:
- **Phone:** Live and Next at the top, big Back and Next at the bottom, and tabs for Slides, Playlist, Library, Live and More.
- **iPad:** the playlist, Library, Live and More on the left; Live, Next and the slides on the right; Back and Next along the bottom.
- **Computer:** playlist and Library on the left, slides in the middle, and Live, Next, notes and controls on the right. Keys: → or Space for next, ← for back, B for black, L for logo.

Everything works the same in each:
- tap any slide to show it; long-press (or right-click) a slide to fix its words
- swipe the Live picture left or right to go forward or back; tap Next to go to the next slide
- see the notes for the slide and section that's showing
- Logo, Black and Clear (everything, or just the slide, video or music)
- play, pause, skip and drag through videos and songs; spin the wheel; play games
- search the Library and add or show songs and presentations
- show a quick message, a Bible reading or a test pattern; change workspace or computer
- a red dot on Live means something on screen has controls

If phones can't connect, allow ClearStage through Windows Firewall on this PC (private networks).

## Sharing between PCs

Settings → Shared workspaces → **Set up sharing** walks you through it: on the first PC it makes a shared folder (OneDrive is recommended), on the others you find that same folder, then you give each PC a name. Sharing a workspace from its right-click menu starts the same steps if sharing isn't set up yet. You can share single workspaces, and the whole Library with **Shared Library**. Each PC keeps its own copy and always plays from it, so a network drop never stops a show. If both PCs change the same item, the newest change wins and the older one is kept in a backups folder.

**Move one workspace:** right-click it → **Move location…** and choose **Only on this PC** or **Another folder…** (any OneDrive, SharePoint or network folder). Everything is copied and checked before it moves, and other PCs that have it follow it to the new folder by themselves if they can open it.

**Two ways to share:**

- **Team folder** (best for one team, like a school AV crew): Settings → Shared workspaces → **Make it a team folder…**, or choose **My team** when you set up sharing. Every PC that uses that folder gets every shared workspace automatically, with no invites. Share the folder once in OneDrive or SharePoint with everyone who should have it. A PC that can already see a team folder offers to join it when ClearStage opens. New workspaces have a **Share with the team** tick box. Leaving or declining one stops it coming back on that PC.
- **People I invite** (best for sharing with someone outside your team): use **Share with…** as below. They only get the workspaces you invite them to.

**Share with someone by email:** right-click a workspace → **Share with…** (or fill in **Share with** when you make a new one). Type their email, choose **Can edit** or **View only**, and press **Write email**. Outlook opens with the invite ready; press Send. ClearStage then shows that workspace's folder in File Explorer: right-click it → **Share** (OneDrive), paste their email and send. Only that one workspace's folder is shared, not everything. They open the OneDrive email, choose **Add shortcut to My files**, then click **Join workspace** in the invite.

**Manage access:** right-click a shared workspace → **Manage access…** to see every PC that has it, switch each between Can edit and View only, remove a PC, see invites waiting and cancel them, or invite someone else. View-only PCs get every change but never send theirs. A removed PC stops syncing and keeps its own copy. Who can open the folder itself is set in OneDrive, so remove people there too if they shouldn't see the files. The owner can hand ownership to another PC with **Make owner**. Workspaces shared before owners were recorded show **Make this PC the owner**.

**Seeing sync happen:** whenever ClearStage is syncing, a blue bar runs along the top of the window and a card in the bottom-right corner shows what it's doing, with a progress bar (which workspace, or how many files and MB are downloading). When it finishes, the card says what changed and fades away.

**Workspaces shared with you:** they appear under **Shared with you** on the home screen. Click one to add it, or the **×** to decline. An invite asks **Add workspace**, **Not now** or **Decline**. To leave one you've added, right-click it → **Leave this shared workspace…** (or the **Leave** button in Manage access). This PC keeps a copy, stops syncing and is taken off the access list. To take the folder out of your OneDrive too, right-click it there → **Remove shortcut**.

**Deleting a shared workspace:** if your PC shared it, **Delete workspace…** removes it from the shared folder and from every PC that has it (each of those PCs keeps a copy in its Recycle bin for 30 days). If it was shared with you, **Delete from this PC…** only removes it here. **Stop sharing everywhere** is different: it removes the shared copy but every PC keeps its own.

## If something goes wrong

- If ClearStage closes unexpectedly, reopen it. It goes straight back to the same slide, and videos and music carry on from where they were.
- Your content is kept in `%APPDATA%\ClearStage\Data` (Settings → Backups & data → Open folder).
- Logs are in `%APPDATA%\ClearStage\logs`.
- Report a problem or ask for a feature at https://github.com/JemIsaac/ClearStage/issues

## Where ClearStage keeps things

- **The app:** `%LOCALAPPDATA%\Programs\ClearStage` (like most apps that install just for you).
- **Your playlists, library, media and settings:** `%APPDATA%\ClearStage` (Settings → Backups & data → Open folder).
- **Shared workspaces:** the folder you choose in Settings → Shared workspaces, usually in OneDrive or SharePoint.
- **Library backups:** each PC keeps its own daily copy with its other ClearStage data (Settings → Backups & data → Open folder). Nothing goes in the shared folder.
- **Nothing is kept in the folder you downloaded,** so it's safe to delete.
- **To move where things are kept:** Settings → Backups & data → **Move…** copies this PC's data to the folder you pick, checks the copy, then uses it. Settings → Shared workspaces → **Move…** does the same for the shared folder, and other PCs follow it by themselves when they can reach the new place. The old folders are kept until you delete them.
