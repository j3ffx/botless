// scripts/survey.mjs measures how common YouTube's AI label is. Its numbers are only comparable from one run to
// the next if it reads the label the way the extension does: these tests tie the two together.
import { describe, expect, it } from 'vitest';
import { AI_ANSWER_IDS, AUTODUB_ANSWER_IDS, parseLabel, SEARCHES, summarize, tilesOf, wilson } from '../scripts/survey.mjs';
import { AI_ANSWER_IDS as EXT_AI, AUTODUB_ANSWER_IDS as EXT_DUB, detectDisclosureInData } from '../src/shared/disclosure';
import { AUTO_DUBBED_SECTION, LOCKUP_DATA, MADE_WITH_AI_SECTION, SEARCH_VIDEO_DATA, SHORTS_SHELF_ITEM, watchResponse } from './fixtures';

describe('survey script', () => {
  it('knows the same help articles as the extension', () => {
    expect([...AI_ANSWER_IDS].sort()).toEqual([...EXT_AI].sort());
    expect([...AUTODUB_ANSWER_IDS].sort()).toEqual([...EXT_DUB].sort());
  });

  it('reads labels like the extension does', () => {
    for (const sections of [[MADE_WITH_AI_SECTION], [AUTO_DUBBED_SECTION], [], [AUTO_DUBBED_SECTION, MADE_WITH_AI_SECTION]]) {
      const json = watchResponse(...sections);
      expect(parseLabel(json).label).toBe(detectDisclosureInData(json).disclosure);
    }
    expect(parseLabel({ contents: {} }).label).toBeNull(); // no description at all: unknown, not "no label"
  });

  it('reports a section it does not know as "other", with what it says', () => {
    const camera = {
      bodyHeader: { content: 'Captured with a camera' },
      bodyText: { commandRuns: [{ onTap: { innertubeCommand: { urlEndpoint: { url: '//support.google.com/youtube/answer/15446725?hl=en' } } } }] },
    };
    const r = parseLabel(watchResponse(camera));
    expect(r.label).toBe('other');
    expect(r.sections).toEqual([{ header: 'Captured with a camera', ids: ['15446725'] }]);
    expect(detectDisclosureInData(watchResponse(camera)).disclosure).toBe('none'); // and the extension doesn't count it as AI
  });

  it('sees the "AI" badge under the player, but only the watched video\'s own', () => {
    const badge = { metadataBadgeRenderer: { icon: { iconType: 'INFO' }, label: 'AI', accessibilityData: { label: 'AI: Content was made with AI' } } };
    const watch = (own: object[], related: object[]) => ({
      ...watchResponse(MADE_WITH_AI_SECTION),
      contents: {
        twoColumnWatchNextResults: {
          results: { results: { contents: [{ videoPrimaryInfoRenderer: { badges: own } }] } },
          secondaryResults: { secondaryResults: { results: [{ compactVideoRenderer: { videoId: 'JsBZOcqZerk', badges: related } }] } },
        },
      },
    });
    expect(parseLabel(watch([badge], [])).badge).toBe(true);
    expect(parseLabel(watch([{ metadataBadgeRenderer: { label: 'New' } }], [badge])).badge).toBe(false);
  });

  it('finds video tiles of every kind, once each, and tells Shorts apart', () => {
    const json = { a: { videoRenderer: SEARCH_VIDEO_DATA }, b: [{ lockupViewModel: LOCKUP_DATA }, SHORTS_SHELF_ITEM, { videoRenderer: SEARCH_VIDEO_DATA }] };
    expect(tilesOf(json)).toEqual([
      { id: 'JsBZOcqZerk', short: false },
      { id: 'onr80iOoEXs', short: false },
      { id: 'ZDB05cTiDUg', short: true },
    ]);
  });

  it('gives small samples wide intervals', () => {
    const [lo, hi] = wilson(3, 80);
    expect(lo).toBeCloseTo(0.013, 2);
    expect(hi).toBeCloseTo(0.105, 2);
    expect(wilson(0, 0)).toEqual([0, 0]);
  });

  it('summarizes a run, counting a video sampled twice once', () => {
    const rows = [
      { phase: 'shorts', id: 'aaaaaaaaaaa', label: 'ai', badge: false, sections: [] },
      { phase: 'shorts', id: 'bbbbbbbbbbb', label: 'auto-dubbed', badge: false, sections: [] },
      { phase: 'search', id: 'ccccccccccc', label: 'none', badge: false, sections: [] },
      { phase: 'walk', id: 'ccccccccccc', label: 'none', badge: false, sections: [] }, // a walk starts from a search result
      { phase: 'walk', id: 'ddddddddddd', label: 'ai', badge: true, sections: [] },
      { phase: 'walk', id: 'eeeeeeeeeee', label: null, badge: false, sections: [] }, // unreadable: left out
    ];
    const table = summarize(rows);
    expect(table).toContain('| Shorts feed | 2 | 1 | 50.0% |');
    expect(table).toContain('| "Up next" walks | 2 | 1 | 50.0% |');
    expect(table).toContain('| **All of the above** (each video once) | 4 | 2 | 50.0% |');
  });

  it('keeps its searches fixed, so runs stay comparable', () => {
    expect(SEARCHES).toHaveLength(20);
    expect(new Set(SEARCHES).size).toBe(20);
  });
});
