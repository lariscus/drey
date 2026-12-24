import { describe, expect, it } from 'vitest';
import { denyUnreadable } from './deny/deny-pattern';
import { parseWorkspace } from './parse-workspace';
import { piaUnreadable } from './pia-access';
import { ruledWorkspacesOrFail } from './registered';

/**
 * Review of milestone 896, ruling 10: a `pia:` with an entry Drey cannot read is not the
 * owner's word for the rest — the workspace says so (`piaUnreadable`), and a crew run of it starts no run.
 */
const problemsOf = (pia: string): readonly string[] => parseWorkspace(`---\npia:\n${pia}\n---\n`, { id: 'w', name: 'W' }).problems;

describe('an access list Drey cannot read whole', () => {
  it('is marked for a bad state, a bad default, a rule that is not a map and frontmatter that is not YAML', () => {
    expect(piaUnreadable(problemsOf('  default: maybe'))).toBe(true);
    expect(piaUnreadable(problemsOf('  default: ask\n  folders:\n    main/Private: sometimes'))).toBe(true);
    expect(piaUnreadable(problemsOf('  default: ask\n  folders: nope'))).toBe(true);
    expect(piaUnreadable(parseWorkspace('---\npia: [\n---\n', { id: 'w', name: 'W' }).problems)).toBe(true);
  });

  it('is not marked for a list that reads, nor for problems elsewhere in the file', () => {
    expect(piaUnreadable(problemsOf('  default: ask\n  folders:\n    main/Private: none'))).toBe(false);
    expect(piaUnreadable(['"docs: x" is not a folder of the workspace.'])).toBe(false);
  });

  it('rides with the registered workspace', () => {
    const main = [{ name: 'W', kind: 'main', path: 'E:/w', vaultId: 'w', exists: true }];
    const raw = [{ id: 'w', name: 'W', sources: main, piaUnreadable: true }, { id: 'v', name: 'V', sources: main }];
    const parsed = ruledWorkspacesOrFail(raw);
    expect(parsed[0]?.piaUnreadable).toBe(true);
    expect('piaUnreadable' in (parsed[1] ?? {})).toBe(false);
  });
});

describe('a deny list Drey cannot read whole (D-321)', () => {
  it('is marked from the workspace file and rides with the registered workspace', () => {
    expect(denyUnreadable(parseWorkspace('---\ndeny:\n  a: 1\n---\n', { id: 'w', name: 'W' }).problems)).toBe(true);
    expect(denyUnreadable(parseWorkspace('---\ndeny:\n  - "*.sql"\n---\n', { id: 'w', name: 'W' }).problems)).toBe(false);
    const main = [{ name: 'W', kind: 'main', path: 'E:/w', vaultId: 'w', exists: true }];
    const parsed = ruledWorkspacesOrFail([{ id: 'w', name: 'W', sources: main, denyUnreadable: true }, { id: 'v', name: 'V', sources: main }]);
    expect(parsed[0]?.denyUnreadable).toBe(true);
    expect('denyUnreadable' in (parsed[1] ?? {})).toBe(false);
  });
});

