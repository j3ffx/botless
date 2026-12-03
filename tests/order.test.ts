// @vitest-environment happy-dom
// Active mode checks one tile every 3 seconds, so the order matters: of the tiles on screen, the first one in
// reading order must be checked first (they used to be checked from the bottom of the screen upwards).
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('content script with Active mode on', () => {
  it('checks the tiles on screen in reading order', async () => {
    const checked: string[] = [];
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test',
        sendMessage: vi.fn(async (msg: { type: string }) => (msg.type === 'checkPermit' ? { ok: true } : undefined)),
        onMessage: { addListener: vi.fn() },
      },
      storage: {
        local: {
          get: vi.fn(async (key: string | string[]) => (key === 'settings' ? { settings: { enabled: true, youtubeRequests: true, backgroundChecks: true } } : {})),
        },
        onChanged: { addListener: vi.fn() },
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        checked.push(JSON.parse(String(init?.body)).videoId);
        return new Response('{}', { status: 200 }); // no description in the answer: nothing gets recorded
      }),
    );
    // happy-dom lays nothing out: put every tile on screen.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 200, top: 10, bottom: 210, left: 0, right: 300, x: 0, y: 10, toJSON: () => ({}) });

    const tiles = [
      ['aaaaaaaaaaa', 'UCZy_1WNgqZXMqrYeKoX-n1A'],
      ['bbbbbbbbbbb', 'UCHnyfMqiRRG1u-2MsSQLbXA'],
      ['ccccccccccc', 'UCMOLiZpKXp-w5CNfqJObQUw'],
    ];
    document.body.innerHTML = tiles
      .map(([vid, cid]) => `<ytd-video-renderer data-botless-key="${vid}|${cid}" data-botless-vid="${vid}" data-botless-cid="${cid}"><ytd-thumbnail></ytd-thumbnail></ytd-video-renderer>`)
      .join('');

    await import('../src/content/index');
    const start = Date.now();
    while (checked.length < 3 && Date.now() - start < 3000) await new Promise((r) => setTimeout(r, 10));

    expect(checked).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc']);
  });
});
