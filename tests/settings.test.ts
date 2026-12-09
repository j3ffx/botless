import { describe, expect, it } from 'vitest';
import { checksOn, DEFAULT_SETTINGS, normalizeSettings, SETTINGS_REVISION, youtubeOn } from '../src/shared/settings';

describe('normalizeSettings', () => {
  it('fills defaults: local only — nothing talks to YouTube until Active mode is turned on', () => {
    const s = normalizeSettings(undefined);
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(s.youtubeRequests).toBe(false);
    expect(youtubeOn(s)).toBe(false);
    expect(checksOn(s)).toBe(false);
    expect(s.checkDailyLimit).toBe(150);
  });

  it('turning Active mode on enables background checks (on by default under the gate)', () => {
    const s = normalizeSettings({ youtubeRequests: true });
    expect(checksOn(s)).toBe(true);
    expect(checksOn({ ...s, enabled: false })).toBe(false); // Botless off wins over everything
    expect(checksOn({ ...s, backgroundChecks: false })).toBe(false);
  });

  it('upgrades settings saved before the gate existed without changing behaviour', () => {
    const hadChecks = normalizeSettings({ backgroundChecks: true });
    expect(hadChecks.youtubeRequests).toBe(true);
    expect(checksOn(hadChecks)).toBe(true);

    const hadNothing = normalizeSettings({ backgroundChecks: false });
    expect(hadNothing.youtubeRequests).toBe(false);
    expect(hadNothing.backgroundChecks).toBe(true); // so flipping the new gate later does what users expect
  });

  it('moves the old default share (90%) to the new one, and keeps a share the user chose', () => {
    // Saved by 0.2.x: every value is stored, chosen or not.
    expect(normalizeSettings({ enabled: false, thresholds: { aiRatio: 0.9 } }).thresholds.aiRatio).toBe(0.65);
    expect(normalizeSettings({ thresholds: { aiRatio: 0.8 } }).thresholds.aiRatio).toBe(0.8);
    // Saved since: 90% can only be a choice.
    const chosen = normalizeSettings({ revision: SETTINGS_REVISION, thresholds: { aiRatio: 0.9 } });
    expect(chosen.thresholds.aiRatio).toBe(0.9);
    expect(normalizeSettings(JSON.parse(JSON.stringify(chosen))).thresholds.aiRatio).toBe(0.9);
    expect(normalizeSettings({ revision: 'x', thresholds: { aiRatio: 0.9 } }).revision).toBe(SETTINGS_REVISION);
  });

  it('drops options that no longer exist', () => {
    const s = normalizeSettings({ youtubeRequests: true, autoDontRecommend: true, version: 2 });
    expect(s).not.toHaveProperty('autoDontRecommend');
    expect(s).not.toHaveProperty('version');
  });

  it('clamps the daily check limit to 10–1000 and rounds it', () => {
    expect(normalizeSettings({ checkDailyLimit: 5 }).checkDailyLimit).toBe(10);
    expect(normalizeSettings({ checkDailyLimit: 99999 }).checkDailyLimit).toBe(1000);
    expect(normalizeSettings({ checkDailyLimit: 333.6 }).checkDailyLimit).toBe(334);
    expect(normalizeSettings({ checkDailyLimit: 'lots' }).checkDailyLimit).toBe(150);
  });
});
