export const AI_ANSWER_IDS: string[];
export const AUTODUB_ANSWER_IDS: string[];
export const SEARCHES: string[];
export const AI_SEARCHES: string[];
export interface SurveyLabel {
  label: 'ai' | 'auto-dubbed' | 'other' | 'none' | null;
  sections: { header: string; ids: string[] }[];
  badge: boolean;
  title?: string;
  channelName?: string;
  channelId?: string;
  published?: string;
}
export function parseLabel(json: unknown): SurveyLabel;
export function tilesOf(json: unknown): { id: string; short: boolean }[];
export function wilson(k: number, n: number): [number, number];
export function summarize(rows: Record<string, unknown>[]): string;
