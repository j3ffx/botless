/**
 * Background checks (opt-in, off by default): look up YouTube's AI label for channels visible on screen
 * before the user watches anything. Pure helpers only — the fetching lives in src/content/checker.ts and the
 * global rate limit in the service worker.
 *
 * One request (verified 2026-12-03, docs/YOUTUBE-DOM.md §5):
 *   POST https://www.youtube.com/youtubei/v1/next?fields=…
 *        {context:{client:{clientName:"WEB",clientVersion}}, videoId, playlistId?}
 *     -> the parts of a watch page a check reads: owner channel, the description's "How this was made" section
 *        (the AI label) and, when the channel's uploads playlist was asked for, the IDs of its other uploads.
 *        2–8 KB.
 * It is sent with `credentials: "omit"`: no cookies, so it can't touch the user's account or history.
 */
import { detectDisclosureInData } from './disclosure';
import { CHANNEL_ID_RE, VIDEO_ID_RE } from './extract';
import type { ChannelRecord, Disclosure, Override } from './types';

/**
 * Min gap between two requests across all tabs. Deliberately NOT a user setting: request rate is what bot detection
 * reacts to, so this is the safety net. The daily total is user-tunable (Settings.checkDailyLimit).
 */
export const CHECK_SPACING_MS = 3000;
/** Pause after YouTube answers 429/403/5xx. */
export const CHECK_BACKOFF_MS = 15 * 60_000;
/** Used only if the page's own client version can't be read. */
export const FALLBACK_CLIENT_VERSION = '2.20261202.00.00';
/** Uploads kept per channel from one answer (YouTube sends up to about 100). */
export const MAX_UPLOADS = 100;

/**
 * What a channel needs next:
 *  'video'   — nothing known yet: check the video on the tile.
 *  'confirm' — one label, and the videos seen can't settle it: check one more of its videos. Either exactly one
 *              video was seen and it was labeled (one label alone only makes it Inconclusive), or two were
 *              seen and only one was labeled, when two of three would be enough for "Probably AI" (`aiRatio`,
 *              the labeled share from the settings).
 *  null      — enough data already, or the user marked it themselves. Never more than three checks a channel.
 */
export type CheckNeed = 'video' | 'confirm' | null;

export function checkNeed(record: ChannelRecord | undefined, override: Override | undefined, aiRatio: number): CheckNeed {
  if (override) return null;
  const flags = record ? Object.values(record.videos) : [];
  if (flags.length === 0) return 'video';
  if (flags.length === 1 && flags[0] === 1) return 'confirm';
  if (flags.length === 2 && flags.filter((f) => f === 1).length === 1 && 2 / 3 >= aiRatio) return 'confirm';
  return null;
}

/**
 * A channel's "Uploads" playlist lists every public video and Short it posted, newest first. Its ID is the
 * channel's with `UU` in place of `UC`. Asking `next` for a video *in* that playlist returns the usual answer
 * plus the uploads around it, so a first label can be confirmed without another lookup.
 */
export const uploadsPlaylistId = (channelId: string): string => `UU${channelId.slice(2)}`;

/**
 * The parts of a `next` answer a check reads, in the `fields` syntax every Google API accepts: the owner, the
 * uploads around the video (only present when a playlist was asked for), and the description's header and
 * "How this was made" section. YouTube then sends 2–8 KB instead of 330–560 KB. The section is asked for
 * whole, so a change inside it still reaches disclosure.ts.
 */
export const NEXT_FIELDS =
  'contents(twoColumnWatchNextResults(' +
  'results(results(contents(videoSecondaryInfoRenderer(owner(videoOwnerRenderer(title,navigationEndpoint(browseEndpoint(browseId)))))))),' +
  'playlist(playlist(playlistId,contents(playlistPanelVideoRenderer(videoId))))' +
  ')),' +
  'engagementPanels(engagementPanelSectionListRenderer(content(structuredDescriptionContentRenderer(items(' +
  'videoDescriptionHeaderRenderer(channel,channelNavigationEndpoint(browseEndpoint(browseId))),' +
  'howThisWasMadeSectionViewModel)))))';

export function nextRequestBody(videoId: string, clientVersion: string, playlistId?: string): string {
  // English UI so the text fallback in disclosure.ts applies; the help-article ID match is language independent anyway.
  const context = { client: { clientName: 'WEB', clientVersion, hl: 'en', gl: 'US' } };
  return JSON.stringify(playlistId ? { context, videoId, playlistId } : { context, videoId });
}

export interface CheckResult {
  channelId: string | null;
  channelName?: string;
  /** null = response had no description section at all (format changed): record nothing. */
  disclosure: Disclosure | null;
  /** The owner's other uploads around this video, newest first. Empty unless its uploads playlist came back. */
  uploads: string[];
}

type Obj = Record<string, any>;

export function parseNextResponse(json: unknown): CheckResult {
  const watch = (json as Obj)?.contents?.twoColumnWatchNextResults;
  const contents = watch?.results?.results?.contents;
  let owner: Obj | undefined;
  if (Array.isArray(contents)) {
    for (const c of contents) {
      owner = c?.videoSecondaryInfoRenderer?.owner?.videoOwnerRenderer;
      if (owner) break;
    }
  }
  // The description's header names the channel too: a second source if the owner block moves.
  const header = owner ? undefined : descriptionHeader(json);
  const id = owner?.navigationEndpoint?.browseEndpoint?.browseId ?? header?.channelNavigationEndpoint?.browseEndpoint?.browseId;
  const name = owner?.title?.runs?.[0]?.text ?? header?.channel?.simpleText;
  const channelId = typeof id === 'string' && CHANNEL_ID_RE.test(id) ? id : null;
  const { disclosure, found } = detectDisclosureInData(json);
  return {
    channelId,
    channelName: typeof name === 'string' ? name : undefined,
    disclosure: found ? disclosure : null,
    uploads: channelId ? uploadsOf(watch?.playlist?.playlist, channelId) : [],
  };
}

function descriptionHeader(json: unknown): Obj | undefined {
  const panels = (json as Obj)?.engagementPanels;
  if (!Array.isArray(panels)) return undefined;
  for (const p of panels) {
    const items = p?.engagementPanelSectionListRenderer?.content?.structuredDescriptionContentRenderer?.items;
    if (!Array.isArray(items)) continue;
    for (const item of items) if (item?.videoDescriptionHeaderRenderer) return item.videoDescriptionHeaderRenderer;
  }
  return undefined;
}

/**
 * Video IDs of the playlist panel, but only if it is the owner's own uploads playlist: YouTube returns whatever
 * playlist was asked for, even one the video isn't in (a tile can name another channel than the video's owner).
 */
function uploadsOf(playlist: Obj | undefined, ownerId: string): string[] {
  if (playlist?.playlistId !== uploadsPlaylistId(ownerId) || !Array.isArray(playlist.contents)) return [];
  const ids = new Set<string>();
  for (const c of playlist.contents) {
    const id = c?.playlistPanelVideoRenderer?.videoId;
    if (typeof id === 'string' && VIDEO_ID_RE.test(id)) ids.add(id);
    if (ids.size >= MAX_UPLOADS) break;
  }
  return [...ids];
}

/** The newest upload we haven't checked for this channel yet. */
export function pickConfirmVideo(uploads: string[], record: ChannelRecord | undefined): string | null {
  return uploads.find((id) => !(record && id in record.videos)) ?? null;
}
