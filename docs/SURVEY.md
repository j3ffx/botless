# How common is YouTube's AI label?

Botless only knows what YouTube discloses, so two numbers decide how useful it can be: how many videos carry
the **"Made with AI"** label, and how consistently a channel that has it carries it. This page keeps the
measurements, so that "is there more of it than before?" has an answer. Rerun it with:

```bash
npm run survey                         # the everyday walk: ~310 requests, about 16 minutes
npm run survey -- --quick              # a third of it
npm run survey -- --ai --channels      # also: searches about AI, and channel consistency (about 12 more minutes)
```

[`scripts/survey.mjs`](../scripts/survey.mjs) wanders like a signed-out visitor (English, US, no cookies, one
request every 3 seconds, like Active mode) and prints the table below. It is manual only and never runs in CI:
it talks to youtube.com. Don't run it many times in a row, and not over a VPN.

## What it samples

| Sample | How |
|---|---|
| **Shorts feed** | The feed YouTube gives a visitor with no history: 80 Shorts, a few swipes per visit. |
| **Everyday searches** | The first 5 results (at most 2 Shorts) of 20 ordinary searches: music, news today, cooking recipes, minecraft, history documentary, bedtime stories for kids… The list is fixed in the script. |
| **"Up next" walks** | From one result of 10 of those searches, follow a random recommendation, 8 times. |
| Searches about AI (`--ai`) | The first 5 results of 10 searches such as "ai generated video", "veo 3", "ai cat". |
| Channel consistency (`--channels`) | For up to 20 channels found with a labeled video, 5 of their other recent uploads. |

Read the numbers with care:

- **A label is not "all AI".** YouTube [requires it](https://support.google.com/youtube/answer/14328491) for
  content that seems realistic, and since
  [May 2026](https://blog.youtube/news-and-events/improving-ai-labels-viewers-creators/) adds it itself where it
  detects significant photorealistic AI. Non-realistic or animated AI needs no label. The numbers below are a
  floor, not a count of AI videos.
- **Samples are small.** The intervals are 95% Wilson intervals. A change inside them is noise.
- **Walks are clustered.** Recommendations stay in one neighbourhood, so a walk that enters an AI cluster
  returns many labeled videos in a row: 90 steps are closer to 10 independent samples than to 90.
- **Signed out, English, US.** A signed-in home feed follows what its owner watches.

## Results

### 2026-12-03 (web client 2.20261202.00.00)

| Where | Videos | "Made with AI" | Share | 95% interval | with the "AI" badge | Auto-dubbed |
|---|---|---|---|---|---|---|
| Shorts feed | 80 | 3 | 3.8% | 1.3%–10.5% | 3 | 43.8% |
| Everyday searches | 97 | 5 | 5.2% | 2.2%–11.5% | 5 | 26.8% |
| "Up next" walks | 90 | 20 | 22.2% | 14.9%–31.8% | 18 | 12.2% |
| **All of the above** (each video once) | 255 | 28 | 11.0% | 7.7%–15.4% | 26 | 27.1% |
| Searches about AI | 50 | 22 | 44.0% | 31.2%–57.7% | 22 | 34.0% |

Of the everyday videos, 5 of 96 Shorts (5.2%) and 23 of 159 longer videos (14.5%) were labeled. The labeled
ones were mostly music mixes ("relaxing music", "cozy folk playlist", "Christmas jazz"), narrated story and
"documentary" channels, and news-style channels about the war in Ukraine. 17 of the 20 searches returned no
labeled video among their first results.

**Channel consistency.** 20 channels found with one labeled video, up to 5 other recent uploads each:

| Other uploads labeled | Channels |
|---|---|
| All of them | 13 |
| 4 of 5 | 2 |
| 2 of 5, 1 of 3 | 2 |
| None | 3 |

The newest other upload was labeled for 17 of the 20. So a label is rarely a one-off: checking one more video
(what Active mode does) confirms 85% of these channels, and the rule "one label alone is only Inconclusive"
spares the 3 channels where it was a one-off.

**Most labels are now visible ones.** YouTube shows an "AI" badge under the player (a chip on Shorts) for
photorealistic or meaningfully altered content, and keeps the label in the description for the rest. Of the 127
labeled videos found in all the samples above, 122 had the badge. None of 70 unlabeled ones had it, so the
description section Botless reads misses nothing the badge would catch (`docs/YOUTUBE-DOM.md` §1).

**Auto-dubbed is everywhere.** 44% of the Shorts feed carries the "How this was made" section only because
YouTube dubbed it. Anything that reads that section without telling the two apart would flag half of YouTube.

**Saying "AI" in the text adds nothing here.** Among the 255 everyday videos, 4 had an explicit statement in
their title or description ("AI-generated", "made with AI", a hashtag such as `#aivideo`), and all 4 already
carried the label. In the searches about AI, 20 of 50 did, 14 labeled; the 6 others were split between AI
videos without a label and people reviewing or teaching AI tools. That is why Botless still doesn't judge by
keywords ([roadmap](ROADMAP.md)).

**What the label misses.** Eight channels from the searches about AI whose sampled video had no label: five
had none on 5 other uploads either, including compilation channels of plainly generated clips. Two of the
eight were people explaining AI tools, correctly unlabeled.
