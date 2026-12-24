import { describe, expect, it } from 'vitest';
import { TOOL_RESULT_MAX_CHARS, capResult, untrustedResult } from './index';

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
