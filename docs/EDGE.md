# Microsoft Edge Add-ons listing

Botless runs in Edge as is: the same `botless-X.Y.Z.zip` as the Chrome Web Store, no code change. The smoke
test passes in Edge (159, 2026-12-03), and the weekly **Chrome latest** workflow also runs it in Edge. Edge
users can already install Botless from the Chrome Web Store. A listing on Edge Add-ons makes it findable
in Edge's own store.

Field names and limits below come from Microsoft's
[Publish an extension](https://learn.microsoft.com/microsoft-edge/extensions/publish/publish-extension) and
[Register as a developer](https://learn.microsoft.com/microsoft-edge/extensions/publish/create-dev-account)
pages (read 2026-12-03). Edge reviews take **up to 7 business days**.

## 1. Developer account (one-time, by the owner)

Free. It needs a **Microsoft account** (MSA). Work or school accounts are refused. Use a project identity,
not a personal one (see CLAUDE.md → Store images): a new MSA created **with the j3ffx GitHub account**
("Sign in with GitHub") or with the project's Gmail.

1. Open [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview), sign in with that
   MSA and register in the **Microsoft Edge** program.
2. **Account type: Individual.** This can't be changed later, and Company verification takes days to weeks
   and needs a company approver.
3. **Country/region:** the owner's (read-only afterwards).
4. **Publisher display name:** `j3ffx` (the store shows it as the author; 50 characters max).
5. Contact info, then accept the **Microsoft Store App Developer Agreement**.

## 2. First submission

**Create new extension**, then fill in each step. Everything below is paste-ready.

### Package

Upload the latest GitHub release's `botless-X.Y.Z.zip`
([Releases](https://github.com/j3ffx/botless/releases/latest)). It's the exact file the live test checked
and the Chrome Web Store got.

### Availability

- **Visibility:** Public.
- **Markets:** all markets (the default).

### Properties

- **Category:** Productivity. Edge's category list isn't documented; if it has *Tools*, like Chrome, pick that.
- **Website:** `https://j3ffx.github.io/botless/`
- **Support contact:** `https://github.com/j3ffx/botless/issues`
- **Mature content:** unticked.

### Privacy

The same answers as Chrome ([`STORE.md` → Privacy practices tab](STORE.md#privacy-practices-tab)). The two
stores must say the same thing as [`PRIVACY.md`](../PRIVACY.md).

- **Single purpose description:**

  > Labels YouTube channels as probably AI-generated, probably human or inconclusive, based on YouTube's own AI
  > disclosure labels, so the user can badge, fade, hide or skip their videos.

- **Permission justifications:**
  - `storage`: *Keeps the user's settings, their manual channel marks and what Botless has observed about
    each channel, on the device only.*
  - `https://www.youtube.com/*`: *Botless only works on YouTube. Its content scripts read channel IDs and
    YouTube's AI disclosure label from the page and add labels to thumbnails. With the optional,
    off-by-default Active mode, it also requests public video information from www.youtube.com, without
    cookies.*
- **Remote code:** *No, I am not using remote code.*
- **Data usage:** tick only **Web history** (IDs of YouTube videos the user watched, per channel, kept
  locally) and **Website content** (the AI disclosure label, channel IDs and names read from YouTube pages),
  or their closest Edge equivalents. Leave every other category unticked, and tick all the certifications
  (not sold, not used for unrelated purposes, not used for creditworthiness).
- **Privacy policy URL:** `https://j3ffx.github.io/botless/privacy.html`

### Store listing (English)

- **Extension name:** `Botless for YouTube` (from the manifest).
- **Short description:** taken from the manifest's `description`.
- **Description** (250 to 10,000 characters): the same text as Chrome, in
  [`STORE.md` → Store listing](STORE.md#store-listing). Paste it without the leading `>`.
- **Extension logo** (1:1, 300×300 recommended): `store/out/store-logo-300.png`.
- **Small promotional tile** (440×280): `store/out/promo-small-440x280.png`.
- **Large promotional tile** (1400×560): `store/out/promo-marquee-1400x560.png`.
- **Screenshots** (up to 6, 1280×800): `store/out/screenshot-1-watch.png` to `screenshot-5-settings.png`, in
  that order.
- **YouTube video URL:** `https://www.youtube.com/watch?v=OSSHAtk5siA` (on @j3ffx-dev; Microsoft asks for
  ads to be off on it).
- **Search terms** (7 terms max, 30 characters each, 21 words in all; not shown to users):
  `AI YouTube filter`, `AI generated videos`, `YouTube AI label`, `hide AI channels`, `AI slop blocker`,
  `YouTube Shorts filter`, `AI content detector`.

The images are git-ignored: if `store/out/` is empty, regenerate them with `store/README.md`. The logo
alone needs only `node scripts/make-icons.mjs store`.

### Submit

**Notes for certification:**

> No account or sign-in needed. Open https://www.youtube.com/watch?v=ZneqyXsgpO4 : its description carries
> YouTube's "Made with AI" disclosure, and Botless shows a "Probably AI" pill next to the channel name. The
> popup then shows the channel's verdict, "Inconclusive" until a second labeled video from that channel is
> seen (or right away with Settings → minimum videos set to 1). The popup has two switches: Botless on/off and
> Active mode (off by default; when on, it checks videos on screen with cookie-less requests to
> www.youtube.com only). Settings: right-click the toolbar icon → Extension options.
> Source code: https://github.com/j3ffx/botless (GPL-3.0). The package has no remote code; its scripts are the
> repository's TypeScript bundled and minified by esbuild (`npm run build`).

Then **Publish**.

## 3. After it's published

Tell Claude the listing URL (`https://microsoftedge.microsoft.com/addons/detail/…`). Claude then:

- adds it to `README.md` (Install), the project site (an "Add to Edge" button next to Chrome's) and
  `docs/ROADMAP.md`;
- leaves the welcome page's **Rate Botless** link on the Chrome Web Store: the page is static HTML without
  a script, so it can't tell the browsers apart, and Edge users can rate there too.

## 4. Updates

Each new version goes to both stores. For now, Edge updates are manual: after the Chrome submission,
**Partner Center → Botless → Update**, upload the same release zip, then **Publish**. Edge only accepts a
version higher than the one it has.

Automation, like `store.yml`, is possible with the **Edge Add-ons publish API**, but its credentials are an
API key and a client ID stored as GitHub secrets: unlike the keyless Chrome workflow, there would be a key to
leak and to renew. Not worth it while releases are rare. Decide this once Edge has users.
