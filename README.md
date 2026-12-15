# ClearStage

Free, simple presentation software for Windows and Mac, made for schools, churches and events.

ClearStage puts slides, songs, Bible readings, photos, videos and music on a second screen, with a tidy screen for the person running it. Drag files in, click a slide, and it's on screen.

It's free and always will be.

## Download

| Windows | Mac (beta) |
|:---:|:---:|
| **[⬇ Download for Windows](../../releases/latest/download/ClearStage-Windows.zip)** | **[⬇ Download for Mac](../../releases/latest/download/ClearStage-Mac.dmg)** |
| Windows 10 or 11 | macOS 11 or later, Apple silicon and Intel |
| Unzip, then double-click **Install ClearStage** | Open it, drag ClearStage into **Applications** |

See [Install](#install) for details, or [all releases](../../releases).

![ClearStage running a service: clicking slides puts them live, then Black, Logo and Clear all](docs/screenshots/demo.gif)

## Screenshots

![The main screen: playlist on the left, slides in the middle, live preview and clear buttons on the right](docs/screenshots/main.png)

| Slide editor | Library |
|---|---|
| ![Editing a song in the slide editor](docs/screenshots/editor.png) | ![A Library folder shown as a grid of items](docs/screenshots/library.png) |

**Phone remote**

<img src="docs/screenshots/remote-demo.gif" alt="Running the show from a phone: Next, tapping a slide, the playlist and Black" width="250"> <img src="docs/screenshots/remote.png" alt="Phone remote showing the live slide, next slide and slide grid" width="250"> <img src="docs/screenshots/remote-playlist.png" alt="Phone remote showing the playlist" width="250">

## Features

- **Drag and drop:** PowerPoint, PDF, Word, photos, videos, music and SongSelect lyric files
- **Playlists** with sections, so a whole event runs top to bottom
- **Library** of things you reuse (logos, title slides, songs), kept as real folders you can also manage in File Explorer
- **Clear layers:** clear slides, media or audio on their own, show a logo, or fade to black
- **Bible readings:** KJV, BSB, WEB and many other free translations with no key needed; ESV, NIV and others with your own free API key
- **Phone remote:** run the show from any phone on the same Wi-Fi
- **Workspaces:** separate playlists, logo and output screen for each room or campus
- **Shared workspaces:** two or more PCs share playlists and the Library through OneDrive or a network drive
- **Built-in backgrounds:** 25 calm looping videos, each with a matching still, plus plain colours for song lyrics, themes, and classroom games such as a spinning wheel
- **Automatic updates** from this GitHub page

## Install

### Windows

1. Download **[ClearStage-Windows.zip](../../releases/latest/download/ClearStage-Windows.zip)**.
2. Unzip it and double-click **`Install ClearStage`**.

It installs just for you, so it doesn't need admin rights. The first install downloads the app runtime (about 110 MB). After that, ClearStage updates itself: new versions download in the background and install when you close it.

The downloaded folder can be deleted afterwards. ClearStage keeps the app and all your data in your own AppData folders, never in the download. The `source code` folder in the zip is just the code.

Windows may say "Windows protected your PC" the first time, because the installer isn't signed yet. Choose **More info → Run anyway**.

### Mac (beta)

1. Download **[ClearStage-Mac.dmg](../../releases/latest/download/ClearStage-Mac.dmg)** and open it.
2. Drag **ClearStage** into **Applications**.
3. Open ClearStage from Applications. The Mac says it can't check the app, because it isn't signed by Apple yet. Click **Done**, then go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**. You only do this once.

When a new version is out, ClearStage tells you and opens the download. Drag the new copy into Applications to replace the old one; your playlists and settings are kept.

The Mac version is new, so please [report anything that doesn't work](../../issues). For now it doesn't have exact PowerPoint import (PowerPoints come in as editable slides).

See [How to use ClearStage](How%20to%20use%20ClearStage.md) for the full guide.

## Requirements

- Windows 10 or 11 (64-bit), or macOS 11 or later (beta)
- A second screen or projector for the output (it also runs on one screen for practice)

## For developers

ClearStage is an [Electron](https://www.electronjs.org/) app with no build step. Everything is in `app/`.

To try your changes as a real install, double-click `Install ClearStage.bat` in this folder: it installs whatever is in `app/` over the installed copy (your data is kept). To run it straight from the code instead:

```
cd app
npm install
npm start
```

### Making a release

Raise `version` in `app/package.json` and push to `main`. The **Release** GitHub Action then builds `ClearStage-<version>.zip` and `latest.json` (with `tools/make-release.js`) and publishes them as release `v<version>`, with a copy named `ClearStage-Windows.zip`. A second job builds the Mac app on a macOS runner and attaches `ClearStage-Mac.dmg`.

Every installed copy reads `latest.json` from the newest release, downloads the zip, checks it against the SHA-256 in `latest.json`, and installs it when ClearStage closes. The repository it checks is `updateRepo` in `app/package.json`.

## Licence

ClearStage is free software under the [GNU General Public License v3.0](LICENSE). You can use, share and change it, but anything you share that's based on it must also be free and open under the same licence.

ClearStage isn't affiliated with or endorsed by any other presentation software maker. Song lyrics and Bible translations you add are covered by their own licences (for example CCLI for church songs).
