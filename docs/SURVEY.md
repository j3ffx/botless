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

### 2026-12-09: can anything else see the AI that carries no label?

A one-off study, not part of `npm run survey`: 3,300 cookieless requests, 2 seconds apart. It measured three
other kinds of evidence (a community list, what a channel says about itself, and what surrounds its videos) on
two sets of channels, reading three videos of each (the newest, the 5th and the 20th upload):

- **List channels.** 150 drawn at random from the blocklist of
  [AiSList](https://github.com/Override92/AiSList) (68,763 channel IDs that day, "channels that primarily use
  AI-generated content", kept by volunteers) and 40 from its warn list (1,252).
- **Human channels.** 230 channels known to be made by people, picked by hand to be hard: 67 that review or
  teach AI tools, 51 animators and studios, 47 large media and entertainment channels, 36 human-made channels in
  the genres AI farms copy, 19 in other languages and 10 old ones.

**Most of the list already carries the label.**

| | Blocklist | Warn list | Human channels |
|---|---|---|---|
| Channels online, with videos read | 148 of 150 | 39 of 40 | 210 of 230 |
| Label on at least one of the 3 videos | 103 (70%, 62%–76%) | 10 (26%, 15%–41%) | 3 (1.4%, 0.5%–4.1%) |
| Label on at least two | 84 | 7 | 1 |

The three human channels are people who show generated pictures in tutorials about AI tools.

**A channel that doesn't label keeps not labeling.** 5 more uploads were read for the 43 blocklist channels
without a label: 9 had one labeled video, 3 had two or more, and 34 had none in 8 videos. The 28 warn-list
channels had none in 137 more videos. Reading more videos per channel would have turned 3 channels of 43 into
a verdict, so it isn't worth the requests.

**What a viewer meets is labeled less often than the list as a whole.** 20 of the 225 channels met in the
everyday samples of 2026-12-03 are on AiSList. With three videos read, 7 of them carry the label and 13 don't
(65%, 43%–82%), against 30% for list channels drawn at random. In that walk, for every two channels found with
a label, about one more was on the list without one.

**The list is least reliable where it would add something.**

- Of the 230 human channels, the blocklist names 7 (3.0%, 1.5%–6.1%): 6 of the 67 about AI tools and 1 of the
  163 others. Two smaller public lists name 2 and 14 of them; the second one blocks people who teach AI on
  purpose.
- The 34 blocklist channels with no label in 8 videos were sorted by reading their names, descriptions and
  titles, not by watching them: about 8 publish generated pictures, about 15 put a synthetic voice or generated
  music over ordinary pictures, and about 11 look like ordinary channels (game guides, film essays, sports
  clips, a military-history narrator).

**What a channel says about itself.** Exact rules were tried: expressions such as "AI-generated" or "made with
AI" and hashtags such as `#aiart` or `#sora`, looked for in the channel's description and keywords, in the
descriptions, hashtags and creator tags of the sampled videos, and in the titles of 80 uploads.

| Rule | Blocklist channels without a label (45) | Humans about AI tools (66) | Other humans (144) |
|---|---|---|---|
| Any of those places | 10 | 33 | 3 |
| Only the channel description, two video descriptions, or three upload titles | 6 | 6 | 1 |

The three other humans are two virtual-avatar channels and a clip channel whose description says it never
features AI-generated content.

**Viewers' comments.** The answer to a check includes the top comment, at no extra request. One list channel
in four had one (Shorts carry none), against nine human channels in ten. It mentioned AI or "slop" under 2 of
the 74 list channels without a label and under 24 of the 210 human ones, for instance to say "this is not AI"
under a visual-effects channel.

**Upload patterns.** 47% of the blocklist channels (69 of 148) sit in YouTube's default category "People &
Blogs", against 4% of the human ones (8 of 210); 30% have fewer than 20 uploads, against 1%. Publishing once a
day or more doesn't tell them apart (26% against 17%). These are hints, and none is a proof.

None of the three reaches the bar of accusing no human channel, and the community list comes closest. The
verdict therefore still rests on YouTube's label alone ([roadmap](ROADMAP.md)).

**What the same channels say about the threshold.** With the three videos read per channel:

| Labeled videos | Blocklist channels (148) | Human channels (210) |
|---|---|---|
| All of them | 65 | 1 |
| 2 of 3 | 19 | 0 |
| 1 only | 19 | 2 |
| None | 45 | 207 |

With "90% of seen videos", the 19 channels at two of three stayed *Inconclusive*. At 65% they are *Probably
AI* and no other human channel is: the one concerned labels every video (tutorials about AI tools) and was
already *Probably AI* at 90%. None of 210 is not proof of none (95% upper bound: 1.8%): a person who labels two
tutorials of three would be flagged. This is why the default went from 90% to 65% ([roadmap](ROADMAP.md)).

**What a third check adds.** Background checks stopped at two videos: a first label, then one confirmation.
The checks were replayed on the channels with three videos read, in every order the videos can be met:

| | Blocklist channels (133) | Human channels (209) |
|---|---|---|
| One confirmation, 90% | 64 *Probably AI*, 1.57 requests a channel | 1, 1.01 requests |
| A third video when the first two disagree, 65% | 71, 1.65 requests | 1, 1.01 requests |
| All three videos seen, 65% | 77 | 1 |

The rest is out of reach of a check: a channel whose first video seen has no label is not looked at again.

