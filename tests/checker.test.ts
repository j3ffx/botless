// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChecker } from '../src/content/checker';
import { NEXT_FIELDS } from '../src/shared/check';
import type { SwRequest } from '../src/shared/messages';
import { DEFAULT_SETTINGS } from '../src/shared/settings';
import type { ChannelRecord, Override } from '../src/shared/types';
import { addObservation } from '../src/shared/verdict';
import { MADE_WITH_AI_SECTION, watchResponse } from './fixtures';

const CID = 'UCZy_1WNgqZXMqrYeKoX-n1A';
const UPLOADS_OF_CID = 'UUZy_1WNgqZXMqrYeKoX-n1A';

/** A /youtubei/v1/next response owned by `channelId`, labeled or not, with the uploads panel if one was asked for. */
const nextJson = (channelId: string, labeled: boolean, playlist?: { playlistId: string; ids: string[] }) => ({
  ...watchResponse(...(labeled ? [MADE_WITH_AI_SECTION] : [])),
  contents: {
    twoColumnWatchNextResults: {
      results: {
        results: {
          contents: [
            {
              videoSecondaryInfoRenderer: {
                owner: {
                  videoOwnerRenderer: {
                    title: { runs: [{ text: 'We R Cinephiles' }] },
                    navigationEndpoint: { browseEndpoint: { browseId: channelId } },
                  },
                },
              },
            },
          ],
        },
      },
      ...(playlist && {
        playlist: { playlist: { playlistId: playlist.playlistId, contents: playlist.ids.map((videoId) => ({ playlistPanelVideoRenderer: { videoId } })) } },
      }),
    },
  },
});

/** Fake service worker + YouTube. `labels` says which video IDs carry the AI label. */
function setup(opts: {
  labels: Record<string, boolean>;
  /** The channel's uploads, newest first. YouTube only sends them when its uploads playlist is asked for. */
  uploads?: string[];
  /** What Botless already knows when the tab opens (an earlier session, or videos the user watched). */
  known?: Record<string, 0 | 1>;
  permit?: () => object;
  status?: number;
  /** YouTube answers 400 to any request that lists the fields it wants. */
  refusesFields?: boolean;
  throws?: boolean;
  /** The page is left mid-request (reload, full navigation): the browser aborts the fetch. */
  leaves?: boolean;
  /** Same, but Chrome rejects the fetch first and fires pagehide a moment later (typed URL, bookmark). */
  leavesLate?: boolean;
  /**
   * The content script's copy of a record catches up only when chrome.storage.onChanged fires, which can be
   * after the service worker's reply. Simulates that lag.
   */
  lagMs?: number;
  overrides?: Record<string, Override>;
  /** The labeled share needed for "Probably AI" in the settings. Default: Botless's own default. */
  aiRatio?: number;
}) {
  const records: Record<string, ChannelRecord> = {};
  const sent: SwRequest[] = [];
  /** Checked video IDs, in order; "+uploads" when the request also asked for the channel's uploads. */
  const fetched: string[] = [];
  const urls: string[] = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.credentials).toBe('omit'); // never with the user's cookies
      expect(init?.redirect).toBe('error'); // never follow YouTube to another host
      expect(new URL(url).pathname).toBe('/youtubei/v1/next'); // the only endpoint checks use
      if (opts.leaves) dispatchEvent(new Event('pagehide'));
      if (opts.leavesLate) setTimeout(() => dispatchEvent(new Event('pagehide')), 150);
      if (opts.throws || opts.leaves || opts.leavesLate) throw new TypeError('Failed to fetch');
      const { videoId, playlistId } = JSON.parse(String(init?.body));
      urls.push(url);
      if (opts.refusesFields && url.includes('fields=')) return new Response('{"error":{"code":400}}', { status: 400 });
      fetched.push(playlistId ? `${videoId}+uploads` : videoId);
      if (opts.status) return new Response('', { status: opts.status });
      const playlist = playlistId === UPLOADS_OF_CID && opts.uploads ? { playlistId, ids: opts.uploads } : undefined;
      return new Response(JSON.stringify(nextJson(CID, !!opts.labels[videoId], playlist)), { status: 200 });
    }),
  );

  const send = vi.fn(async (msg: SwRequest) => {
    sent.push(msg);
    if (msg.type === 'checkPermit') return opts.permit ? opts.permit() : { ok: true };
    if (msg.type === 'observe') {
      records[msg.channelId] = addObservation(records[msg.channelId], msg, Date.now());
      const record = records[msg.channelId]!;
      if (opts.lagMs) setTimeout(() => (seen[msg.channelId] = record), opts.lagMs);
      else seen[msg.channelId] = record;
      return { channelId: msg.channelId, record, result: { verdict: null, score: 0, reasons: [] } };
    }
  });

  /** What the content script's cache holds (lags behind `records` with `lagMs`). */
  const seen: Record<string, ChannelRecord> = {};
  if (opts.known) seen[CID] = records[CID] = { id: CID, videos: { ...opts.known }, firstSeen: 1, lastSeen: 1 };
  const checker = createChecker({
    send,
    record: (cid) => seen[cid],
    override: (cid) => opts.overrides?.[cid],
    aiRatio: () => opts.aiRatio ?? DEFAULT_SETTINGS.thresholds.aiRatio,
    active: () => true,
  });
  return { checker, records, sent, fetched, urls };
}

/** Lets a finished chain of checks settle, so a stray request can't land in the next test's fake YouTube. */
const settle = () => new Promise((r) => setTimeout(r, 60));

async function until(cond: () => boolean, ms = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  dispatchEvent(new Event('pageshow')); // every checker built so far listens: undo a test's pagehide
});

describe('background checker', () => {
  it("checks the tile video, then confirms a label with the channel's newest other upload: two requests", async () => {
    const { checker, records, fetched } = setup({
      labels: { ZneqyXsgpO4: true, TCp_fT90F5s: true },
      uploads: ['ZneqyXsgpO4', 'TCp_fT90F5s', 'D1hIn4SA-q4'],
    });
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    await settle();
    // The uploads came with the first answer; the already-checked one is skipped, and nothing else is asked.
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads', 'TCp_fT90F5s']);
    expect(records[CID]!.videos).toEqual({ ZneqyXsgpO4: 1, TCp_fT90F5s: 1 }); // 2 of 2 -> "Probably AI" by scoring
  });

  it("still confirms a label when the page's copy of the record catches up after the reply", async () => {
    const { checker, records, fetched } = setup({
      labels: { ZneqyXsgpO4: true, TCp_fT90F5s: true },
      uploads: ['TCp_fT90F5s'],
      lagMs: 30,
    });
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads', 'TCp_fT90F5s']); // before the fix: the confirmation was dropped
  });

  it('checks a Short whose tile has no channel, learning its channel and label, then confirms it', async () => {
    const { checker, records, sent, fetched } = setup({
      labels: { ZneqyXsgpO4: true, TCp_fT90F5s: true },
      uploads: ['TCp_fT90F5s', 'ZneqyXsgpO4'],
    });
    checker.offer('ZneqyXsgpO4', null);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    await settle();
    // The channel was unknown at first, so its uploads take one more request: asked around the labeled video.
    expect(fetched).toEqual(['ZneqyXsgpO4', 'ZneqyXsgpO4+uploads', 'TCp_fT90F5s']);
    expect(records[CID]!.videos).toEqual({ ZneqyXsgpO4: 1, TCp_fT90F5s: 1 }); // attributed to the channel from the response
    expect(sent).toContainEqual({ type: 'learnVideos', pairs: [['ZneqyXsgpO4', CID]] }); // the tile can now be judged
    expect(sent.filter((m) => m.type === 'learnVideos')).toHaveLength(1); // only the tile's own video
  });

  it('confirms with another video of the channel that is on screen anyway, without asking for its uploads', async () => {
    const { checker, records, fetched } = setup({ labels: { ZneqyXsgpO4: true, TCp_fT90F5s: false } });
    checker.offer('TCp_fT90F5s', CID); // a tile that names its channel…
    checker.offer('ZneqyXsgpO4', null); // …and a Short of the same channel, checked first (newest offer)
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    await settle();
    expect(fetched).toEqual(['ZneqyXsgpO4', 'TCp_fT90F5s+uploads']);
    expect(records[CID]!.videos).toEqual({ ZneqyXsgpO4: 1, TCp_fT90F5s: 0 }); // 1 of 2: stays Inconclusive
  });

  it('confirms a label left by an earlier session with the tile on screen', async () => {
    const { checker, records, fetched } = setup({ labels: { TCp_fT90F5s: true }, known: { ZneqyXsgpO4: 1 } });
    checker.offer('TCp_fT90F5s', CID);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    await settle();
    expect(fetched).toEqual(['TCp_fT90F5s+uploads']);
  });

  it('asks for the uploads around the labeled video when the tile on screen is that very video', async () => {
    const { checker, records, fetched } = setup({
      labels: { ZneqyXsgpO4: true, 'D1hIn4SA-q4': true },
      uploads: ['ZneqyXsgpO4', 'D1hIn4SA-q4'],
      known: { ZneqyXsgpO4: 1 },
    });
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    await settle();
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads', 'D1hIn4SA-q4']);
  });

  it("leaves the channel Inconclusive, without asking twice, when YouTube sends no uploads for it", async () => {
    const { checker, records, fetched } = setup({ labels: { ZneqyXsgpO4: true } }); // no uploads playlist comes back
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => !!records[CID]);
    await settle();
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads']);
    expect(records[CID]!.videos).toEqual({ ZneqyXsgpO4: 1 });
  });

  it('settles a label the second video did not confirm with a third one: three requests at most', async () => {
    const { checker, records, fetched } = setup({
      labels: { ZneqyXsgpO4: true, D1hIn4SA_q4: true },
      uploads: ['ZneqyXsgpO4', 'TCp_fT90F5s', 'D1hIn4SA_q4', 'JsBZOcqZerk'],
    });
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 3);
    await settle();
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads', 'TCp_fT90F5s', 'D1hIn4SA_q4']);
    expect(records[CID]!.videos).toEqual({ ZneqyXsgpO4: 1, TCp_fT90F5s: 0, D1hIn4SA_q4: 1 });
  });

  it('asks for no third video when two of three would not be enough for the user', async () => {
    const { checker, records, fetched } = setup({
      labels: { ZneqyXsgpO4: true, D1hIn4SA_q4: true },
      uploads: ['ZneqyXsgpO4', 'TCp_fT90F5s', 'D1hIn4SA_q4'],
      aiRatio: 0.9,
    });
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 2);
    await settle();
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads', 'TCp_fT90F5s']);
  });

  it('settles a disagreement left by an earlier session, asking around the labeled video', async () => {
    const { checker, records, fetched } = setup({
      labels: { TCp_fT90F5s: true, D1hIn4SA_q4: true },
      uploads: ['ZneqyXsgpO4', 'TCp_fT90F5s', 'D1hIn4SA_q4'],
      known: { ZneqyXsgpO4: 0, TCp_fT90F5s: 1 },
    });
    checker.offer('ZneqyXsgpO4', CID); // the tile is a video already seen
    await until(() => Object.keys(records[CID]?.videos ?? {}).length === 3);
    await settle();
    expect(fetched).toEqual(['TCp_fT90F5s+uploads', 'D1hIn4SA_q4']);
    expect(records[CID]!.videos).toMatchObject({ D1hIn4SA_q4: 1 });
  });

  it('stops after one unlabeled video (no confirmation needed)', async () => {
    const { checker, records, fetched } = setup({ labels: {} });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => !!records[CID]);
    await new Promise((r) => setTimeout(r, 50));
    expect(fetched).toEqual(['JsBZOcqZerk+uploads']);
    expect(records[CID]!.videos).toEqual({ JsBZOcqZerk: 0 });
  });

  it('never checks channels the user marked', async () => {
    const { checker, fetched, sent } = setup({ labels: {}, overrides: { [CID]: { verdict: 'human', at: 0 } } });
    checker.offer('JsBZOcqZerk', CID);
    await new Promise((r) => setTimeout(r, 50));
    expect(fetched).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('waits for a slot from the service worker before any request', async () => {
    let calls = 0;
    const { checker, fetched } = setup({
      labels: {},
      permit: () => (++calls < 3 ? { ok: false, retryAfterMs: 20, reason: 'spacing' } : { ok: true }),
    });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => fetched.length === 1);
    expect(calls).toBe(3);
  });

  it('waits a minute, instead of looping, when the service worker answers with an error', async () => {
    let calls = 0;
    const { checker, fetched } = setup({ labels: {}, permit: () => (calls++, { error: 'QUOTA_BYTES quota exceeded' }) });
    checker.offer('JsBZOcqZerk', CID);
    await new Promise((r) => setTimeout(r, 200));
    expect(calls).toBe(1); // before the fix: thousands of calls, one per tick
    expect(fetched).toEqual([]);
    checker.stop();
  });

  it('reports YouTube push-back so the service worker can pause everyone, and records nothing', async () => {
    const { checker, records, sent } = setup({ labels: {}, status: 429 });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => sent.some((m) => m.type === 'checkFailed'));
    expect(sent.find((m) => m.type === 'checkFailed')).toEqual({ type: 'checkFailed', status: 429 });
    expect(records[CID]).toBeUndefined();
  });

  it('backs off on a redirect or network error instead of silently retrying', async () => {
    const { checker, records, sent } = setup({ labels: {}, throws: true });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => sent.some((m) => m.type === 'checkFailed'));
    expect(sent.find((m) => m.type === 'checkFailed')).toEqual({ type: 'checkFailed', status: 0 });
    expect(records[CID]).toBeUndefined();
  });

  it('does not pause everyone when the request only failed because the page was being left', async () => {
    const { checker, fetched, sent } = setup({ labels: {}, leaves: true });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => sent.some((m) => m.type === 'checkPermit'));
    await new Promise((r) => setTimeout(r, 50));
    expect(fetched).toEqual([]);
    expect(sent.map((m) => m.type)).toEqual(['checkPermit']); // before the fix: a 15-minute pause for every tab
  });

  it('does not pause everyone either when the page is left just after the request failed', async () => {
    const { checker, sent } = setup({ labels: {}, leavesLate: true });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => sent.some((m) => m.type === 'checkPermit'));
    await new Promise((r) => setTimeout(r, 1500));
    expect(sent.map((m) => m.type)).toEqual(['checkPermit']); // before the fix: checkFailed, sent before pagehide
  });

  it('asks YouTube for only the fields it reads', async () => {
    const { checker, records, urls } = setup({ labels: {} });
    checker.offer('JsBZOcqZerk', CID);
    await until(() => !!records[CID]);
    const fields = new URL(urls[0]!).searchParams.get('fields');
    expect(fields).toBe(NEXT_FIELDS);
    expect(fields).toContain('howThisWasMadeSectionViewModel');
  });

  it('goes back to whole answers, with a new slot, if YouTube refuses the field list', async () => {
    const { checker, records, urls, sent, fetched } = setup({ labels: { ZneqyXsgpO4: true }, refusesFields: true });
    checker.offer('ZneqyXsgpO4', CID);
    await until(() => !!records[CID]);
    await settle();
    expect(urls.map((u) => u.includes('fields='))).toEqual([true, false]);
    expect(fetched).toEqual(['ZneqyXsgpO4+uploads']); // the retry still asks for the uploads
    expect(sent.filter((m) => m.type === 'checkPermit').length).toBeGreaterThanOrEqual(2); // the retry waited its turn
    expect(sent.filter((m) => m.type === 'checkFailed')).toEqual([]); // a refused field list is not push-back
    expect(records[CID]!.videos).toEqual({ ZneqyXsgpO4: 1 });
  });

  it('handles the newest offer first and never re-checks a video in the same tab', async () => {
    const { checker, fetched } = setup({ labels: {} });
    const OTHER = 'UCHnyfMqiRRG1u-2MsSQLbXA';
    checker.offer('aaaaaaaaaaa', OTHER);
    checker.offer('bbbbbbbbbbb', CID);
    await until(() => fetched.length >= 1);
    expect(fetched[0]).toBe('bbbbbbbbbbb+uploads');
    checker.offer('bbbbbbbbbbb', CID);
    await new Promise((r) => setTimeout(r, 50));
    expect(fetched.filter((v) => v.startsWith('bbbbbbbbbbb'))).toHaveLength(1);
  });
});
