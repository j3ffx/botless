/**
 * Opt-in background checks (off by default; switch in the popup). Looks up YouTube's AI label for channels whose
 * tiles are on screen, so verdicts appear before the user watches anything. Pure parsing lives in
 * src/shared/check.ts; this file only schedules and fetches.
 *
 * - One request at a time per tab, newest offer first.
 * - Every request first asks the service worker for a slot: it spaces requests across ALL tabs and
 *   enforces the daily cap and back-off.
 * - Requests go to www.youtube.com only, with `credentials: "omit"` (no cookies → not tied to the account,
 *   can't touch watch history or recommendations) and `redirect: "error"` (a redirect, e.g. to a consent or
 *   bot-check page, fails instead of sending a request to another host).
 * - Any failure (HTTP error, redirect, network error, unreadable answer) is reported so the service worker
 *   pauses checks for every tab.
 * - Results are recorded exactly like a watched video (`observe`), so the normal scoring applies.
 * - A first label is confirmed with one more of the channel's videos. Its uploads come back with the first
 *   answer when the tile names its channel (2 requests in all); a tile that doesn't (a Short) costs one more.
 *   If that second video has no label, a third one settles it (checkNeed).
 */
import {
  checkNeed,
  FALLBACK_CLIENT_VERSION,
  NEXT_FIELDS,
  nextRequestBody,
  parseNextResponse,
  pickConfirmVideo,
  uploadsPlaylistId,
  type CheckResult,
} from '../shared/check';
import type { ChannelSummary, CheckPermit, SwRequest } from '../shared/messages';
import type { ChannelRecord, Override } from '../shared/types';

const MAX_PENDING = 40;

export interface CheckerDeps {
  send: (msg: SwRequest) => Promise<any>;
  record: (channelId: string) => ChannelRecord | undefined;
  override: (channelId: string) => Override | undefined;
  /** The labeled share needed for "Probably AI" (settings): decides whether a third video is worth a request. */
  aiRatio: () => number;
  /** Enabled, opted in, extension still connected, tab visible. */
  active: () => boolean;
}

/**
 * 'video'   — check this video. channelId null = a tile that doesn't say its channel (Shorts): the check reveals it.
 * 'uploads' — the channel has a labeled video and we don't know its other uploads: ask again for that
 *             video, this time with the channel's uploads playlist, to learn which video can confirm the label.
 */
type Job = { kind: 'video'; videoId: string; channelId: string | null } | { kind: 'uploads'; videoId: string; channelId: string };

export function createChecker(deps: CheckerDeps) {
  /** Tiles on screen: videoId -> channelId (null if unknown), insertion order = offer order (newest last). */
  const pending = new Map<string, string | null>();
  /** Videos picked to confirm a label: videoId -> channelId. Served first. */
  const confirmVideos = new Map<string, string>();
  /** Channels with a label to confirm, waiting for a video to do it. */
  const confirms = new Set<string>();
  /** Videos this tab already checked (or failed to): never retried in this tab. */
  const tried = new Set<string>();
  /** Other uploads of channels with a label, newest first: where confirmation videos come from. */
  const uploads = new Map<string, string[]>();
  /** Channels whose uploads this tab already asked for, with any request: once per tab. */
  const asked = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  /**
   * True while the page is being left (reload, full navigation). The browser then aborts our fetch, which
   * says nothing about YouTube: reporting it would pause checks in every tab for CHECK_BACKOFF_MS.
   */
  let leaving = false;
  addEventListener('pagehide', () => (leaving = true));
  addEventListener('pageshow', () => (leaving = false)); // back from the back/forward cache

  /**
   * Redirected, offline, blocked by another extension, or not JSON (e.g. a consent page): back off. Reported a
   * moment later, and only if the page is still here: for a typed URL or a bookmark, Chrome rejects the aborted
   * fetch before pagehide fires, and a page being left never runs the timer.
   */
  const networkFailed = (): void => {
    setTimeout(() => {
      if (!leaving) void deps.send({ type: 'checkFailed', status: 0 });
    }, 1000);
  };

  const clientVersion = () => document.documentElement.dataset.botlessClient || FALLBACK_CLIENT_VERSION;

  function kick(delayMs = 0): void {
    if (timer !== undefined || running) return;
    timer = setTimeout(() => {
      timer = undefined;
      void run();
    }, delayMs);
  }

  /**
   * Records from the service worker's replies. The page's copy (deps.record) only catches up when
   * chrome.storage.onChanged fires, which can be after the reply: judging by it alone dropped every confirmation.
   */
  const replied = new Map<string, ChannelRecord>();
  const latest = (channelId: string): ChannelRecord | undefined => {
    const page = deps.record(channelId);
    const mine = replied.get(channelId);
    return mine && (!page || mine.lastSeen > page.lastSeen) ? mine : page;
  };
  const need = (channelId: string) => checkNeed(latest(channelId), deps.override(channelId), deps.aiRatio());
  const unseen = (videoId: string, channelId: string): boolean => !tried.has(videoId) && !(videoId in (latest(channelId)?.videos ?? {}));

  /** How to confirm a channel's label, cheapest first; null if nothing can (any more) in this tab. */
  function confirmJob(channelId: string): Job | null {
    const record = latest(channelId);
    // 1. One of its uploads, known from an earlier answer.
    const known = pickConfirmVideo((uploads.get(channelId) ?? []).filter((id) => !tried.has(id)), record);
    if (known) return { kind: 'video', videoId: known, channelId };
    // 2. Another of its videos that is on screen anyway.
    for (const [videoId, cid] of pending) {
      if (cid !== channelId || !unseen(videoId, channelId)) continue;
      pending.delete(videoId);
      return { kind: 'video', videoId, channelId };
    }
    // 3. Ask which uploads it has, around the video that carried the label.
    const labeled = Object.entries(record?.videos ?? {}).find(([, flag]) => flag === 1)?.[0];
    if (labeled && !asked.has(channelId)) return { kind: 'uploads', videoId: labeled, channelId };
    return null;
  }

  function takeNext(): Job | null {
    for (const [videoId, channelId] of confirmVideos) {
      confirmVideos.delete(videoId);
      if (!tried.has(videoId) && need(channelId) === 'confirm') return { kind: 'video', videoId, channelId };
    }
    for (const channelId of confirms) {
      confirms.delete(channelId);
      const job = need(channelId) === 'confirm' ? confirmJob(channelId) : null;
      if (job) return job;
    }
    for (const [videoId, channelId] of [...pending].reverse()) {
      if (!pending.delete(videoId)) continue; // already taken to confirm another tile's channel
      if (channelId === null) {
        if (!tried.has(videoId)) return { kind: 'video', videoId, channelId: null };
        continue;
      }
      const n = need(channelId);
      if (n === 'video' && !tried.has(videoId)) return { kind: 'video', videoId, channelId };
      if (n === 'confirm') {
        // e.g. a channel left at "1 labeled video" by an earlier session. This tile may be the video to confirm it.
        const job = unseen(videoId, channelId) ? ({ kind: 'video', videoId, channelId } as const) : confirmJob(channelId);
        if (job) return job;
      }
    }
    return null;
  }

  function requeue(job: Job): void {
    if (job.kind === 'uploads') confirms.add(job.channelId);
    else if (job.channelId !== null && need(job.channelId) === 'confirm') confirmVideos.set(job.videoId, job.channelId);
    else pending.set(job.videoId, job.channelId);
  }

  /** Anything but a well-formed answer (no answer, an error) means "not now": never retry in a tight loop. */
  async function permit(): Promise<CheckPermit> {
    const p = (await deps.send({ type: 'checkPermit' })) as Partial<CheckPermit> | undefined;
    if (p?.ok === true) return { ok: true };
    if (p?.ok === false && typeof p.retryAfterMs === 'number' && p.retryAfterMs > 0) return p as CheckPermit;
    return { ok: false, retryAfterMs: 60_000, reason: 'off' };
  }

  /**
   * Ask only for the fields a check reads (NEXT_FIELDS). If YouTube ever refuses the list (400), this tab goes
   * back to whole answers, which parse the same way.
   */
  let trimmed = true;

  async function fetchVideo(videoId: string, playlistId?: string): Promise<CheckResult | 'retry' | null> {
    tried.add(videoId);
    const fields = trimmed ? `&fields=${encodeURIComponent(NEXT_FIELDS)}` : '';
    try {
      const res = await fetch(`https://www.youtube.com/youtubei/v1/next?prettyPrint=false${fields}`, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        body: nextRequestBody(videoId, clientVersion(), playlistId),
      });
      if (res.status === 400 && trimmed) {
        trimmed = false;
        tried.delete(videoId);
        return 'retry';
      }
      if (!res.ok) {
        void deps.send({ type: 'checkFailed', status: res.status });
        return null;
      }
      return parseNextResponse(await res.json());
    } catch {
      networkFailed();
      return null;
    }
  }

  async function saveResult(videoId: string, fallbackChannel: string | null, r: CheckResult): Promise<void> {
    // Only a labeled video can lead to a confirmation, so only then are the channel's uploads worth keeping.
    if (r.channelId && r.uploads.length && r.disclosure === 'ai') uploads.set(r.channelId, r.uploads);
    if (r.disclosure === null) return; // unknown response format: record nothing rather than a false "no label"
    const channelId = r.channelId ?? fallbackChannel; // the response's owner wins (it's authoritative)
    if (!channelId) return;
    // Channel-less tile (Short): remember which channel it belongs to, so the tile can be judged from now on.
    if (fallbackChannel === null) void deps.send({ type: 'learnVideos', pairs: [[videoId, channelId]] });
    const summary = (await deps.send({
      type: 'observe',
      channelId,
      name: r.channelName,
      videoId,
      labeled: r.disclosure === 'ai',
    })) as ChannelSummary | undefined;
    if (summary?.record) replied.set(channelId, summary.record);
    if (summary && checkNeed(summary.record, summary.override, deps.aiRatio()) === 'confirm') confirms.add(channelId);
  }

  /** Returns how long to wait before the next job. */
  async function process(job: Job): Promise<number> {
    const p = await permit();
    if (!p.ok) {
      requeue(job);
      return p.retryAfterMs;
    }
    // The channel's uploads ride along with the first request that names it; later ones don't ask again.
    const channelId = job.channelId !== null && !asked.has(job.channelId) ? job.channelId : null;
    if (channelId) asked.add(channelId);
    const r = await fetchVideo(job.videoId, channelId ? uploadsPlaylistId(channelId) : undefined);
    if (r === 'retry') {
      if (channelId) asked.delete(channelId);
      requeue(job); // with its own slot, like any other request
    } else if (r) await saveResult(job.videoId, job.channelId, r);
    return 0;
  }

  async function run(): Promise<void> {
    if (!deps.active()) return; // resumes on the next offer / visibility change
    const job = takeNext();
    if (!job) return;
    running = true;
    let delay = 0;
    try {
      delay = await process(job);
    } finally {
      running = false;
    }
    if (pending.size || confirms.size || confirmVideos.size) kick(delay);
  }

  return {
    /** A tile whose channel may need a check is on screen. */
    offer(videoId: string, channelId: string | null): void {
      if (tried.has(videoId)) return;
      pending.delete(videoId);
      pending.set(videoId, channelId);
      if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value!);
      kick();
    },
    resume(): void {
      if (pending.size || confirms.size || confirmVideos.size) kick();
    },
    stop(): void {
      clearTimeout(timer);
      timer = undefined;
      pending.clear();
      confirms.clear();
      confirmVideos.clear();
    },
  };
}
