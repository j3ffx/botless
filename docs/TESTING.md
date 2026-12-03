# Manual test plan

The extension can only be fully tested in a **real Chrome** with the unpacked build loaded. Automated tests
(`npm test`) cover the pure logic. Selectors and flows need YouTube itself.

Rerun the relevant steps after any change to the bridge, the content script or the selectors. Last full manual
pass: 2026-09-29 (Chrome, signed in to YouTube); the welcome page (step 1) came later and is covered by the live
test below.

## Setup

```bash
npm install && npm run build
```

1. `chrome://extensions` → **Developer mode** → **Load unpacked** → `dist/`.
2. Pin the Botless icon (puzzle-piece menu).
3. After **every** rebuild: click ↻ on Botless, then **refresh YouTube tabs**. Tabs left open keep running the
   old, disconnected copy. It now shuts itself down quietly (see `alive()` in `src/content/index.ts`), but it
   does nothing until the tab is refreshed.

## Known test videos

These are real videos, checked on 2026-09-28 and again on 2026-12-03. They can disappear or change labels over
time.

| ID | Channel | What it's for |
|---|---|---|
| `ZneqyXsgpO4` | We R Cinephiles (`UCZy_1WNgqZXMqrYeKoX-n1A`) | Has YouTube's **"Made with AI"** label. It's a Short, so it also plays at `/watch`. |
| `TCp_fT90F5s` | We R Cinephiles | A Short of that channel with **no** label. Shows why one label alone must not mean "Probably AI". |
| `6bOklwBi8Ek` | Serene Video AI (`UCvijdyFm0MaUpuayV-OIfyg`) | A regular video with the label **and** YouTube's own "AI" badge under the player (since May 2026). Botless reads the description section, not that badge. |
| `LKQMw1WGL78` | KEEMOKAZI (`UCMOLiZpKXp-w5CNfqJObQUw`) | **Auto-dubbed** only. Must **not** count as AI. |
| `JsBZOcqZerk`, `NIk_0AW5hFU`, `J1WoNuemKOg` | Veritasium (`UCHnyfMqiRRG1u-2MsSQLbXA`) | Ordinary, unlabeled videos. Handy for "mark as AI" tests. |

Search `We R Cinephiles` for a "Latest Shorts from X" shelf. Their Shorts tab is `/@WeRCinephiles/shorts`.

## Steps

1. **Welcome page.** On a first install (not on reload or update), a "Botless is ready" tab opens. Its
   **Open Settings** button opens Settings. Remove and re-add the extension to see it again.
2. **First look.** The popup shows "0 likely-AI videos flagged today" and "Open a YouTube video…".
3. **Official label.** Open `watch?v=ZneqyXsgpO4`. The description has "How this was made → Made with AI".
   Expect a **Probably AI** pill next to the channel name: this video carries the label. The popup shows the
   *channel's* verdict, **Inconclusive**, with the reason "1 of 1 video… need 2+ videos". The channel turns
   **Probably AI** (and its other videos' tiles get red badges) after a second labeled video, or right away if
   Settings → minimum videos is set to 1.
4. **Auto-dubbed.** `watch?v=LKQMw1WGL78` must get no AI verdict.
5. **Manual mark.** Popup → Mark as AI on a known channel. Its tiles get red badges in search, on home and
   in the sidebar, without a reload. Mark as human and Clear also update live.
6. **Actions.** Settings → Probably AI → Fade, then Hide completely. Hidden tiles collapse, with no gaps
   in the grid.
7. **Auto-skip and Undo.** Turn auto-skip on and open a video from a channel marked AI. The video pauses, a
   toast counts down, then it moves on. Undo keeps the video, and it isn't re-skipped in that tab.
   *Next video*: use a throwaway playlist,
   `https://www.youtube.com/watch_videos?video_ids=ZneqyXsgpO4,JsBZOcqZerk,NIk_0AW5hFU`. It should skip to
   item 2. YouTube's own "next" shortcut is **Shift+N**. If there's no next video, it goes back.
8. **Shorts.**
   a. `/shorts/ZneqyXsgpO4` shows the pill in the channel bar.
   b. Swiping away removes it, and swiping back restores it.
   c. Auto-skip moves to the next Short (Undo works).
   d. In search, the "Latest Shorts from We R Cinephiles" shelf is badged, and so is `/@WeRCinephiles/shorts`.
9. **Popup and Settings.** The counter increments once per video. The on/off switch removes and restores
   everything. Marked channels are listed with Remove. The human → "Subtle green badge" option works.
   Export → Clear observations → Import restores observations. Out-of-range numbers get clamped.
10. **Themes.** YouTube light and dark (profile → Appearance): badge, pill and toast are all readable.
11. **Performance.** Scroll home fast for about 30 s. No stutter, and no badge stays stuck on a recycled tile.
12. **Privacy.** `chrome://extensions` → Botless → Details → *service worker* → Network tab. It stays
    empty (the SW never fetches). With **Active mode** off, the YouTube tab also shows no Botless requests.

### Active mode (background checks)

- The popup has exactly **two switches**: Botless, and Active mode.
- With Active mode on, search `ai generated short film` and wait. The popup's "N of 150 checks today" rises by
  about 1 every 3 s, and badges appear without opening videos, from the top of the screen down. Channel-less
  Shorts get badged too.
- DevTools → Network, filter `youtubei/v1/next`: Botless's checks are the ones with `fields=` in their URL.
  Each answer is a few KB, and most requests carry a `playlistId` starting with `UU` (the channel's uploads).
  A labeled channel turns *Probably AI* after two of them. Nothing goes to `feeds/videos.xml` any more.
- `youtube.com/feed/history` shows none of the checked videos (requests are sent without cookies).
- Turning Active mode off stops the counter.

## Automated part, on live YouTube

`npm run live-test -- --release X.Y.Z` (or a folder, default `dist/`) runs steps 1, 3, 4, the badges of step 5,
Active mode and "Botless off" in Chrome for Testing, signed out, in about 3 minutes. It doesn't replace this
plan: nothing signed in, no auto-skip, Shorts player, themes or scrolling feel.

## Quicker checks without installing

See `CLAUDE.md` → *Verifying changes without installing the extension* (live harness, popup and options
previews).
