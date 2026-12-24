import { describe, expect, it } from 'vitest';
import { WRITE_TOOLS } from './defs';

describe('the write rule of the vault tools', () => {
  it('says once that the user\'s lines are added to, not rewritten', () => {
    const texts = WRITE_TOOLS.map((tool) => tool.description).join('\n');
    expect(texts.match(/Add, do not rewrite/g)).toHaveLength(1);
  });
});
