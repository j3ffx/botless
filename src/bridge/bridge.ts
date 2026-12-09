/**
 * MAIN-world bridge. Runs in YouTube's own JS context (manifest `"world": "MAIN"`), because the channel
 * IDs we need live in JS properties on YouTube's elements (`el.data`, `el.rawProps`), which the isolated
 * content-script world cannot see. This script has NO chrome.* access and makes NO network requests.
 *
 * It only:
 *   1. Stamps renderer elements with `data-botless-vid` / `data-botless-cid` / `data-botless-key` attributes
 *      (plus `data-botless-inferred` when the channel was inferred from context rather than read from data).
 *      DOM attributes are shared across worlds, so the content script reads them from there.
 *   2. Reports the current page (video, channel, official AI disclosure) as a JSON-string CustomEvent.
 *      Strings are used because object `detail`s do not reliably cross the world boundary.
 */
import { detectDisclosureInData, detectDisclosureInDom } from '../shared/disclosure';
import {
  CHANNEL_ID_RE,
  channelIdFromChannelPage,
  channelIdFromRendererData,
  channelNameFromChannelPage,
  soleChannel,
  videoIdFromHref,
  videoIdFromRendererData,
  watchVideoIdOf,
} from '../shared/extract';
import type { PageInfo, PageType } from '../shared/types';

/** Leaf renderers that represent one video tile. Wrappers (ytd-rich-item-renderer) are handled by the content script. */
const TILE_SELECTOR = [
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-rich-grid-media',
  'ytd-playlist-video-renderer',
  'ytd-playlist-panel-video-renderer',
  'ytd-reel-item-renderer',
  'yt-lockup-view-model',
  'ytm-shorts-lockup-view-model-v2',
  'ytm-shorts-lockup-view-model:not(ytm-shorts-lockup-view-model-v2 *)',
].join(',');

const AD_SELECTOR = 'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-video-renderer';
const LINK_SELECTOR = 'a[href*="/watch?v="], a[href*="/shorts/"]';
const SHORTS_TILE = /^YTM-SHORTS-LOCKUP|^YTD-REEL-ITEM/;
/** What a "Latest Shorts from X" shelf directly follows in search results. */
const SHORTS_SHELF_INTRO = /^YTD-(?:SHELF|CHANNEL)-RENDERER$/;

type AnyEl = HTMLElement & { data?: unknown; __data?: { data?: unknown }; rawProps?: { data?: unknown } };

function rendererData(el: AnyEl): unknown {
  try {
    if (el.data && typeof el.data === 'object') return el.data;
    if (el.__data?.data) return el.__data.data;
    const d = el.rawProps?.data;
    return typeof d === 'function' ? (d as () => unknown)() : d;
  } catch {
    return undefined;
  }
}

function stamp(el: AnyEl): boolean {
  const link = el.querySelector(LINK_SELECTOR);
  const href = link?.getAttribute('href') ?? '';
  // YouTube recycles tile elements while scrolling; a changed href means a new video in the same element.
  if (href && el.dataset.botlessHref === href) return false;
  if (el.closest(AD_SELECTOR)) return false;

  const data = rendererData(el);
  const vid = videoIdFromRendererData(data) ?? videoIdFromHref(href);
  const shortsTile = SHORTS_TILE.test(el.tagName);
  const dataCid = channelIdFromRendererData(data);
  const cid = dataCid ?? (shortsTile ? contextChannelId(el) : null);
  // Inferred from the page around the tile: good enough to badge it, not to be remembered as a fact.
  if (cid && !dataCid) el.dataset.botlessInferred = '1';
  else delete el.dataset.botlessInferred;
  // Classic tiles sometimes get their data a tick after their href: drop any stale stamp from the
  // element's previous video and retry on a later pass (botlessHref stays unset so we come back).
  if ((!vid && !cid) || (!cid && !shortsTile)) {
    if (el.dataset.botlessKey) {
      delete el.dataset.botlessKey;
      delete el.dataset.botlessVid;
      delete el.dataset.botlessCid;
      delete el.dataset.botlessInferred;
      return true;
    }
    return false;
  }

  const key = `${vid ?? ''}|${cid ?? ''}`;
  // A channel-less Shorts tile may gain a channel once the page info arrives, so keep retrying it.
  if (href && cid) el.dataset.botlessHref = href;
  if (el.dataset.botlessKey === key) return false;
  if (vid) el.dataset.botlessVid = vid;
  else delete el.dataset.botlessVid;
  if (cid) el.dataset.botlessCid = cid;
  else delete el.dataset.botlessCid;
  el.dataset.botlessKey = key;
  return true;
}

/**
 * Shorts tiles carry no channel data (docs/YOUTUBE-DOM.md §2). Infer it only where the context is unambiguous:
 *  1. On a channel's own page, every Shorts tile belongs to that channel.
 *  2. In search, a "Latest Shorts from X" shelf follows X's "Latest from X" shelf or X's channel card, with at
 *     most ads in between; accept it when that element is about exactly one channel and the Shorts shelf's title names that channel.
 */
// Channel-less Shorts tiles are retried on every scan, so never walk the same shelf data twice.
// Keyed by the data object itself: when YouTube swaps a shelf's data, the old entry is simply unreachable.
const soleCache = new WeakMap<object, ReturnType<typeof soleChannel>>();
function soleChannelCached(data: unknown): ReturnType<typeof soleChannel> {
  if (!data || typeof data !== 'object') return null;
  if (!soleCache.has(data)) soleCache.set(data, soleChannel(data));
  return soleCache.get(data)!;
}

function contextChannelId(el: Element): string | null {
  // YouTube keeps pages you navigated away from (home, subscriptions…) in the DOM, hidden: only the visible
  // channel page counts (ytd-browse[page-subtype], verified 2026-09-30).
  if (
    lastInfo?.pageType === 'channel' &&
    lastInfo.channelId &&
    lastInfo.url === location.href &&
    el.closest('ytd-browse[page-subtype="channels"]:not([hidden])')
  ) {
    return lastInfo.channelId;
  }
  const shelf = el.closest('grid-shelf-view-model');
  let prev = shelf?.previousElementSibling as AnyEl | null | undefined;
  // YouTube may slip an ad between the two (seen 2026-12-09): it says nothing about whose shelf this is.
  while (prev?.tagName === 'YTD-AD-SLOT-RENDERER') prev = prev.previousElementSibling as AnyEl | null;
  // X's "Latest from X" shelf or, when X has none, X's channel card (verified 2026-12-03): both name one channel.
  if (!shelf || !prev || !SHORTS_SHELF_INTRO.test(prev.tagName)) return null;
  const sole = soleChannelCached(rendererData(prev));
  if (!sole?.name) return null;
  const title = (shelf.querySelector('yt-shelf-header-layout, yt-section-header-view-model, h2')?.textContent ?? '').trim().toLowerCase();
  const name = sole.name.trim().toLowerCase();
  // "Latest Shorts from X" names X among other words. A mixed shelf titled just "Shorts" must not go to a channel
  // that happens to be called "Shorts".
  return name && title.includes(name) && title !== name ? sole.id : null;
}

function scan(): void {
  const tiles = document.querySelectorAll<AnyEl>(TILE_SELECTOR);
  for (const el of tiles) stamp(el);
  document.dispatchEvent(new CustomEvent('botless:scan'));
}

// ---- Debounced observer: never do work inside the MutationObserver callback itself. ----

let scheduled = false;
function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    const run = () => {
      scheduled = false;
      scan();
    };
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 400 });
    else run();
  }, 150);
}

const isOurs = (n: Node): boolean => n instanceof Element && (n.classList.contains('botless-badge') || n.classList.contains('botless-owner'));

new MutationObserver((records) => {
  for (const r of records) {
    if (r.type === 'attributes') return schedule();
    for (const n of r.addedNodes) if (!isOurs(n)) return schedule();
  }
}).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });

// ---- Page info ----

function pageTypeFromPath(path: string): PageType {
  if (path === '/watch') return 'watch';
  if (path.startsWith('/shorts/')) return 'shorts';
  if (path.startsWith('/@') || path.startsWith('/channel/') || path.startsWith('/c/') || path.startsWith('/user/')) return 'channel';
  return 'other';
}

interface NavData {
  response?: unknown;
  playerResponse?: { videoDetails?: { videoId?: string; channelId?: string; author?: string } };
}

type WinExtras = { ytInitialData?: unknown; ytInitialPlayerResponse?: NavData['playerResponse'] };

function currentNavData(detail?: { response?: NavData }): NavData {
  if (detail?.response) return detail.response;
  const pm = document.querySelector('ytd-page-manager') as (Element & { getCurrentData?: () => NavData }) | null;
  try {
    const d = pm?.getCurrentData?.();
    if (d?.response || d?.playerResponse) return d;
  } catch {
    /* fall through */
  }
  const w = window as unknown as WinExtras;
  return { response: w.ytInitialData, playerResponse: w.ytInitialPlayerResponse };
}

function playerVideoDetails(pageType: PageType): NavData['playerResponse'] {
  const player = document.querySelector(pageType === 'shorts' ? '#shorts-player' : '#movie_player') as
    | (Element & { getPlayerResponse?: () => NavData['playerResponse'] })
    | null;
  try {
    return player?.getPlayerResponse?.();
  } catch {
    return undefined;
  }
}

let lastInfo: PageInfo | null = null;
let domRetry: ReturnType<typeof setTimeout> | undefined;

function emit(info: PageInfo): void {
  lastInfo = info;
  document.dispatchEvent(new CustomEvent('botless:page', { detail: JSON.stringify(info) }));
  if (info.pageType === 'channel') schedule(); // Shorts tiles can now be attributed to this channel
}

function readPage(detail?: { response?: NavData }): void {
  clearTimeout(domRetry);
  // Background checks must present the same web client version as the page (it changes every few days).
  const ytcfg = (window as unknown as { ytcfg?: { get?: (k: string) => unknown } }).ytcfg;
  const clientVersion = ytcfg?.get?.('INNERTUBE_CLIENT_VERSION');
  if (typeof clientVersion === 'string') document.documentElement.dataset.botlessClient = clientVersion;
  const url = location.href;
  const pageType = pageTypeFromPath(location.pathname);
  const nav = currentNavData(detail);
  const info: PageInfo = { pageType, url };

  if (pageType === 'watch' || pageType === 'shorts') {
    const urlVid = videoIdFromHref(url);
    let vd = nav.playerResponse?.videoDetails;
    if (!vd || vd.videoId !== urlVid) vd = playerVideoDetails(pageType)?.videoDetails;
    if (vd?.videoId === urlVid && vd?.channelId && CHANNEL_ID_RE.test(vd.channelId)) {
      info.videoId = vd.videoId;
      info.channelId = vd.channelId;
      info.channelName = vd.author;
    } else if (urlVid) {
      info.videoId = urlVid;
    }
    // Data left over from the previous video (a stale getCurrentData() on the request-page / load paths) must
    // not be read as this video's label. Watch responses say which video they're for; Shorts responses don't.
    const dataVid = watchVideoIdOf(nav.response);
    const { disclosure, found } = !dataVid || dataVid === urlVid ? detectDisclosureInData(nav.response) : { disclosure: 'none' as const, found: false };
    if (found) {
      info.disclosure = disclosure;
      info.disclosureSource = 'data';
    } else {
      // Data shape unknown/changed: fall back to the rendered description once it has had time to update.
      info.disclosureSource = 'unknown';
      domRetry = setTimeout(() => {
        if (location.href !== url) return;
        const scope = document.querySelector(pageType === 'watch' ? 'ytd-watch-metadata' : 'ytd-shorts') ?? document;
        // The Shorts player can hold neighbouring reels: with several sections we can't tell which is this video's.
        if (pageType === 'shorts' && scope.querySelectorAll('how-this-was-made-section-view-model').length > 1) return;
        const disclosure = detectDisclosureInDom(scope);
        if (disclosure === null) return; // nothing rendered: unknown, so record nothing rather than "no label"
        emit({ ...info, disclosure, disclosureSource: 'dom' });
      }, 2000);
    }
  } else if (pageType === 'channel') {
    info.channelId = channelIdFromChannelPage(nav.response) ?? undefined;
    info.channelName = channelNameFromChannelPage(nav.response);
  }
  emit(info);
}

document.addEventListener('yt-navigate-finish', (e) => readPage((e as CustomEvent).detail));
document.addEventListener('botless:request-page', () => (lastInfo && lastInfo.url === location.href ? emit(lastInfo) : readPage()));
// Safety net for the very first load in case yt-navigate-finish fired before we attached.
window.addEventListener('load', () => setTimeout(() => lastInfo?.url !== location.href && readPage(), 1000));

