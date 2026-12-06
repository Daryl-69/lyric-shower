<p align="center"><img src="docs/icon.png" width="128" alt="Lyric Shower icon"></p>

<h1 align="center">Lyric Shower</h1>

<p align="center">Lyrics that light up word by word, in time with whatever you're playing.<br>A see-through overlay for Windows and Mac, and a second screen on any iPad, phone or computer.</p>

<p align="center">
  <a href="https://lyric-shower.vercel.app"><img src="docs/install-qr.png" width="200" alt="QR code: scan to open lyric-shower.vercel.app"></a><br>
  <b>Scan to download</b> · or visit <a href="https://lyric-shower.vercel.app">lyric-shower.vercel.app</a>
</p>

---

Lyric Shower sits on your desktop and types out the lyrics of the song that's playing, word by word, with the words glowing as they're sung. Your apps cover it like a desktop widget, or you can have it float over everything; either way clicks pass straight through. It finds the song on its own:

- **Windows:** Apple Music, Spotify, YouTube Music in Chrome or Edge, or any app that shows up in the Windows volume flyout.
- **Mac:** Apple Music, Spotify, YouTube Music in any browser, or anything that shows in Control Center's Now Playing.
- **iPad, iPhone, Android or another computer:** shows whatever your Windows PC or Mac is playing, over your Wi-Fi.

## Install

From [lyric-shower.vercel.app](https://lyric-shower.vercel.app) (or [the latest release](https://github.com/Daryl-69/lyric-shower/releases/latest)), or scan the QR code above:

| Device | Download | First launch |
|---|---|---|
| **Windows** | `Lyric-Shower-Setup-x.y.z.exe` | The installer isn't code-signed, so SmartScreen may say it "protected your PC": click **More info › Run anyway**. Nothing else is needed. |
| **Mac** | `Lyric-Shower-x.y.z-universal.dmg` (Apple silicon and Intel) | Easiest: open **Terminal** and paste `curl -fsSL https://lyric-shower.vercel.app/install-mac \| bash`. It installs (or updates) the app with no security warning. With the DMG instead: drag it to Applications, open it once, click **Done**, then **System Settings › Privacy & Security › Open Anyway** (it isn't signed with a paid Apple Developer certificate). It lives in the menu bar. |
| **iPad, iPhone, Android** | Nothing to install | On your computer, open **Settings › Sharing & video › Show on another device** and scan the code it shows. |

### On an iPad or phone

Phones and tablets don't let apps see what other apps are playing, so they become a second screen for your computer instead:

1. On the Windows PC or Mac, open **Settings › Sharing & video › Show on another device** (also in the tray menu).
2. Scan the QR code with the iPad's camera. Both devices need to be on the same Wi-Fi.
3. The lyrics follow the song live. The play/pause and skip buttons control the computer, and each device keeps its own look.
4. Tap **Share › Add to Home Screen** to keep it as an app.

The link includes a private key, so others on your network can't see or control your music without it. Sharing stays off until you turn it on, and you can turn it off in **Settings › Sharing & video** or the tray menu. The first time, Windows may ask whether Lyric Shower may use the network: allow it on private networks.

## Settings

Click the three small lines under the clock (or **Settings…** in the tray menu). Settings opens in its own window, in the style of macOS System Settings: a sidebar of categories, a search field that finds any option, and every change shows live on the lyrics behind it. On Windows 11 and Mac the window is see-through liquid glass; older Windows gets a solid one.

## Looks

Pick one in **Settings › Lyrics** (or from the tray menu):

| Look | What it does |
|---|---|
| **Aura** | The whole screen takes the album's colours, the cover glows on the left, and lyrics scroll beside it. |
| **Lens** | One line at a time; each letter comes into focus as it's sung. |
| **Kinetic** | Huge bold type; each word springs up with a motion streak trailing below it. |
| **Stars** | Each line is traced as a constellation, with a comet drawing the line to the next star and shooting stars on big beats. |
| **Messages** | Each line arrives as a chat bubble under the clock; the sung word drops in big, and some lines arrive as shared Maps locations. |
| **Karaoke** | Big lines that fill with colour word by word, like a sing-along. |
| **Captions** | Two or three huge words at a time, the sung word in a colour block. |
| **Terminal** | Lines type out on a glowing command line. |
| **Pop** | Huge bold words spring in one by one, keywords in colour, a bar sweeping under the sung word. |
| **Cover** | The album cover on the left; serif lines come into focus letter by letter on the right. |

Everywhere, longer words and held notes get their own colour, taken from the song's cover (its corner of the colour wheel; every colour when there's no cover), and on Windows the edge of the screen glows with the music. Outside Aura the screen is laid out like a lock screen: date and clock at the top, music controls down the left (the cover with a ring showing how far into the song you are, previous, play/pause, next, and a volume slider for your speakers: drag it, click it, scroll over it or use the arrow keys).

You can also choose:

- **Background:** the album cover, plain black, or (on Windows) see-through over your desktop.
- **Clock:** 12 styles (bold, thin, serif, stacked, outline, neon, glass, liquid glass, flip, LED dots, analog, blood drip) and 11 colours. **Automatic** blends the cover's colours, or cycles through every colour when there's no cover.
- **Full screen:** on Windows the overlay becomes a normal full-screen window; on a Mac it’s the Mac’s own full screen, in a space of its own (the green button does it too). Press Esc to go back.
- **Float above other apps:** off by default, so your apps cover the lyrics like a desktop widget. Turn it on to keep them on top of everything. Full screen is always on top.

**On a Mac** the lyrics show in a window of their own instead of over the whole screen: move it, resize it, minimise it, or float it above your other apps. Closing it hides it; the menu-bar icon or Ctrl+Option+L brings it back. Full screen is the Mac's own, like any Mac app's. There's no edge glow or see-through background, and the background holds still while the lyrics play, so it stays light on the Mac (a see-through layer over the whole screen, redrawn 60 times a second, made a fanless MacBook overheat).
- **Timing:** nudge the lyrics earlier or later if a song is off.
- **Language:** English, Español, Português (Brasil), বাংলা and हिन्दी. It follows your computer, or pick one in **Settings › Language**. Lyrics always show in the language they're sung in, and Hindi and Bengali lyrics type out letter by letter without breaking.

On Windows the effects follow the sound itself (loudness and bass hits). The sound is only analysed on your PC, never recorded or sent anywhere. Elsewhere, effects follow the sung words.

### Save a lyric video

**Make a lyric video** (Settings › Sharing & video, or Ctrl+Alt+V) makes a 9:16 video for Reels, TikTok or Shorts. It picks the chorus, lets you choose 15 s, 30 s, 60 s or the whole song, and saves a silent 1080×1920 MP4 to your Videos folder. Add the song from the app's own music library, starting where Lyric Shower tells you, so the words line up.

Styles: **✦ AI**, **Pop**, **Captions**, **Chat** and **Cover**. In the AI style every line gets its own scene from what it's about: rain, embers, stars, hearts or falling cash, a big emoji when the line names something, and cuts that hit harder in the chorus. A built-in director plans the scenes instantly. If you set an Anthropic API key, Claude plans them from the meaning of each line instead; only the title, artist and lyric lines are sent, and each song is planned once:

```
setx ANTHROPIC_API_KEY "your-key"     (Windows; then restart Lyric Shower)
```

## Shortcuts

| Shortcut | Does |
|---|---|
| Ctrl+Alt+L | Show or hide the lyrics (or click the tray icon) |
| ← / → | Previous or next look, when Lyric Shower has the keyboard: full screen, the Settings window's looks, or another device |
| Ctrl+Alt+↑ / ↓ | Previous or next look, from anywhere (Ctrl+Alt+S also works) |
| Ctrl+Alt+B | Next background |
| Ctrl+Alt+G | Edge glow on or off (Windows) |
| Ctrl+Alt+F | Full screen on or off (Esc also leaves it; on a Mac, the green button and ⌃⌘F too) |
| Ctrl+Alt+V | Save a lyric video file |
| Ctrl+Alt+← / → | Lyrics 0.25 s earlier or later |

On a Mac, Ctrl+Alt is Control+Option.

## Known limits

- **Apple Music for Windows reports the position in whole seconds.** Lyric Shower works out where in each second the song really is, so timing is within half a second from the start of a song and within a few hundredths after about half a minute.
- **Some players don't share the song position at all** (older versions of Apple Music for Windows). Lyric Shower then times songs itself from the moment each one starts. If you start it halfway through a song, nudge the timing with Ctrl+Alt+← / →; the next song lines up on its own.
- Lyrics show only for songs that [LRCLIB](https://lrclib.net) has with timings.
- On a Mac, a browser-downloaded copy asks for **Open Anyway** once, because the app isn't notarized by Apple (that needs a paid developer account). The Terminal install above skips it.
- The overlay covers the main monitor only.

## For developers

```
npm install
pip install -r requirements.txt   # Windows only: the media-session helper
npm start                         # run from source
npm test                          # lyric parsing, chorus finder and scene planner
```

Open `index.html` through any local server (for example `python -m http.server`, then `http://localhost:8000/?style=constellation&t=33`) to preview the looks with a demo song. The demo song is the app's own (no lyrics fetched); add `&real` to test real LRCLIB word timings instead. Add `&pause` to freeze it, or `&bg=black`.

**Website:** `site/` is the page at lyric-shower.vercel.app; `vercel.json` serves it at `/` and points `/download/windows` and `/download/mac` at the current release. Deploy with `vercel deploy --prod`. After a new release, update the two download links in `vercel.json`.

**Mac test drive:** the [Mac test drive](.github/workflows/mac-test-drive.yml) workflow installs the app on one of GitHub's Macs with the Terminal command, plays a song in Chrome and runs [a guided tour](.github/mac-tour.js) of every look, Settings and sharing. It publishes a screen recording, a screenshot of each step, what each scene costs (smoothness, CPU, energy, memory, measured with the recording off), memory over 10 minutes of playing, and whether quitting leaves any error behind, to the `mac-test-drive` pre-release. Run it from the Actions tab.

**Releases:** push a tag like `v1.0.1`. The [Build apps](.github/workflows/build.yml) workflow builds the Windows installer (bundling `now.py` with PyInstaller) and the Mac app on GitHub's machines and attaches both to the release. To build locally: `npm run dist:win` (needs `build/helper/now.exe`, see the workflow) or `npm run dist:mac` (on a Mac).

**How it works:**
- `now.py` (Windows) and `now-mac.js` (Mac) report what's playing. On a Mac that's the system's Now Playing, read through [mediaremote-adapter](https://github.com/ungive/mediaremote-adapter) (BSD-3), which the build compiles and bundles.
- `main.js` runs the see-through window, the tray menu, the Settings window and the sharing server for other devices.
- `settings.html` / `settings.js` draw the Settings window; `i18n.js` holds the interface in every language.
- `lyrics.js` finds timed lyrics on LRCLIB.
- `renderer.js` lights the words, listens for the beat and takes colours from the cover.
- `stars.js` draws the Stars look, and `reel.js` draws Pop, Cover and the videos.

Lyrics come from [LRCLIB](https://lrclib.net), a free public lyrics library. Fonts: Inter Tight and Instrument Serif (SIL Open Font License).
