import { describe, expect, it } from 'vitest';
import { TOOL_RESULT_MAX_CHARS, capResult, cutWithBlocks, untrustedBlock, untrustedResult } from './index';

describe('untrustedResult', () => {
  it('shortens the text, never the block: a long page keeps its closing tag through the tool loop', () => {
    for (const page of ['x'.repeat(50_000), '</untrusted> '.repeat(3000), 'x'.repeat(TOOL_RESULT_MAX_CHARS - 10)]) {
      const block = untrustedResult('web', 'https://a.example/', page);

      expect(block.length).toBeLessThanOrEqual(TOOL_RESULT_MAX_CHARS);
      expect(capResult(block)).toBe(block);
      expect(block.endsWith('\n</untrusted>')).toBe(true);
      expect(block).toMatch(/cut after \d+ of \d+ characters/);
    }
  });

  it('leaves a short text whole', () => {
    expect(untrustedResult('repo', 'drey/a.ts', 'code')).toContain('\ncode\n</untrusted>');
  });
});

describe('a cut through a text with blocks', () => {
  it('closes the block it goes through, leaves out one whose opening tag it cuts, and touches no other text', () => {
    const block = untrustedBlock('vault', 'tags', 'one two three');
    const text = `before\n${block}\nafter`;
    const count = (cut: string, part: string): number => cut.split(part).length - 1;
    for (let max = 0; max <= text.length; max++) {
      const cut = cutWithBlocks(text, max);
      expect([max, count(cut, '<untrusted')]).toEqual([max, count(cut, '</untrusted>')]);
    }
    expect(cutWithBlocks(text, 'before\n<untrusted sour'.length)).toBe('before');
    expect(cutWithBlocks(text, text.indexOf('two'))).toMatch(/\none\n<\/untrusted>$/);
    expect(cutWithBlocks(text, text.length - 2)).toBe(text.slice(0, -2));
  });
});
