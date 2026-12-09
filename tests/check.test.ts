import { describe, expect, it } from 'vitest';
import { checkNeed, MAX_UPLOADS, NEXT_FIELDS, nextRequestBody, parseNextResponse, pickConfirmVideo, uploadsPlaylistId } from '../src/shared/check';
import type { ChannelRecord } from '../src/shared/types';
import { AUTO_DUBBED_SECTION, MADE_WITH_AI_SECTION, watchResponse } from './fixtures';

const CID = 'UCZy_1WNgqZXMqrYeKoX-n1A';
const OTHER = 'UCHnyfMqiRRG1u-2MsSQLbXA';
const rec = (videos: Record<string, 0 | 1>): ChannelRecord => ({ id: CID, videos, firstSeen: 0, lastSeen: 0 });

/** Shape of a real /youtubei/v1/next response (trimmed): owner in videoSecondaryInfoRenderer + description panels. */
const nextResponse = (...sections: object[]) => ({
  ...watchResponse(...sections),
  contents: {
    twoColumnWatchNextResults: {
      results: {
        results: {
          contents: [
            { videoPrimaryInfoRenderer: { title: { runs: [{ text: 'Top 3 Most Popular AI Generated Songs' }] } } },
            {
              videoSecondaryInfoRenderer: {
                owner: {
                  videoOwnerRenderer: {
                    title: { runs: [{ text: 'We R Cinephiles' }] },
                    navigationEndpoint: { browseEndpoint: { browseId: CID, canonicalBaseUrl: '/@WeRCinephiles' } },
                  },
                },
              },
            },
          ],
        },
      },
    },
  },
});

describe('checkNeed', () => {
  it('checks unknown channels, confirms a single labeled video, and otherwise stops', () => {
    expect(checkNeed(undefined, undefined, 0.65)).toBe('video');
    expect(checkNeed(rec({}), undefined, 0.65)).toBe('video');
    expect(checkNeed(rec({ aaaaaaaaaaa: 1 }), undefined, 0.65)).toBe('confirm');
    expect(checkNeed(rec({ aaaaaaaaaaa: 0 }), undefined, 0.65)).toBeNull();
    expect(checkNeed(rec({ aaaaaaaaaaa: 1, bbbbbbbbbbb: 1 }), undefined, 0.65)).toBeNull();
  });

  it('asks for a third video when two disagree, if two of three would be enough', () => {
    expect(checkNeed(rec({ aaaaaaaaaaa: 1, bbbbbbbbbbb: 0 }), undefined, 0.65)).toBe('confirm');
    expect(checkNeed(rec({ aaaaaaaaaaa: 0, bbbbbbbbbbb: 1 }), undefined, 0.65)).toBe('confirm');
    expect(checkNeed(rec({ aaaaaaaaaaa: 1, bbbbbbbbbbb: 0 }), undefined, 0.9)).toBeNull(); // 2 of 3 is below 90%
    expect(checkNeed(rec({ aaaaaaaaaaa: 0, bbbbbbbbbbb: 0 }), undefined, 0.65)).toBeNull();
    expect(checkNeed(rec({ aaaaaaaaaaa: 1, bbbbbbbbbbb: 0, ccccccccccc: 1 }), undefined, 0.65)).toBeNull();
    expect(checkNeed(rec({ aaaaaaaaaaa: 1, bbbbbbbbbbb: 0, ccccccccccc: 0 }), undefined, 0.65)).toBeNull();
  });

  it('never checks channels the user marked', () => {
    expect(checkNeed(undefined, { verdict: 'human', at: 0 }, 0.65)).toBeNull();
  });
});

describe('parseNextResponse', () => {
  it('reads the owner and the official label', () => {
    expect(parseNextResponse(nextResponse(MADE_WITH_AI_SECTION))).toEqual({ channelId: CID, channelName: 'We R Cinephiles', disclosure: 'ai', uploads: [] });
  });

  it('reports auto-dubbed and unlabeled videos distinctly', () => {
    expect(parseNextResponse(nextResponse(AUTO_DUBBED_SECTION)).disclosure).toBe('auto-dubbed');
    expect(parseNextResponse(nextResponse()).disclosure).toBe('none');
  });

  it('reads the channel from the description header when the owner block is missing', () => {
    // What YouTube sends back for NEXT_FIELDS if the owner path ever stops matching (shape verified 2026-12-03).
    const trimmed = {
      contents: { twoColumnWatchNextResults: { results: { results: { contents: [{}, {}] } } } },
      engagementPanels: [
        { engagementPanelSectionListRenderer: { content: {} } },
        {
          engagementPanelSectionListRenderer: {
            content: {
              structuredDescriptionContentRenderer: {
                items: [
                  {
                    videoDescriptionHeaderRenderer: {
                      channel: { simpleText: 'We R Cinephiles' },
                      channelNavigationEndpoint: { browseEndpoint: { browseId: CID } },
                    },
                  },
                  {},
                  { howThisWasMadeSectionViewModel: MADE_WITH_AI_SECTION },
                ],
              },
            },
          },
        },
      ],
    };
    expect(parseNextResponse(trimmed)).toEqual({ channelId: CID, channelName: 'We R Cinephiles', disclosure: 'ai', uploads: [] });
  });

  it('returns disclosure null when the response has no description (format changed)', () => {
    expect(parseNextResponse({ contents: {} })).toEqual({ channelId: null, channelName: undefined, disclosure: null, uploads: [] });
    expect(parseNextResponse(null).disclosure).toBeNull();
  });
});

describe('channel uploads', () => {
  /** The answer when the request also named a playlist: its panel sits next to the results. */
  const withPlaylist = (playlistId: unknown, ids: unknown[]) => {
    const json = nextResponse(MADE_WITH_AI_SECTION);
    return {
      ...json,
      contents: {
        twoColumnWatchNextResults: {
          ...json.contents.twoColumnWatchNextResults,
          playlist: { playlist: { playlistId, contents: ids.map((videoId) => ({ playlistPanelVideoRenderer: { videoId } })) } },
        },
      },
    };
  };

  it("names a channel's uploads playlist: its ID with UU for UC", () => {
    expect(uploadsPlaylistId(CID)).toBe('UUZy_1WNgqZXMqrYeKoX-n1A');
  });

  it("lists the owner's uploads, newest first, when its uploads playlist came back", () => {
    const r = parseNextResponse(withPlaylist(uploadsPlaylistId(CID), ['TCp_fT90F5s', 'ZneqyXsgpO4', 'D1hIn4SA-q4']));
    expect(r.uploads).toEqual(['TCp_fT90F5s', 'ZneqyXsgpO4', 'D1hIn4SA-q4']);
  });

  it("ignores a playlist that isn't the owner's uploads (YouTube returns whichever was asked for)", () => {
    expect(parseNextResponse(withPlaylist(uploadsPlaylistId(OTHER), ['TCp_fT90F5s'])).uploads).toEqual([]);
    expect(parseNextResponse(withPlaylist('PLxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', ['TCp_fT90F5s'])).uploads).toEqual([]);
    expect(parseNextResponse(withPlaylist(undefined, ['TCp_fT90F5s'])).uploads).toEqual([]);
  });

  it('keeps only well-formed video IDs, once each, and not more than MAX_UPLOADS', () => {
    const junk = ['TCp_fT90F5s', 'TCp_fT90F5s', 'too-short', 42, null, '<script>aaa'];
    expect(parseNextResponse(withPlaylist(uploadsPlaylistId(CID), junk)).uploads).toEqual(['TCp_fT90F5s']);
    const many = Array.from({ length: 300 }, (_, i) => `v${String(i).padStart(10, '0')}`);
    expect(parseNextResponse(withPlaylist(uploadsPlaylistId(CID), many)).uploads).toHaveLength(MAX_UPLOADS);
  });

  it('picks the newest upload not already checked', () => {
    const uploads = ['TCp_fT90F5s', 'ZneqyXsgpO4', 'D1hIn4SA-q4'];
    expect(pickConfirmVideo(uploads, rec({ TCp_fT90F5s: 1 }))).toBe('ZneqyXsgpO4');
    expect(pickConfirmVideo(uploads, undefined)).toBe('TCp_fT90F5s');
    expect(pickConfirmVideo(['TCp_fT90F5s'], rec({ TCp_fT90F5s: 1 }))).toBeNull();
  });
});

describe('NEXT_FIELDS', () => {
  it('asks for the owner, the uploads panel and the whole "How this was made" section', () => {
    for (const part of ['videoOwnerRenderer', 'playlistPanelVideoRenderer(videoId)', 'videoDescriptionHeaderRenderer', 'howThisWasMadeSectionViewModel)']) {
      expect(NEXT_FIELDS).toContain(part);
    }
    // Balanced, or YouTube answers 400 to every check.
    expect(NEXT_FIELDS.split('(').length).toBe(NEXT_FIELDS.split(')').length);
  });
});

describe('nextRequestBody', () => {
  it('asks for the plain web client without any account data', () => {
    expect(JSON.parse(nextRequestBody('ZneqyXsgpO4', '2.20260925.01.00'))).toEqual({
      context: { client: { clientName: 'WEB', clientVersion: '2.20260925.01.00', hl: 'en', gl: 'US' } },
      videoId: 'ZneqyXsgpO4',
    });
  });

  it("adds the channel's uploads playlist when asked to", () => {
    expect(JSON.parse(nextRequestBody('ZneqyXsgpO4', '2.20260925.01.00', 'UUZy_1WNgqZXMqrYeKoX-n1A'))).toEqual({
      context: { client: { clientName: 'WEB', clientVersion: '2.20260925.01.00', hl: 'en', gl: 'US' } },
      videoId: 'ZneqyXsgpO4',
      playlistId: 'UUZy_1WNgqZXMqrYeKoX-n1A',
    });
  });
});
