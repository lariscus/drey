import { describe, expect, it } from 'vitest';
import { changeFactsOf } from './facts-for-change';
import { factsWith } from './tiny-tree.fake';

describe('the facts the check of a planned change takes', () => {
  it('are the names with their members and the files that use them, and the decisions', () => {
    const { names, decisions, leftOut } = changeFactsOf(factsWith(), []);
    expect(names.find(({ name }) => name === 'FileStore')).toEqual({ name: 'FileStore', file: 'packages/core/src/notes/store.ts', members: ['read'], hidden: ['hidden'], users: ['app/main.ts'], memberUsers: { 'constructor()': ['app/main.ts'] }, callers: { 'constructor()': [{ file: 'app/main.ts', name: 'list' }] } });
    expect(names.find(({ name }) => name === 'upper')?.members).toEqual([]);
    expect(decisions).toEqual([{ id: 'ADR-0001', path: 'docs/adr/0001-files.md', status: 'Accepted' }]);
    expect(leftOut).toEqual([]);
  });

  it('say which calls nobody could place, who uses a member for sure, and where there can be more members', () => {
    const code = "import type { Upper } from './upper';\nexport class Own extends Upper { save(): void {} }\nexport function loose(any: any): void { any.save(); }\n";
    const { names, unsure } = changeFactsOf(factsWith({ 'app/own.ts': code, 'app/upper.ts': 'export class Upper { load(): void {} }\n' }), []);
    expect(unsure).toEqual({ save: [{ file: 'app/own.ts', line: 3, name: 'loose' }] });
    expect(names.filter(({ file }) => file === 'app/own.ts' || file === 'app/upper.ts').map(({ name, isOpen }) => [name, isOpen])).toEqual([['Own', true], ['loose', true], ['Upper', undefined]]);
  });

  it('say what was not read', () => {
    const facts = factsWith({ 'app/more.ts': "import { gone } from './gone';\nexport const more = gone;\n" });
    expect(changeFactsOf(facts, ['native/main.go']).leftOut).toEqual(['app/more.ts > ./gone', 'native/main.go']);
  });
});
