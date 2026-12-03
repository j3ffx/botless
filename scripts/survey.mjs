// Measures how common YouTube's "Made with AI" label is on REAL YouTube, so the answer to "is there more of it
// than before?" is a number. It wanders like a signed-out visitor: the Shorts feed, everyday searches, and
// chains of "up next" recommendations. Manual only, never in CI: it talks to youtube.com. Zero dependencies.
//
//   node scripts/survey.mjs                     # the everyday walk: ~310 requests, about 16 minutes
//   node scripts/survey.mjs --quick             # a third of it, about 5 minutes
//   node scripts/survey.mjs --ai --channels     # also: searches about AI, and how consistently channels label
//   node scripts/survey.mjs --resume FILE       # continue an interrupted run
//
// Same manners as Active mode: no cookies, one request every 3 seconds, only the fields it reads, and it stops
// at the first sign of push-back (anything but HTTP 200). Don't run it many times in a row, and not over a VPN.
// Raw rows go to dist-test/survey-<date>.jsonl (git-ignored); results worth keeping go to docs/SURVEY.md.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Help-center articles the label links to. Keep in step with src/shared/disclosure.ts (a test compares them). */
export const AI_ANSWER_IDS = ['15447836', '14328491'];
export const AUTODUB_ANSWER_IDS = ['15569972'];

const SPACING_MS = 3000;
/** Used only if youtube.com's current version can't be read; any recent one works. */
const FALLBACK_CLIENT_VERSION = '2.20261202.00.00';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

/** What a visitor might type on an ordinary day. Changing this list changes what is measured: keep it. */
export const SEARCHES = [
  'music', 'news today', 'funny videos', 'cooking recipes', 'minecraft', 'workout at home', 'relaxing music',
  'history documentary', 'bedtime stories for kids', 'motivational speech', 'cute animals', 'movie recap',
  'football highlights', 'how to tie a tie', 'space documentary', 'true crime', 'lofi hip hop', 'nursery rhymes',
  'life hacks', 'travel vlog',
];
export const AI_SEARCHES = [
  'ai generated video', 'sora ai', 'veo 3', 'ai short film', 'ai music', 'ai cat', 'ai animals', 'ai history',
  'ai cover song', 'made with ai',
];

const DESCRIPTION =
  'engagementPanels(engagementPanelSectionListRenderer(content(structuredDescriptionContentRenderer(items(' +
  'videoDescriptionHeaderRenderer(title,channel,publishDate,channelNavigationEndpoint(browseEndpoint(browseId))),' +
  'howThisWasMadeSectionViewModel)))))';
const WATCH = 'contents(twoColumnWatchNextResults(results(results(contents(videoPrimaryInfoRenderer(badges))))';

// ---- Pure helpers (tests/survey.test.ts) ----

function walk(root, visit, budget = 800_000) {
  const stack = [root];
  while (stack.length && budget-- > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    const children = [];
    for (const [k, v] of Object.entries(node)) {
      if (visit(k, v) === false) continue;
      if (v && typeof v === 'object') children.push(v);
    }
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]); // keeps document order
  }
}

const strings = (node, out = [], depth = 0) => {
  if (depth > 14 || node == null) return out;
  if (typeof node === 'string') out.push(node);
  else if (typeof node === 'object') for (const v of Object.values(node)) strings(v, out, depth + 1);
  return out;
};

/**
 * What a `next` answer says about a video: `label` is 'ai', 'auto-dubbed', 'other' (a "How this was made" section
 * this script doesn't know: look at `sections`), 'none', or null when the answer has no description at all.
 * `badge` is true when the "AI" badge under the player came with it (the more visible tier, since 2026-05).
 */
export function parseLabel(json) {
  const r = { label: null, sections: [], badge: false };
  let found = false;
  walk(json, (k, v) => {
    if (k === 'structuredDescriptionContentRenderer') found = true;
    if (k === 'videoDescriptionHeaderRenderer' && v) {
      r.title = (v.title?.runs ?? []).map((x) => x.text).join('');
      r.channelName = v.channel?.simpleText;
      r.channelId = v.channelNavigationEndpoint?.browseEndpoint?.browseId;
      r.published = v.publishDate?.simpleText;
    }
    // Only the watched video's own badges: tiles of other videos in the same answer have theirs too.
    if (k === 'videoPrimaryInfoRenderer' && Array.isArray(v?.badges)) {
      r.badge = v.badges.some((b) => /^AI\b/.test(b?.metadataBadgeRenderer?.accessibilityData?.label ?? b?.metadataBadgeRenderer?.label ?? ''));
    }
    if (k === 'howThisWasMadeSectionViewModel' && v) {
      const ids = strings(v).map((s) => /support\.google\.com\/youtube\/answer\/(\d+)/.exec(s)?.[1]).filter(Boolean);
      r.sections.push({ header: v.bodyHeader?.content ?? '', ids: [...new Set(ids)] });
      return false;
    }
  });
  if (!found && !r.sections.length) return r;
  const has = (list) => r.sections.some((s) => s.ids.some((id) => list.includes(id)));
  r.label = has(AI_ANSWER_IDS) ? 'ai' : has(AUTODUB_ANSWER_IDS) ? 'auto-dubbed' : r.sections.length ? 'other' : 'none';
  return r;
}

/** Video tiles anywhere in an answer: { id, short, channelId? }, in page order, once each. */
export function tilesOf(json) {
  const out = new Map();
  const add = (id, short) => typeof id === 'string' && /^[\w-]{11}$/.test(id) && !out.has(id) && out.set(id, { id, short });
  walk(json, (k, v) => {
    if (!v || typeof v !== 'object') return;
    if (k === 'videoRenderer' || k === 'compactVideoRenderer') {
      add(v.videoId, /\/shorts\//.test(v.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url ?? ''));
      return false;
    }
    if (k === 'lockupViewModel' && v.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
      add(v.contentId, false);
      return false;
    }
    if (k === 'shortsLockupViewModel') {
      add(v.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId, true);
      return false;
    }
  });
  return [...out.values()];
}

/** 95% Wilson interval for k of n: small samples deserve honest error bars. */
export function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

const pct = (x) => `${(100 * x).toFixed(1)}%`;

/** The summary table (Markdown), from the rows of one run. */
export function summarize(rows) {
  const line = (name, sub) => {
    const read = sub.filter((r) => r.label !== null);
    const n = read.length, ai = read.filter((r) => r.label === 'ai').length;
    const [lo, hi] = wilson(ai, n);
    const dub = read.filter((r) => r.label === 'auto-dubbed').length, badge = read.filter((r) => r.badge).length;
    return `| ${name} | ${n} | ${ai} | ${n ? pct(ai / n) : '–'} | ${n ? `${pct(lo)}–${pct(hi)}` : '–'} | ${badge} | ${n ? pct(dub / n) : '–'} |`;
  };
  const once = (list) => [...new Map(list.map((r) => [r.id, r])).values()];
  const everyday = once(rows.filter((r) => ['shorts', 'search', 'walk'].includes(r.phase)));
  const out = [
    '| Where | Videos | "Made with AI" | Share | 95% interval | with the "AI" badge | Auto-dubbed |',
    '|---|---|---|---|---|---|---|',
    line('Shorts feed', rows.filter((r) => r.phase === 'shorts')),
    line('Everyday searches', rows.filter((r) => r.phase === 'search')),
    line('"Up next" walks', rows.filter((r) => r.phase === 'walk')),
    line('**All of the above** (each video once)', everyday),
  ];
  if (rows.some((r) => r.phase === 'ai')) out.push(line('Searches about AI', rows.filter((r) => r.phase === 'ai')));
  const perChannel = new Map();
  for (const r of rows.filter((x) => x.phase === 'channels' && x.label !== null)) perChannel.set(r.of, [...(perChannel.get(r.of) ?? []), r.label === 'ai']);
  if (perChannel.size) {
    const all = [...perChannel.values()];
    const share = (f) => all.filter(f).length;
    out.push(
      '',
      `Channels with one labeled video, ${all.length} of them, up to 5 other recent uploads each: ` +
        `${share((v) => v.every(Boolean))} label all of them, ${share((v) => !v.some(Boolean))} none, ` +
        `${share((v) => v.some(Boolean) && !v.every(Boolean))} some. The newest other upload is labeled for ${share((v) => v[0])}.`,
    );
  }
  const unknown = rows.flatMap((r) => (r.label === 'other' ? r.sections.map((s) => `"${s.header}" (${s.ids.join(', ') || 'no link'})`) : []));
  if (unknown.length) out.push('', `Sections this script doesn't know: ${[...new Set(unknown)].join('; ')}`);
  return out.join('\n');
}

// ---- The walk ----

async function main(argv) {
  const flag = (name) => argv.includes(name);
  const quick = flag('--quick');
  const day = new Date().toISOString().slice(0, 10);
  const resume = argv[argv.indexOf('--resume') + 1];
  const file = flag('--resume') && resume ? resume : `dist-test/survey-${day}${quick ? '-quick' : ''}.jsonl`;
  mkdirSync(dirname(file), { recursive: true });
  const rows = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const count = (phase) => rows.filter((r) => r.phase === phase).length;
  const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

  let last = 0, requests = 0;
  const pace = async () => {
    const wait = last + SPACING_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    requests++;
  };

  // The version YouTube's own page uses today (where it answers with its consent page instead, the fallback does).
  await pace();
  const home = await fetch('https://www.youtube.com/', { redirect: 'manual', headers: { 'user-agent': UA } }).then((r) => r.text()).catch(() => '');
  const clientVersion = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(home)?.[1] ?? FALLBACK_CLIENT_VERSION;
  log(`web client ${clientVersion}; rows go to ${file}${rows.length ? ` (${rows.length} already there)` : ''}`);

  async function innertube(endpoint, body, fields) {
    await pace();
    const res = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}?prettyPrint=false&fields=${encodeURIComponent(fields)}`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', 'user-agent': UA, origin: 'https://www.youtube.com' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion, hl: 'en', gl: 'US' } }, ...body }),
    });
    if (!res.ok) throw new Error(`YouTube answered ${res.status} to ${endpoint}: stopping here. Wait before trying again.`);
    return res.json();
  }

  /** Reads one video's label and records it. `extra` adds fields to the answer (returned as `json`). */
  async function label(id, meta, extra = '') {
    const json = await innertube('next', { videoId: id }, `${WATCH}${extra})),${DESCRIPTION}`);
    const row = { id, ...meta, ...parseLabel(json) };
    rows.push(row);
    appendFileSync(file, JSON.stringify(row) + '\n');
    log(`${meta.phase} #${count(meta.phase)}`.padEnd(13), id, String(row.label).toUpperCase().padEnd(11), row.badge ? 'badge' : '     ', (row.channelName ?? '?').slice(0, 24).padEnd(24), (row.title ?? '').slice(0, 50));
    return { ...row, json };
  }

  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  /** The Shorts feed a signed-out visitor gets, a few swipes per visit. */
  async function shorts(target) {
    while (count('shorts') < target) {
      const first = await innertube('reel/reel_item_watch', { params: 'CA8%3D', inputType: 'REEL_WATCH_INPUT_TYPE_SEEDLESS', disablePlayerResponse: true },
        'replacementEndpoint(reelWatchEndpoint(videoId)),sequenceContinuation');
      const ids = [first.replacementEndpoint?.reelWatchEndpoint?.videoId].filter(Boolean);
      let token = first.sequenceContinuation;
      for (let page = 0; page < 3 && token; page++) {
        const seq = await innertube('reel/reel_watch_sequence', { sequenceParams: token },
          'entries(command(reelWatchEndpoint(videoId))),continuationEndpoint(continuationCommand(token))');
        for (const e of seq.entries ?? []) if (e.command?.reelWatchEndpoint?.videoId) ids.push(e.command.reelWatchEndpoint.videoId);
        token = seq.continuationEndpoint?.continuationCommand?.token;
      }
      if (!ids.length) throw new Error('the Shorts feed came back empty: its format may have changed');
      for (const id of ids) if (count('shorts') < target) await label(id, { phase: 'shorts', short: true });
    }
  }

  /** The first results of each search, at most 2 Shorts per query so their shelves don't dominate. */
  async function search(queries, perQuery, phase) {
    for (const query of queries) {
      if (rows.some((r) => r.phase === phase && r.query === query)) continue;
      const json = await innertube('search', { query }, 'contents');
      let shortsTaken = 0;
      const chosen = tilesOf(json).filter((t) => !t.short || shortsTaken++ < 2).slice(0, perQuery);
      for (const t of chosen) await label(t.id, { phase, query, short: t.short });
    }
  }

  /** From one result of each search, follow a random recommendation, `steps` times. */
  async function walks(seeds, steps) {
    const pool = rows.filter((r) => r.phase === 'search' && !r.short);
    const started = new Set(rows.filter((r) => r.phase === 'walk').map((r) => r.seed));
    for (const query of [...new Set(pool.map((r) => r.query))]) {
      if (started.size >= seeds) break;
      const seed = pick(pool.filter((r) => r.query === query));
      if (started.has(seed.id)) continue;
      started.add(seed.id);
      const visited = new Set([seed.id]);
      for (let step = 0, current = seed.id; step <= steps; step++) {
        const row = await label(current, { phase: 'walk', seed: seed.id, step }, ',secondaryResults');
        const related = tilesOf(row.json.contents?.twoColumnWatchNextResults?.secondaryResults).filter((t) => !visited.has(t.id));
        if (!related.length) break;
        current = pick(related).id;
        visited.add(current);
      }
    }
  }

  /** For channels with a labeled video: do their other recent uploads carry the label too? */
  async function channels(max, perChannel) {
    const labeled = [...new Set(rows.filter((r) => r.phase !== 'channels' && r.label === 'ai' && r.channelId).map((r) => r.channelId))];
    for (const channelId of labeled.slice(0, max)) {
      if (rows.some((r) => r.phase === 'channels' && r.of === channelId)) continue;
      const known = rows.find((r) => r.channelId === channelId && r.label === 'ai');
      // The channel's uploads around that video (docs/YOUTUBE-DOM.md §5), newest first.
      const json = await innertube('next', { videoId: known.id, playlistId: `UU${channelId.slice(2)}` },
        'contents(twoColumnWatchNextResults(playlist(playlist(playlistId,contents(playlistPanelVideoRenderer(videoId))))))');
      const playlist = json.contents?.twoColumnWatchNextResults?.playlist?.playlist;
      const seen = new Set(rows.filter((r) => r.channelId === channelId).map((r) => r.id));
      const others = (playlist?.contents ?? []).map((c) => c.playlistPanelVideoRenderer?.videoId).filter((id) => id && !seen.has(id));
      for (const id of others.slice(0, perChannel)) await label(id, { phase: 'channels', of: channelId });
    }
  }

  try {
    await shorts(quick ? 25 : 80);
    await search(quick ? SEARCHES.slice(0, 7) : SEARCHES, 5, 'search');
    await walks(quick ? 3 : 10, 8);
    if (flag('--ai')) await search(AI_SEARCHES, 5, 'ai');
    if (flag('--channels')) await channels(20, 5);
  } catch (e) {
    console.error(`\n${e.message}`);
    process.exitCode = 1;
  }
  console.log(`\n${day}, web client ${clientVersion}, hl=en gl=US, signed out, ${requests} requests\n\n${summarize(rows)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
