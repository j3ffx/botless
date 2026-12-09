# Roadmap, decisions and open ideas

Read this before proposing features: several obvious ideas have already been tried, and some were
rejected on purpose.

Botless is [on the Chrome Web Store](https://chromewebstore.google.com/detail/botless-for-youtube/dcjchknlcighdakohbpgnmmhfpibnjne).
Updates go through `CLAUDE.md` → CI and releases.

## Decisions (with the reason, so they aren't re-litigated)

| Date | Decision | Why |
|---|---|---|
| 2026-09-28 | Judge the **channel**. A video that itself carries YouTube's AI label is also AI on its own tile or page, but that doesn't change the channel verdict. | Spec: channel verdicts. The per-video rule was added because AI Shorts polluted feeds while their channels were still unjudged. |
| 2026-09-28 | Auto-dubbed videos (`answer/15569972`) never count as AI. | They share the "How this was made" section. Counting them would flag many ordinary channels (4 of 5 in one sample). |
| 2026-09-28 | Match the label by help-article ID first, text second. | Language independent. Verified with a non-English YouTube UI. |
| 2026-09-28 | Don't use the YouTube Data API. | Needs a key, network and permissions. The page already has the label (`docs/YOUTUBE-DOM.md` §4). |
| 2026-09-28 | Background checks go to youtube.com only, **without cookies**, 3 s apart (fixed), with a daily limit (setting, default 150). | Cookieless requests can't touch the account or history. Request *rate* is what bot detection reacts to, so the spacing isn't user-tunable. 150 is a cautious guess: YouTube publishes no limit. |
| 2026-09-28 | One labeled video never makes a channel "Probably AI" (needs 2 of 2 by default). Checks confirm a first label with one more of the channel's videos. | The newest We R Cinephiles Short had no label although others did. Measured on 2026-12-03 ([survey](SURVEY.md)): of 20 channels with a labeled video, 17 had the label on their newest other upload and 3 on none of five. |
| 2026-09-29 | The popup has **at most 2 switches**: Botless on/off, and **Active mode**. Finer options live in Settings. | Keeps the popup simple: one switch for "on", one for "may talk to YouTube". |
| 2026-09-29 | The second switch is named **"Active mode"**, off by default. Off = fully local, no requests of its own. | Clearer than the earlier "Connect to YouTube". Off by default for privacy. |
| 2026-09-29 | **Removed** "Don't recommend channel" / "Not interested" (acting through YouTube's ⋮ menu, with buttons and an auto mode). | It acted regardless of the display mode and wasn't reliable in real use. "Hide completely" covers the need. **Don't reintroduce actions on the user's YouTube account without discussing it first.** Research kept in `docs/YOUTUBE-DOM.md` §6. |
| 2026-09-29 | Commits follow **Conventional Commits**, enforced by a git hook and CI. | Readable history, and release notes can be generated from it. |
| 2026-09-29 | Releases are **tag-driven** (`npm version` + `git push --follow-tags`), not release-please. | Works with direct pushes to `main`, and needs no extra repo settings (release-please needs Actions allowed to open PRs). |
| 2026-09-29 | CI tooling is **zero-dependency Node scripts** (zip, commit lint, notes). The only new dev dependencies are `puppeteer-core` (smoke test) and `oxc-parser` (invariant tests). | Fewer packages to audit for a privacy-focused extension. |
| 2026-09-29 | **TypeScript 7** (native compiler) for type checking. `tests/invariants.test.ts` parses with `oxc-parser`, not TypeScript's API. | TS 7 is ~7x faster here and only ships an `unstable/` API. oxc outputs standard ESTree, so the tests don't depend on TypeScript internals. |
| 2026-09-29 | The smoke test runs in **Chrome for Testing**, fully offline: requests from the YouTube tab, the popup and Settings are intercepted, and it fails on any request while Active mode is off or on any page loading something from outside the extension. The service worker has no network code at all, which the static checks enforce (tests/invariants.test.ts, scripts/check-dist.mjs). | Branded Chrome ignores `--load-extension` since v137. Offline keeps CI deterministic and never touches real YouTube. |
| 2026-09-30 | The phase 2 **vote controls are hidden** from the popup and Settings. The hooks stay in the code. | Phase 2 has no spec: the store listing shouldn't promise a feature that may never ship. |
| 2026-09-30 | The icon stays the **split circle** (half red "AI", half white ring "human"), resized to the store's 96 px artwork. | Picked from four designs (also a crossed-out bot, a shield and a "B" monogram). |
| 2026-10-01 | Releases are tested on **live YouTube** by hand (`npm run live-test`), never in CI. | The offline smoke test can't see YouTube itself; the live test found real bugs it missed. In CI, it would hit YouTube from shared IPs on every push. |
| 2026-10-01 | The project site loads **nothing from other sites**; the demo video only loads when clicked, from `youtube-nocookie.com`. | Same privacy stance as the extension. |
| 2026-10-05 | A **welcome page** opens once, on first install. Static HTML, no script. | Verdicts need a few watched videos, so a new user saw nothing happen and could think Botless was broken. Google also ranks listings partly on onboarding. |
| 2026-10-05 | Store uploads run from a **workflow with no stored key** (`store.yml`: GitHub's OIDC token for a short-lived Google token). | Nothing to leak, and Google only accepts tokens from that workflow on `main`. |
| 2026-12-03 | Botless also goes on **Edge Add-ons**, with the same zip, uploaded by a manual workflow (`edge.yml`) that stores an **API key** as a repository secret. | Another store at no code cost: the smoke test passes in Edge, checked weekly. Edge has no keyless sign-in, so this is the one stored key; it only reaches the upload step, and `status` tracks its expiry. Details in `docs/EDGE.md`. |
| 2026-12-03 | Background checks use **one request**: YouTube's `next`, asked for only the fields a check reads, together with the channel's **uploads playlist**. The channel RSS feed is no longer used. | 2–8 KB per check instead of 330–560 KB. The uploads come with the first answer, so confirming a label takes 2 requests instead of 3, and no longer depends on the feed, which was often down (it left channels *Inconclusive*). One endpoint is also simpler to explain in the privacy policy. Details in `docs/YOUTUBE-DOM.md` §5. |
| 2026-12-03 | Tiles on screen are checked in **reading order**. | A check takes 3 seconds, so the order is what users see. They used to be checked from the bottom of the screen upwards. |
| 2026-12-03 | Still **no verdict from keywords** (titles, hashtags or descriptions that say "AI"), and no bundled list of channels. | Measured ([survey](SURVEY.md)): in 255 everyday videos, the 4 that said so in text already carried the label; in searches about AI, the unlabeled ones that said so were split between AI videos and people reviewing AI tools. The public channel lists are keyed by handle, under licenses that don't fit GPL, or unreviewed. |
| 2026-12-03 | The prevalence of the label is **measured, by a script** (`npm run survey`), and the results are kept in `docs/SURVEY.md`. | "Is there more AI than before?" needs a baseline taken the same way each time. Manual only, like the live test: it talks to youtube.com. |
| 2026-12-09 | Still **no verdict from a community list**, from what a channel says about itself, from viewers' comments or from upload patterns. | Measured on 190 channels of the largest list and 230 channels made by people ([survey](SURVEY.md)). YouTube already labels 70% of the list. The list names 3% of the human channels, mostly people who teach AI tools, and about a third of its channels that never carry the label look like ordinary ones. Text rules find 6 to 10 of 45 unlabeled list channels and accuse 6 to 33 of 66 people who teach AI. Its license (CC BY-NC) doesn't fit GPL either. |
| 2026-12-09 | The default labeled share for **Probably AI** is **65%** (two videos of three), down from 90%. Settings saved with the old default move to the new one; a share chosen afterwards is kept. | Measured ([survey](SURVEY.md)): 19 of 148 channels of a community list had the label on two of three videos and stayed Inconclusive. Of 210 channels made by people, none sat between one labeled video and all of them. One label alone still never makes a channel "Probably AI". |
| 2026-12-09 | Background checks ask for a **third video** when the first two disagree (one labeled, one not), and never for more. They only do when two of three is enough for the share in Settings. | Checks stopped at two videos, so the 65% default changed little in Active mode. Replayed on the 133 list channels with three videos read ([survey](SURVEY.md)): 71 reach Probably AI instead of 64, for 5% more requests. Nothing changes for channels made by people, whose first video has no label. |

## Open items

- **Phase 2 is unspecified.** It's expected to add community votes. Agree on a spec before building it.
  What's already in place:
  - `computeVerdict` accepts `votes` and applies `minVotes` / `voteWeight` (settings, with defaults), covered
    by tests. `ChannelRecord.votes` exists in the storage schema.
  - The service worker has a `vote` message that returns "phase 2": a vote client would plug in there.
  - The popup and Settings need their vote controls back.
  - A backend also needs a `host_permissions` entry for its origin, a privacy policy update, and opt-in consent.
- **The label covers part of AI video only.** YouTube requires it for realistic content and, since May 2026,
  adds it itself to photorealistic AI it detects; animated or plainly unreal AI needs none. Measured on
  2026-12-09 ([survey](SURVEY.md)): in an everyday walk, for every two channels found with the label, about one
  more was on a community list without it. Nothing measured so far can flag those without also accusing
  channels made by people (decision of 2026-12-09; see the ideas below).
- **Speed of the first verdicts on a page.** Checks are 3 seconds apart, so a screen of unknown channels takes
  half a minute or more. Letting the first two or three go out together (same average rate) would show the
  top tiles' verdicts in about a second. Not done: the fixed spacing is deliberate (decision of 2026-09-28),
  and what bursts do to YouTube's bot detection is unknown.
- **"Captured with a camera".** YouTube shows it in the same section for unaltered recordings whose file proves
  it (C2PA). It could count as evidence for *Probably Human*. None was seen in 500 surveyed videos.
- **Unverified:** `m.youtube.com` and YouTube Music (unsupported). YouTube Music has shown an AI label on its
  player page since October 2026. (The label in other languages was verified on 2026-12-03: the text is
  translated, the help link Botless matches is not.)

## Ideas discussed, not built

Ranked by how they were assessed:

1. **Upload-pattern signal** (AI farms: many near-identical uploads a day, or a new channel with hundreds of
   videos). Useful, but news and clip channels behave the same way, so only as a weak, optional signal. Since
   2026-12-03 a check's answer could include the channel's number of uploads and the video's position among
   them (`totalVideos`, `currentIndex` in `docs/YOUTUBE-DOM.md` §5), at no extra request.
2. **Keyword hints** ("Suno", "Udio", "#aimusic", "AI generated" in titles and descriptions). Measured on
   2026-12-03 and set aside (decision above): no gain in everyday browsing, false positives on people who
   review AI tools.
3. **Shared data / community votes** (phase 2). This is the real fix for the cold start, but it needs a
   server, a privacy notice and consent.
4. **A list the user imports.** Settings would read a list file the user downloaded (a community list such as
   AiSList, or their own) and show its channels with a mark of their own ("On your list"), never as *Probably
   AI*. No request and nothing bundled, so the privacy rules and the license question don't apply. It needs
   compact storage: 68,000 IDs don't fit the marks object that every tab reads. Measured on 2026-12-09: such a
   list also names about 3% of channels made by people.
5. **Other browsers.** Edge, Brave and Opera can use the same build (Edge Add-ons listing: `docs/EDGE.md`). Firefox needs a small port. The
   mobile web (`m.youtube.com`, `ytm-*` markup) needs new selectors.
6. **YouTube app.** It can't be modified by an extension. The only realistic route is a share-sheet
   companion app ("Share → Botless" shows the channel verdict), and that needs phase-2 shared data first.
   Modded clients (ReVanced etc.) were rejected: terms of service, and they can't be published.
7. **Translations.** The UI and the store listing in other languages, through `chrome.i18n`. The UI is English
   only for now, although detection already works in any language.
