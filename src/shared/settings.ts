import type { Action, Verdict } from './types';

export interface Thresholds {
  /** Share of seen videos carrying the official label needed for "Probably AI". */
  aiRatio: number;
  /** Minimum seen videos before the ratio rule may fire. */
  minVideosForRatio: number;
  /** Seen videos with zero labels needed before absence counts as (weak) human evidence. */
  humanMinVideos: number;
  /** Community votes needed before they affect the verdict (phase 2). */
  minVotes: number;
  /** Max score contribution of a unanimous community vote (phase 2). */
  voteWeight: number;
  /** score >= aiScore -> "Probably AI". */
  aiScore: number;
  /** score <= humanScore -> "Probably Human". */
  humanScore: number;
}

/**
 * Bumped when a default changes and people who never chose the old value should get the new one. Stored
 * settings carry every value, chosen or not, so the old default can't be told from a choice any other way.
 *  2 (0.3.0): the labeled share for "Probably AI" went from 90% to 65% (docs/SURVEY.md, 2026-12-09).
 */
export const SETTINGS_REVISION = 2;
/** The labeled share that was the default before revision 2. */
const OLD_AI_RATIO = 0.9;

export interface Settings {
  /** Which defaults these settings were last read with (SETTINGS_REVISION). */
  revision: number;
  enabled: boolean;
  thresholds: Thresholds;
  actions: Record<Verdict, Action>;
  autoSkip: boolean;
  /**
   * Master gate for everything that talks to YouTube beyond the page you're on (popup: "Active mode").
   * Off (default): fully local, verdicts only come from what you watch, nothing is sent anywhere.
   * On: enables background checks (below).
   */
  youtubeRequests: boolean;
  /** Under the gate: look up YouTube's AI label for channels on screen before you watch (src/shared/check.ts). */
  backgroundChecks: boolean;
  /** Max background-check requests per day, across all tabs. No documented YouTube limit exists: 150 is a cautious default. */
  checkDailyLimit: number;
  /** `next` uses the player's Next button (autoplay/playlist); `back` goes to the previous page. */
  skipTarget: 'next' | 'back';
  skipDelaySeconds: number;
  /** Cached channel verdicts older than this are recomputed. */
  cacheTtlDays: number;
  /** Channels not seen for this long are forgotten (overrides are never purged). */
  observationTtlDays: number;
}

export const DEFAULT_SETTINGS: Settings = {
  revision: SETTINGS_REVISION,
  enabled: true,
  thresholds: {
    // Two labeled videos of three. Measured on 2026-12-09: no channel made by people sat between one and all.
    aiRatio: 0.65,
    minVideosForRatio: 2,
    humanMinVideos: 5,
    minVotes: 5,
    voteWeight: 0.8,
    aiScore: 0.7,
    humanScore: -0.3,
  },
  actions: { ai: 'badge', inconclusive: 'badge', human: 'none' },
  autoSkip: false,
  youtubeRequests: false,
  backgroundChecks: true,
  checkDailyLimit: 150,
  skipTarget: 'next',
  skipDelaySeconds: 3,
  cacheTtlDays: 7,
  observationTtlDays: 180,
};

const ACTIONS: readonly Action[] = ['none', 'badge', 'fade', 'hide'];

const clamp = (n: unknown, lo: number, hi: number, fallback: number): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;

/**
 * Merge untrusted/partial input (older stored versions, imported JSON) onto defaults,
 * clamping every number so a bad import can't break scoring.
 */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const t = (r.thresholds ?? {}) as Partial<Thresholds>;
  const d = DEFAULT_SETTINGS;
  const dt = d.thresholds;
  const act = (v: unknown, fb: Action): Action => (ACTIONS.includes(v as Action) ? (v as Action) : fb);
  const a = (r.actions ?? {}) as Partial<Record<Verdict, Action>>;
  // Saved before revision 2 with the old default: nobody chose it, so it follows the default.
  const aiRatio = !(typeof r.revision === 'number' && r.revision >= 2) && t.aiRatio === OLD_AI_RATIO ? dt.aiRatio : t.aiRatio;
  return {
    revision: SETTINGS_REVISION,
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    thresholds: {
      aiRatio: clamp(aiRatio, 0.05, 1, dt.aiRatio),
      minVideosForRatio: Math.round(clamp(t.minVideosForRatio, 1, 100, dt.minVideosForRatio)),
      humanMinVideos: Math.round(clamp(t.humanMinVideos, 1, 1000, dt.humanMinVideos)),
      minVotes: Math.round(clamp(t.minVotes, 1, 10000, dt.minVotes)),
      voteWeight: clamp(t.voteWeight, 0, 1, dt.voteWeight),
      aiScore: clamp(t.aiScore, 0.05, 1, dt.aiScore),
      humanScore: clamp(t.humanScore, -1, -0.05, dt.humanScore),
    },
    actions: {
      ai: act(a.ai, d.actions.ai),
      inconclusive: act(a.inconclusive, d.actions.inconclusive),
      // Hiding/fading "Probably Human" makes no sense; only none/badge are allowed.
      human: a.human === 'badge' ? 'badge' : 'none',
    },
    autoSkip: typeof r.autoSkip === 'boolean' ? r.autoSkip : d.autoSkip,
    // Settings saved before the gate existed: the gate is on if background checks were on, and checks (now a
    // sub-option) default to on so that flipping the gate later does what users expect.
    youtubeRequests: typeof r.youtubeRequests === 'boolean' ? r.youtubeRequests : r.backgroundChecks === true,
    backgroundChecks: r.youtubeRequests === undefined ? d.backgroundChecks : typeof r.backgroundChecks === 'boolean' ? r.backgroundChecks : d.backgroundChecks,
    checkDailyLimit: Math.round(clamp(r.checkDailyLimit, 10, 1000, d.checkDailyLimit)),
    skipTarget: r.skipTarget === 'back' ? 'back' : 'next',
    skipDelaySeconds: Math.round(clamp(r.skipDelaySeconds, 1, 15, d.skipDelaySeconds)),
    cacheTtlDays: clamp(r.cacheTtlDays, 0.01, 365, d.cacheTtlDays),
    observationTtlDays: clamp(r.observationTtlDays, 1, 3650, d.observationTtlDays),
  };
}

/** Effective switches: every YouTube-facing feature needs Botless on AND the "Active mode" gate. */
export const youtubeOn = (s: Settings): boolean => s.enabled && s.youtubeRequests;
export const checksOn = (s: Settings): boolean => youtubeOn(s) && s.backgroundChecks;

/** Stable key for the threshold values; a cached verdict computed under other thresholds is stale. */
export const thresholdsKey = (t: Thresholds): string =>
  [t.aiRatio, t.minVideosForRatio, t.humanMinVideos, t.minVotes, t.voteWeight, t.aiScore, t.humanScore].join('|');
