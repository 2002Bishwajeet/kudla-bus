import { describe, expect, test } from 'vitest';
// @ts-expect-error plain .mjs script, no types
import { classify, parseDependsOn, parseRouting } from '../scripts/harness/select.mjs';

const body = (meta: string) => `## Goal\nx\n## Metadata\n${meta}\n`;
const issue = (labels: string[], meta: string) => ({ state: 'OPEN', labels: labels.map((name) => ({ name })), body: body(meta) });

describe('harness select', () => {
  test('parses Depends on', () => {
    expect(parseDependsOn(body('Size: S\nDepends on: none'))).toEqual([]);
    expect(parseDependsOn(body('Depends on: #1, #4'))).toEqual([1, 4]);
    expect(parseDependsOn(body('- Size: S\n- Depends on: #97'))).toEqual([97]);
    expect(parseDependsOn(body('Size: S'))).toBeNull();
  });

  test('parses routing', () => {
    expect(parseRouting(body('Model: Sonnet\nEffort: xhigh'))).toEqual({ model: 'sonnet', effort: 'xhigh' });
    expect(parseRouting(body('Model: gpt'))).toEqual({});
  });

  test('ready only when agent-ready and deps closed', () => {
    const ctx = { subIssueCount: 0, openPrForIssue: undefined, deps: { 1: { state: 'OPEN' } } };
    expect(classify(issue(['agent-ready'], 'Depends on: none'), ctx)).toEqual({ ready: true });
    expect(classify(issue([], 'Depends on: none'), ctx).reason).toBe('not agent-ready');
    expect(classify(issue(['agent-ready'], 'Depends on: #1'), ctx).reason).toBe('waiting on #1');
  });
});
