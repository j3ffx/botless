// @vitest-environment happy-dom
// The MAIN-world bridge, loaded in a simulated YouTube page. Markup verified on live YouTube, 2026-09-30.
import { beforeAll, describe, expect, it } from 'vitest';
import { MADE_WITH_AI_SECTION, watchResponse } from './fixtures';

const CID = 'UCZy_1WNgqZXMqrYeKoX-n1A';
const happy = () => (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM;
const events: Record<string, unknown>[] = [];

async function until(cond: () => unknown, ms = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
}

const navigate = (url: string, response: unknown) => {
  happy().setURL(url);
  // Like YouTube: detail.response holds the navigation's data, whose .response is the page data.
  document.dispatchEvent(new CustomEvent('yt-navigate-finish', { detail: { response: { response } } }));
};

beforeAll(async () => {
  document.addEventListener('botless:page', (e) => events.push(JSON.parse((e as CustomEvent<string>).detail)));
  await import('../src/bridge/bridge');
});

describe('bridge: channel pages', () => {
  it('attributes Shorts tiles to the channel only on the visible channel page, and marks them inferred', async () => {
    const short = (id: string) => `<ytm-shorts-lockup-view-model><a href="/shorts/${id}">s</a></ytm-shorts-lockup-view-model>`;
    // YouTube keeps the page you came from (here: home) in the DOM, hidden.
    document.body.innerHTML =
      `<ytd-browse page-subtype="home" hidden>${short('aaaaaaaaaaa')}</ytd-browse>` +
      `<ytd-browse page-subtype="channels">${short('bbbbbbbbbbb')}</ytd-browse>`;
    navigate('https://www.youtube.com/@WeRCinephiles/shorts', { metadata: { channelMetadataRenderer: { externalId: CID, title: 'We R Cinephiles' } } });

    const tile = (id: string) => document.querySelector<HTMLElement>(`[data-botless-vid="${id}"]`);
    await until(() => tile('bbbbbbbbbbb')?.dataset.botlessCid);
    expect(tile('bbbbbbbbbbb')!.dataset.botlessCid).toBe(CID);
    expect(tile('bbbbbbbbbbb')!.dataset.botlessInferred).toBe('1'); // displayed, but not learned as a fact
    expect(tile('aaaaaaaaaaa')?.dataset.botlessCid).toBeUndefined(); // the hidden home page's Short stays unattributed
  });
});

describe('bridge: search results', () => {
  const OTHER = 'UCHnyfMqiRRG1u-2MsSQLbXA';
  const short = (id: string) => `<ytm-shorts-lockup-view-model-v2><a href="/shorts/${id}">s</a></ytm-shorts-lockup-view-model-v2>`;
  const shelf = (title: string, ...ids: string[]) => `<grid-shelf-view-model><h2>${title}</h2>${ids.map(short).join('')}</grid-shelf-view-model>`;
  /** Like ytd-channel-renderer.data and a "Latest from X" ytd-shelf-renderer.data: one channel, named in a byline. */
  const about = (id: string, name: string) => ({ longBylineText: { runs: [{ text: name, navigationEndpoint: { browseEndpoint: { browseId: id } } }] } });
  const tile = (id: string) => document.querySelector<HTMLElement>(`[data-botless-vid="${id}"]`);

  it("attributes a channel's Shorts shelf that follows its channel card or its shelf, and no mixed shelf", async () => {
    // The layout seen on 2026-12-03: channel card, "Latest Shorts from X", a video, then mixed "Shorts" shelves.
    document.body.innerHTML =
      '<ytd-channel-renderer id="card"></ytd-channel-renderer>' +
      shelf('Latest Shorts from We R Cinephiles', 'ccccccccccc') +
      '<ytd-video-renderer></ytd-video-renderer>' +
      shelf('Shorts', 'ddddddddddd') +
      shelf('Shorts', 'eeeeeeeeeee') +
      // The layout seen on 2026-09-28: the channel's own shelf first.
      '<ytd-shelf-renderer id="latest"></ytd-shelf-renderer>' +
      shelf('Latest Shorts from Veritasium', 'fffffffffff') +
      // A channel that is called "Shorts", followed by a mixed shelf with that very title.
      '<ytd-channel-renderer id="odd"></ytd-channel-renderer>' +
      shelf('Shorts', 'ggggggggggg');
    Object.assign(document.getElementById('card')!, { data: about(CID, 'We R Cinephiles') });
    Object.assign(document.getElementById('latest')!, { data: about(OTHER, 'Veritasium') });
    Object.assign(document.getElementById('odd')!, { data: about(OTHER, 'Shorts') });
    navigate('https://www.youtube.com/results?search_query=We+R+Cinephiles', {});

    await until(() => tile('ccccccccccc')?.dataset.botlessCid && tile('ggggggggggg'));
    expect(tile('ccccccccccc')!.dataset.botlessCid).toBe(CID);
    expect(tile('ccccccccccc')!.dataset.botlessInferred).toBe('1');
    expect(tile('fffffffffff')!.dataset.botlessCid).toBe(OTHER);
    for (const id of ['ddddddddddd', 'eeeeeeeeeee', 'ggggggggggg']) expect(tile(id)!.dataset.botlessCid, id).toBeUndefined();
  });

  it('looks past an ad between the channel card and its Shorts shelf, and past nothing else', async () => {
    // The layout seen on 2026-12-09, signed out: channel card, an ad, "Latest Shorts from X".
    document.body.innerHTML =
      '<ytd-channel-renderer id="card"></ytd-channel-renderer>' +
      '<ytd-ad-slot-renderer></ytd-ad-slot-renderer>' +
      shelf('Latest Shorts from We R Cinephiles', 'hhhhhhhhhhh') +
      '<ytd-channel-renderer id="card2"></ytd-channel-renderer>' +
      '<ytd-video-renderer></ytd-video-renderer>' +
      shelf('Latest Shorts from Veritasium', 'iiiiiiiiiii');
    Object.assign(document.getElementById('card')!, { data: about(CID, 'We R Cinephiles') });
    Object.assign(document.getElementById('card2')!, { data: about(OTHER, 'Veritasium') });
    navigate('https://www.youtube.com/results?search_query=We+R+Cinephiles', {});

    await until(() => tile('hhhhhhhhhhh')?.dataset.botlessCid && tile('iiiiiiiiiii'));
    expect(tile('hhhhhhhhhhh')!.dataset.botlessCid).toBe(CID);
    expect(tile('hhhhhhhhhhh')!.dataset.botlessInferred).toBe('1');
    expect(tile('iiiiiiiiiii')!.dataset.botlessCid).toBeUndefined();
  });
});

describe('bridge: watch pages', () => {
  it("doesn't read a label from page data that belongs to another video", async () => {
    events.length = 0;
    document.body.innerHTML = '';
    const stale = { ...watchResponse(MADE_WITH_AI_SECTION), currentVideoEndpoint: { watchEndpoint: { videoId: 'TCp_fT90F5s' } } };
    navigate('https://www.youtube.com/watch?v=ZneqyXsgpO4', stale);
    await until(() => events.length);
    expect(events[0]).toMatchObject({ pageType: 'watch', videoId: 'ZneqyXsgpO4', disclosureSource: 'unknown' });
    expect(events[0]!.disclosure).toBeUndefined();
  });

  it('reads the label when the data is for this video', async () => {
    events.length = 0;
    const fresh = { ...watchResponse(MADE_WITH_AI_SECTION), currentVideoEndpoint: { watchEndpoint: { videoId: 'ZneqyXsgpO4' } } };
    navigate('https://www.youtube.com/watch?v=ZneqyXsgpO4', fresh);
    await until(() => events.length);
    expect(events[0]).toMatchObject({ videoId: 'ZneqyXsgpO4', disclosure: 'ai', disclosureSource: 'data' });
  });
});
