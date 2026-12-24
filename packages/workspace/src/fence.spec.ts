import { describe, expect, it } from 'vitest';
import { parseDreamLog } from './memory/memory-dream';
import { parseMemoryEntry } from './memory/memory-file';
import { parseWorkspace } from './parse-workspace';
import { parseLayerFile } from './prompts/layer-file';

describe('the workspace files and the fence', () => {
  it('reads an empty block of a workspace file as no keys, the rest as its purpose', () => {
    const parsed = parseWorkspace('---\n---\nPurpose\n\n---\nmore\n', { id: 'w', name: 'W' });
    expect(parsed.definition.purpose).toBe('Purpose\n\n---\nmore');
  });

  it('reads an insight with an empty block without the two rules in its text', () => {
    expect(parseMemoryEntry('a', '---\n---\nKept\n\n---\nmore\n', '2026-01-01').body).toBe('Kept\n\n---\nmore');
  });

  it('takes the byte order mark these files accept', () => {
    expect(parseMemoryEntry('a', '﻿---\ntitle: T\n---\nKept\n', '2026-01-01').title).toBe('T');
    expect(parseDreamLog('﻿---\r\ndreams:\r\n  - date: 2026-01-02\r\n---\r\n')).toHaveLength(1);
  });

  it('keeps the body of a layer file between an empty block and a rule', () => {
    expect(parseLayerFile('---\n---\nKept\n\n---\n').body).toBe('Kept\n\n---');
  });
});
