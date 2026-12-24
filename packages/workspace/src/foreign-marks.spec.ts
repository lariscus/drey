import { describe, expect, it } from 'vitest';
import { foreignUnreadable } from './foreign-marks';
import { parseWorkspace } from './parse-workspace';
import { serializeWorkspace } from './serialize-workspace';

/** `foreign:` of a workspace file (ADR-0152), beside the lists that close folders. */
const defaults = { id: 'w', name: 'W' };
const read = (yaml: string) => parseWorkspace(`---\nid: w\nname: W\n${yaml}---\n`, defaults);

describe('the folders with text from others', () => {
  it('are read, and written back as they stand', () => {
    const { definition } = read('foreign:\n  - main/Mail export\n  - clippings\n');
    expect(definition.foreign).toEqual(['clippings', 'main/Mail export']);
    expect(parseWorkspace(serializeWorkspace(definition), defaults).definition.foreign).toEqual(definition.foreign);
  });

  it('that cannot be read are a problem, never no mark', () => {
    expect(foreignUnreadable(read('foreign: { a: 1 }\n').problems)).toBe(true);
    expect(foreignUnreadable(read('foreign:\n  - main/../x\n  - 7\n').problems)).toBe(true);
    expect(foreignUnreadable(read('').problems)).toBe(false);
  });
});
