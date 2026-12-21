import { describe, expect, it } from 'vitest';
import { agentScriptsEn } from './agentScripts';
import { kn } from './kn';
import { knAgentScripts } from './knAgentScripts';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const scriptKeys = Object.keys(agentScriptsEn).filter((k) => k.startsWith('script.js.') || k.startsWith('script.biz.'));

describe('"What to tell them" scripts (owner approved the English 21 Dec 2026)', () => {
  it('every English script key has Kannada with the same {placeholders}', () => {
    expect(scriptKeys.length).toBeGreaterThan(20);
    for (const key of scriptKeys) {
      const kannada = (knAgentScripts as Record<string, string | undefined>)[key];
      expect(kannada, key).toBeTruthy();
      expect(placeholders(kannada ?? ''), key).toEqual(placeholders((agentScriptsEn as Record<string, string>)[key]));
      expect(key in kn, key).toBe(true);
    }
  });

  it('the Kannada file has no key the English lacks, and no number is written into either text', () => {
    for (const key of Object.keys(knAgentScripts)) expect(key in agentScriptsEn, key).toBe(true);
    for (const key of scriptKeys) {
      expect((agentScriptsEn as Record<string, string>)[key].replace(/Step [123]/g, ''), key).not.toMatch(/\d|₹/);
      expect((knAgentScripts as Record<string, string>)[key].replace(/ಹಂತ [123]/g, ''), key).not.toMatch(/\d|₹/);
    }
  });
});
